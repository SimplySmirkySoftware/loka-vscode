import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Readable} from 'node:stream';
import type {IncomingMessage} from 'node:http';
import {mkdtempSync, mkdirSync, readFileSync, existsSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {spawn} from 'node:child_process';
import {createInstaller} from '../src/sdkInstall.ts';
import {download, removeOwned, run} from '../src/sdkInstallIO.ts';
import {platforms, sdkVersion} from '../src/sdkPins.ts';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(yes => { resolve = yes; });
  return {resolve, promise};
}
const storage = join(tmpdir(), 'store'), dest = join(storage, 'emsdk'), temp = join(storage, 'sdk-install-123abc');
function fixture(key = 'win32-x64') {
  const steps: string[] = [], reports: string[] = [], errors: string[] = [], removed: string[] = [];
  const calls: string[][] = [], downloads: string[] = [], prompts: string[] = [];
  let usable = false, facts = 0, cancel!: () => void;
  const io = {
    usable: () => usable, python: (): string | undefined => '/bin/python3', tar: 'tar',
    mkdir: async () => {}, temporary: async () => temp, remove: async (_: string, path: string) => { removed.push(path); },
    download: async (_: string, file: string, _signal: AbortSignal) => { downloads.push(file); },
    hash: async () => platforms[key]!.python!.sha256,
    run: async (cmd: string, args: string[], _cwd: string, _signal: AbortSignal) => {
      calls.push([cmd, ...args]); if (args.includes('activate')) usable = true;
    },
  };
  const ui = {
    confirm: async (message: string) => { prompts.push(message); return true; },
    progress: async (work: (step: (name: string) => void) => Promise<void>, abort: () => void) => {
      cancel = abort; await work(name => steps.push(name));
    },
    report: (message: string) => reports.push(message), output: () => {},
    failed: (message: string) => errors.push(message), found: () => { facts++; },
  };
  const installer = createInstaller(storage, platforms[key], ui, io);
  return {io, ui, installer, reports, steps, errors, calls, downloads, prompts, removed,
    get facts() { return facts; }, cancel: () => cancel()};
}
const cases = [['win32-x64', 'Windows x64'], ['darwin-arm64', 'macOS arm64'], ['darwin-x64', 'macOS x64'],
  ['linux-x64', 'Linux x64'], ['linux-arm64', 'Linux arm64']];
for (const [key, label] of cases) test(key + ' uses the advertised size and interpreter and publishes success', async () => {
  const f = fixture(key), pin = platforms[key]!;
  await f.installer.install();
  assert.deepEqual(f.errors, []);
  assert.ok(readFileSync('README.md', 'utf8').includes('| ' + label + ' | ' + pin.mib + ' MiB |'));
  assert.deepEqual(f.prompts, ['Install Emscripten SDK ' + sdkVersion + '? Download approximately ' + pin.mib + ' MiB to ' + dest + '.']);
  const python = pin.python ? join(temp, key.startsWith('win32') ? 'python.exe' : 'bin/python3') : '/bin/python3';
  assert.deepEqual(f.calls.slice(-2), ['install', 'activate'].map(action => [python, join(dest, 'emsdk.py'), action, sdkVersion]));
  assert.deepEqual(f.removed, [dest, temp]);
  assert.deepEqual(f.reports, ['Emscripten SDK installed at ' + dest]);
  assert.equal(f.facts, 1);
});

test('unsupported host provides manual setup guidance before prompting', async () => {
  const f = fixture('win32-arm64');
  await f.installer.install();
  assert.match(f.errors[0], /Check platform.*manual SDK setup in the README/);
  assert.equal(f.prompts.length + f.removed.length, 0);
});

test('declining the reserved modal skips effects and a second invocation is refused', async () => {
  const f = fixture();
  const answer = deferred<boolean>();
  f.ui.confirm = () => answer.promise;
  const first = f.installer.install();
  await f.installer.install();
  assert.match(f.reports[0], /already running/);
  answer.resolve(false); await first;
  assert.equal(f.steps.length + f.downloads.length + f.removed.length, 0);
  f.io.usable = () => true;
  f.ui.confirm = async () => true;
  await f.installer.install();
  assert.match(f.reports[1], /already installed/);
  assert.equal(f.downloads.length + f.removed.length, 0);
});

test('bad bootstrap hash stops before extraction and cleans temporary files', async () => {
  const f = fixture();
  f.io.hash = async () => 'bad';
  await f.installer.install();
  assert.match(f.errors[0], /Verify bootstrap Python.*SHA-256 mismatch/);
  assert.equal(f.calls.length, 1);
  assert.ok(f.calls[0].includes('--strip-components=1'));
  assert.equal(f.removed.at(-1), temp);
  assert.equal(f.facts, 0);
});

test('Linux requires python3 before touching storage', async () => {
  const f = fixture('linux-x64');
  f.io.python = () => undefined;
  await f.installer.install();
  assert.match(f.errors[0], /Locate Python.*python3 on PATH/);
  assert.equal(f.removed.length + f.downloads.length, 0);
});

for (const action of ['install', 'activate']) test(action + ' exit names the failed step and cleans up', async () => {
  const f = fixture('linux-arm64');
  const simulate = f.io.run;
  f.io.run = async (...args) => {
    if (!args[1].includes(action)) { await simulate(...args); return; }
    const child = Object.assign(new EventEmitter(), {stdout: Readable.from([]), stderr: Readable.from([])});
    const done = run(args[0], args[1], args[2], args[3], () => {}, (() => child) as unknown as typeof spawn);
    child.emit('close', 23, null);
    await done;
  };
  await f.installer.install();
  assert.match(f.errors[0], new RegExp('emsdk ' + action + '.*exited with 23'));
  assert.equal(f.removed.at(-1), temp);
  assert.equal(f.facts, 0);
});
test('final discovery gates sdkFound', async () => {
  const f = fixture('linux-x64');
  f.io.usable = () => false;
  await f.installer.install();
  assert.match(f.errors[0], /Verify installed SDK/);
  assert.equal(f.facts, 0);
});

test('cancel during download aborts the transfer and removes temporary files', async () => {
  const f = fixture();
  f.io.download = async (_url, _file, signal) => {
    f.cancel(); signal.throwIfAborted();
  };
  await f.installer.install();
  assert.match(f.reports[0], /cancelled/);
  assert.equal(f.calls.length + f.facts, 0);
  assert.equal(f.removed.at(-1), temp);
});

test('cancel during child kills it and cleanup waits for close', async () => {
  const f = fixture('linux-x64');
  const started = deferred<void>();
  let killed = false;
  const child = Object.assign(new EventEmitter(), {stdout: Readable.from([]), stderr: Readable.from([]),
    kill() { killed = true; }});
  f.io.run = async (command, args, cwd, signal) => {
    if (!args.includes('install')) return;
    const done = run(command, args, cwd, signal, () => {}, (() => child) as unknown as typeof spawn);
    started.resolve(); await done;
  };
  const done = f.installer.install();
  await started.promise; f.cancel();
  assert.equal(killed, true);
  assert.ok(!f.removed.includes(temp));
  child.emit('close', null, 'SIGKILL'); await done;
  assert.match(f.reports[0], /cancelled/);
  assert.equal(f.removed.at(-1), temp);
});

test('owned removal replaces stale SDK contents and refuses an outside destination', async t => {
  const root = mkdtempSync(join(tmpdir(), 'loka-remove-'));
  t.after(() => rmSync(root, {force: true, recursive: true}));
  const store = join(root, 'storage'), outside = join(root, 'emsdk'), dest = join(store, 'emsdk');
  for (const path of [dest, outside]) { mkdirSync(path, {recursive: true}); writeFileSync(join(path, 'stale'), 'old'); }
  await removeOwned(store, dest);
  assert.ok(!existsSync(dest));
  await assert.rejects(removeOwned(store, outside), /Refusing/);
  assert.ok(existsSync(join(outside, 'stale')));
});

test('download follows HTTPS redirects, rejects downgrade, excess hops and non-200', async t => {
  const root = mkdtempSync(join(tmpdir(), 'loka-get-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const file = join(root, 'body');
  async function get(replies: [number, string?][], urls: string[]) {
    return download('https://origin.test/start', file, new AbortController().signal, async url => {
      urls.push(url.href);
      const [statusCode, location] = replies.shift()!;
      return Object.assign(Readable.from(['contents']), {statusCode, headers: {location}}) as unknown as IncomingMessage;
    });
  }
  const urls: string[] = [];
  await get([[302, 'https://next.test/source'], [307, '/end'], [200]], urls);
  assert.deepEqual(urls, ['https://origin.test/start', 'https://next.test/source', 'https://next.test/end']);
  assert.equal(readFileSync(file, 'utf8'), 'contents');
  await assert.rejects(get([[301, 'http://bad.test/']], []), /HTTPS required/);
  await assert.rejects(get(Array(5).fill([302, '/loop']), []), /Too many redirects/);
  await assert.rejects(get([[503]], []), /HTTP 503/);
});

test('aborting a streamed response closes the input and the archive writer', async t => {
  const root = mkdtempSync(join(tmpdir(), 'loka-abort-get-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const controller = new AbortController();
  const response = Object.assign(new Readable({
    read() { this.push('partial'); controller.abort(); },
  }), {statusCode: 200});
  await assert.rejects(download('https://origin.test/archive', join(root, 'archive'), controller.signal,
    async (_url, signal) => {
      assert.equal(signal, controller.signal);
      return response as unknown as IncomingMessage;
    }), {name: 'AbortError'});
  assert.ok(response.destroyed);
});
