const fs = require('node:fs/promises');
const {join} = require('node:path');
const flow = require('./flow.cjs');

// One writer per file; rename publishes a completed value to the launcher.
async function publish(directory, name, value) {
  await fs.writeFile(join(directory, name + '.tmp'), JSON.stringify(value));
  await fs.rename(join(directory, name + '.tmp'), join(directory, name));
}

// The grant budget begins only after the launcher can act on ready.
exports.grantTrust = async function (vscode, ready, clock = globalThis, check = () => {}) {
  let subscription, timer, release;
  try {
    const granted = new Promise(resolve => {
      subscription = vscode.workspace.onDidGrantWorkspaceTrust(resolve);
    });
    release = clock.keep && subscription ? clock.keep(subscription) : () => subscription?.dispose();
    // Subscription setup can reject before command preparation finishes.
    granted.catch(() => {});
    check();
    await vscode.commands.executeCommand('workbench.trust.manage');
    check();
    let start;
    const timeout = new Promise((_, reject) => { start = () => {
      if (timer !== undefined) return;
      timer = clock.setTimeout(() => reject(new Error('Trust grant timed out')), 20000);
    }; });
    timeout.catch(() => {});
    const readiness = ready(start);
    await Promise.race([readiness, timeout]);
    start(); // Standalone adapters may publish synchronously without the callback.
    await Promise.race([granted, timeout]);
  } finally {
    clock.clearTimeout(timer);
    release?.();
  }
};

/** One lifetime owns timers, subscriptions and late-command rejection records.
 * Cost: one suite; each operation checks one terminal mark, cleanup walks own resources. */
class Lifetime {
  constructor() { this.terminal = false; this.timers = new Set(); this.subscriptions = new Set(); this.failure = undefined; }
  check() {
    if (this.terminal) throw new Error('Suite terminated');
    if (this.failure) throw this.failure;
  }
  keep(subscription) {
    this.check();
    this.subscriptions.add(subscription);
    return () => { if (this.subscriptions.delete(subscription)) subscription.dispose(); };
  }
  command(vscode, name) {
    this.check();
    const pending = Promise.resolve(vscode.commands.executeCommand(name));
    pending.catch(error => { this.failure ||= error; });
    return pending;
  }
  setTimeout(callback, ms) {
    this.check();
    const timer = setTimeout(() => { this.timers.delete(timer); callback(); }, ms);
    this.timers.add(timer);
    return timer;
  }
  clearTimeout(timer) { clearTimeout(timer); this.timers.delete(timer); }
  pause(ms) { this.check(); return new Promise(resolve => this.setTimeout(resolve, ms)); }
  async until(read, ms, label) {
    const deadline = Date.now() + ms;
    for (;;) {
      this.check();
      const value = read();
      if (value) return value;
      if (Date.now() >= deadline) throw new Error(label + ' timed out');
      await this.pause(20);
    }
  }
  async limit(promise, ms, label) {
    let timer;
    try {
      return await Promise.race([promise, new Promise((_, reject) => {
        timer = this.setTimeout(() => reject(new Error(label + ' timed out')), ms);
      })]);
    } finally { this.clearTimeout(timer); }
  }
  async run(body, onError, ms = 180000) {
    try {
      try { return await this.limit(Promise.resolve().then(() => body(this)), ms, 'Suite lifetime'); }
      finally {
        this.terminal = true; // The sole terminal writer, before any error publication await.
        for (const timer of this.timers) clearTimeout(timer);
        this.timers.clear();
        for (const sub of this.subscriptions) sub.dispose();
        this.subscriptions.clear();
      }
    } catch (error) { await onError(error); throw error; }

  }
}
exports.Lifetime = Lifetime;

/** Subscribe once before admission; positive and negative windows share this instrument.
 * Cost: three subscriptions per suite, append one own event per callback; each window scans its rows. */
class TaskObserver {
  constructor(vscode, life) {
    this.vscode = vscode; this.life = life; this.events = [];
    for (const [method, kind] of [['onDidStartTask', 'start'], ['onDidStartTaskProcess', 'process'],
      ['onDidEndTaskProcess', 'end']]) {
      life.check();
      life.keep(vscode.tasks[method](event => this.events.push({kind, ...event,
        ...(kind === 'start' ? {reveal: event.execution.task.presentationOptions?.reveal ?? null} : {})})));
    }
  }
  idle() {
    this.life.check();
    if (this.vscode.tasks.taskExecutions.length !== 0) throw new Error('Tasks already executing');
  }
  begin() { this.idle(); return this.events.length; }
  negative(from = 0) {
    this.idle();
    if (this.events.slice(from).some(e => e.kind === 'start')) throw new Error('Unexpected task start');
    return {starts: 0, executions: 0};
  }
  /** Cost: one task operation; wrappers construct one expected identity for the shared observer. */
  configure(folder, command, exit, budget = 20000) {
    return this.perform(folder, {name: 'Configure', command}, exit, budget);
  }
  build(folder, directory, target, save) {
    return this.perform(folder, {name: 'Build', args: ['--build', directory, '--target', target]}, save ? undefined : 0, 120000, save);
  }
  checkTask(start, folder, expected) {
    const task = start.execution.task;
    const execution = task.execution;
    const shape = expected.name === 'Configure'
      ? execution instanceof this.vscode.ShellExecution && execution.commandLine === expected.command
      : execution instanceof this.vscode.ProcessExecution && execution.process === 'cmake'
        && JSON.stringify(execution.args) === JSON.stringify(expected.args);
    if (task.name !== expected.name || task.source !== 'Loka' || task.definition.type !== 'loka'
      || task.scope !== folder || !shape || execution.options?.cwd !== folder.uri.fsPath)
      throw new Error('Task identity mismatch: expected ' + JSON.stringify(expected));
  }
  /** Cost: one command; bounded polling over this observer's events since admission. */
  async perform(folder, expected, exit, budget, trigger) {
    const from = this.begin();
    const pending = trigger ? await trigger() : this.life.command(this.vscode, 'loka.preview.' + expected.name.toLowerCase());
    const rows = () => this.events.slice(from);
    const start = await this.life.until(() => rows().find(e => e.kind === 'start'), 10000, 'Task start');
    this.life.check();
    this.checkTask(start, folder, expected);
    const end = await this.life.until(() => rows().find(e => e.kind === 'end' && e.execution === start.execution),
      budget, 'Task end');
    await this.life.pause(500);
    this.life.check();
    if (rows().filter(e => e.kind === 'start').length !== 1) throw new Error('Expected exactly one task start');
    if (rows().some(e => e.execution !== start.execution)) throw new Error('Foreign task execution');
    if (exit !== undefined && end.exitCode !== exit) throw new Error('Task exit mismatch: ' + end.exitCode);
    await pending;
    this.life.check();
    return {starts: 1, exit: end.exitCode,
      ...(trigger ? {reveal: start.reveal, never: this.vscode.TaskRevealKind.Never} : {}),
      processId: rows().find(e => e.kind === 'process')?.processId}; // Diagnostic only.
  }
}
exports.TaskObserver = TaskObserver;

/** Cost: each suite step writes one immutable snapshot then polls only its own acknowledgement. */
exports.runSuite = async function (vscode, directory, kind, life) {
  const observer = new TaskObserver(vscode, life);
  observer.idle();
  const result = {initialTrusted: vscode.workspace.isTrusted, trustGranted: false,
    trustEnabled: vscode.workspace.getConfiguration('security.workspace.trust').get('enabled')};
  life.check();
  if (kind !== 'S2') {
    const extension = vscode.extensions.getExtension('simplysmirkysoftware.loka-preview');
    if (!extension) throw new Error('Extension not found');
    life.check();
    await extension.activate();
    life.check();
    result.active = extension.isActive;
    result.commands = await vscode.commands.getCommands(true);
    life.check();
  }
  const folder = vscode.workspace.workspaceFolders?.[0];
  result.folders = (vscode.workspace.workspaceFolders || []).map(f => f.uri.fsPath);
  const configuration = () => { life.check(); return vscode.workspace.getConfiguration('loka.preview', folder?.uri); };
  result.buildDirectory = configuration().get('buildDirectory');
  let sequence = 0;
  const tabs = () => { life.check(); return vscode.window.tabGroups.all.flatMap(group => group.tabs.map(tab => tab.label)); };
  const step = async (cell, phase = 'observed', facts = {}, published = () => {}) => {
    life.check();
    const n = sequence++;
    const value = {cell, phase, facts: {...result, finalTrusted: vscode.workspace.isTrusted, tabs: tabs(),
      ...(kind === 'R' ? observer.negative() : {}), ...(kind === 'F' ? {executions: vscode.tasks.taskExecutions.length} : {}), ...facts}};
    life.check();
    await fs.writeFile(join(directory, `step-${n}.json.tmp`), JSON.stringify(value));
    life.check();
    await fs.rename(join(directory, `step-${n}.json.tmp`), join(directory, `step-${n}.json`));
    life.check();
    published();
    for (;;) {
      life.check();
      try { await fs.access(join(directory, `go-${n}`)); break; }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      await life.pause(50);
    }
    life.check();
  };
  const open = async cell => {
    await life.command(vscode, 'loka.preview.open');
    await life.until(() => tabs().includes('Loka Preview'), 5000, 'Preview tab');
    await step(cell);
  };
  if (kind === 'R') {
    await step('R1');
    await life.command(vscode, 'loka.preview.configure');
    await step('R3');
    await open('R2');
    await life.command(vscode, 'loka.preview.build');
    await step('R4');
    let settled = false;
    const pending = life.command(vscode, 'loka.preview.selectExample');
    pending.then(() => { settled = true; }, () => { settled = true; });
    await step('R5', 'toast');
    life.check();
    if (settled) throw new Error('Select Example settled before clearAll');
    await life.command(vscode, 'notifications.clearAll');
    await life.limit(pending, 5000, 'Select Example clearAll');
    await step('R5', 'cleared');
    observer.negative();
  } else {
    const trustCell = {S2: 'S2', F: 'F1', T3: 'T1', T2: "T1'"}[kind];
    await exports.grantTrust(vscode, published => step(trustCell, 'ready', {}, published), life, () => life.check());
    life.check();
    result.trustGranted = true;
    await step(trustCell, 'trusted');
    if (kind === 'S2') {
      const from = observer.begin();
      await step('S2', 'click');
      await life.until(() => observer.events.slice(from).filter(event => event.kind === 'end').length >= 2,
        180000, 'setup Configure and Build');
      const events = observer.events.slice(from).filter(event => event.kind !== 'process');
      if (events.map(event => event.kind).join() !== 'start,end,start,end')
        throw new Error('Expected Configure then Build, got ' + events.map(event => event.kind));
      const [configure, configured, build, built] = events;
      const catalogPath = join(result.buildDirectory, 'loka-web-apps.json');
      const catalog = JSON.parse(await fs.readFile(catalogPath, 'utf8'));
      const apps = flow.fixture(catalog);
      observer.checkTask(configure, folder, {name: 'Configure', command: configuration().get('configureCommand')});
      observer.checkTask(build, folder, {name: 'Build', args: ['--build', result.buildDirectory, '--target', apps[0].target]});
      if (configured.execution !== configure.execution || configured.exitCode !== 0 ||
          built.execution !== build.execution || built.exitCode !== 0)
        throw new Error('Expected both setup task executions to exit 0');
      await life.until(() => tabs().includes('Loka Preview'), 5000, 'Setup preview tab');
      await step('S2', 'observed');
      // Reload must use the committed choice even when it no longer heads the catalog.
      await fs.writeFile(catalogPath, JSON.stringify({...catalog, apps: [apps[1], apps[0], ...apps.slice(2)]}));
      await life.command(vscode, 'loka.preview.reload');
      await step('S2', 'selected');
      return;
    }
    if (kind === 'F') {
      const rows = flow.skins(JSON.parse(await fs.readFile(join(directory, 'flow.json'), 'utf8')));
      const entry = async cell => { observer.idle(); await step(cell, 'entry'); };
      const select = async (cell, name) => {
        await entry(cell);
        await flow.picker(vscode, life, step, cell, rows.findIndex(r => r.name === name));
        await step(cell);
        await flow.picker(vscode, life, step, cell, 0, true);
      };
      // S borrows the fresh SDK workspace before F1 produces its first catalog.
      await step('S', 'notification');
      await life.command(vscode, 'notifications.clearAll');
      await entry('F1');
      await step('F1', 'observed', await observer.configure(folder, configuration().get('configureCommand'), 0, 60000));
      const apps = flow.fixture(JSON.parse(await fs.readFile(join(result.buildDirectory, 'loka-web-apps.json'), 'utf8')));
      await entry('F2');
      await step('F2', 'observed', await observer.build(folder, result.buildDirectory, apps[0].target));
      await entry('F3');
      if (tabs().includes('Loka Preview')) throw new Error('F3 already has Preview tab');
      await open('F3');
      await select('F4', 'macos');
      await entry('F5');
      await flow.picker(vscode, life, step, 'F5', 1);
      await step('F5');
      await entry('F6');
      await step('F6', 'observed', await observer.build(folder, result.buildDirectory, apps[1].target));
      await select('F7', 'web');
      const document = await vscode.workspace.openTextDocument(join(folder.uri.fsPath, flow.saveSource));
      const original = document.getText();
      const active = () => vscode.window.activeTextEditor?.document.uri.fsPath ?? null;
      const save = async (editor, content) => {
        const range = new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length));
        if (!await editor.edit(edit => edit.replace(range, content)) || !await document.save())
          throw new Error('Edit/save refused for ' + document.uri.fsPath);
      };
      const buildOnSave = async (editor, content) => {
        const from = observer.events.length;
        try {
          return await observer.build(folder, result.buildDirectory, apps[1].target, () => save(editor, content));
        } catch (error) {
          const events = observer.events.slice(from).map(({kind, execution, exitCode, reveal}) => ({
            kind, name: execution.task.name, args: execution.task.execution?.args,
            reveal, exit: exitCode ?? null
          }));
          return {taskError: error.message, events};
        }
      };
      let editor;
      for (const [cell, line] of [['F8', '// smoke save'], ['F9', '#error smoke']]) {
        await life.command(vscode, 'workbench.action.closePanel');
        const previewGroup = vscode.window.tabGroups.all.find(group => group.tabs.some(t => t.label === 'Loka Preview'));
        const viewColumn = previewGroup?.viewColumn === vscode.ViewColumn.One ? vscode.ViewColumn.Two : vscode.ViewColumn.One;
        editor = await vscode.window.showTextDocument(document, {viewColumn, preview: false});
        observer.idle();
        await step(cell, 'entry', {activeDocument: active()});
        const task = await buildOnSave(editor, original + '\n' + line + '\n');
        await step(cell, 'observed', {...task, activeDocument: active()});
        if (cell === 'F8') {
          await life.command(vscode, 'workbench.action.terminal.toggleTerminal');
          await step(cell, 'terminal-visible');
        }
      }
      const task = await buildOnSave(editor, original);
      await step('F9', 'restored', {...task, activeDocument: active(), restored: document.getText() === original});
      // Cost: F10 opens one header and inspects this observer’s two task executions.
      const header = await vscode.workspace.openTextDocument(join(folder.uri.fsPath, flow.scaffoldHeader));
      await vscode.window.showTextDocument(header, {viewColumn: editor.viewColumn, preview: false});
      await entry('F10');
      const from = observer.begin();
      await life.command(vscode, 'loka.preview.thisFile');
      await step('F10', 'open');
      await life.command(vscode, 'workbench.action.acceptSelectedQuickOpenItem');
      await life.until(() => observer.events.slice(from).filter(event => event.kind === 'end').length >= 2,
        180000, 'scaffold Configure and Build');
      const events = observer.events.slice(from);
      const starts = events.filter(event => event.kind === 'start');
      const ends = events.filter(event => event.kind === 'end');
      if (starts.length !== 2 || starts[0].execution.task.name !== 'Configure' || starts[1].execution.task.name !== 'Build'
          || ends.some((end, i) => end.exitCode !== 0 || end.execution !== starts[i]?.execution))
        throw new Error('Expected successful scaffold Configure then Build');
      await step('F10');
      return;
    }
    if (kind === 'T3') {
      const from = observer.begin();
      await life.command(vscode, 'loka.preview.build');
      await life.pause(2000);
      await step('K3', 'observed', observer.negative(from));
      await step('K2', 'observed', await observer.configure(folder, "/bin/sh -c 'exit 3'", 3));
      life.check();
      const missingCommand = 'emcmake cmake';
      await configuration().update('configureCommand', missingCommand, vscode.ConfigurationTarget.WorkspaceFolder);
      life.check();
      await step('K4', 'observed', await observer.configure(folder, missingCommand, 127));
      life.check();
      await configuration().update('configureCommand', 'exit 0', vscode.ConfigurationTarget.WorkspaceFolder);
      life.check();
      if (configuration().get('configureCommand') !== 'exit 0') throw new Error('K1 effective setting did not update');
      await step('K1', 'observed', await observer.configure(folder, 'exit 0', 0));
      const sdk = join(directory, 'fake sdk');
      const compiler = join(sdk, 'upstream', 'emscripten');
      await fs.mkdir(compiler, {recursive: true});
      await fs.writeFile(join(sdk, '.emscripten'), '');
      await fs.writeFile(join(compiler, 'emcmake'), '#!/bin/sh\nprintf "%s\\n" "$EMSDK" "$EM_CONFIG" "$1" > "$EMSDK/ran" && exec "$@"\n', {mode: 0o755});
      await configuration().update('emsdk', sdk, vscode.ConfigurationTarget.WorkspaceFolder);
      const command = 'emcmake /bin/true';
      await configuration().update('configureCommand', command, vscode.ConfigurationTarget.WorkspaceFolder);
      const task = await observer.configure(folder, command, 0);
      const expected = [sdk, join(sdk, '.emscripten'), '/bin/true', ''].join('\n');
      if (await fs.readFile(join(sdk, 'ran'), 'utf8') !== expected) throw new Error('K5 fake emcmake received unexpected SDK environment or argument');
      await step('K5', 'observed', task);
      await life.command(vscode, 'workbench.action.closeAllEditors');
      await life.command(vscode, 'loka.preview.guide');
      await step('G');
    }
    await open(kind);
  }
};

exports.run = function () {
  const life = new Lifetime();
  const kind = process.env.LOKA_SMOKE_KIND;
  return life.run(() => exports.runSuite(require('vscode'), process.env.LOKA_SMOKE_CELL, kind, life), error => publish(process.env.LOKA_SMOKE_CELL,
    'error.json', {error: String(error.stack || error)}), ({F: 1020000, S2: 250000})[kind] ?? 180000);
};
