import {sdkSearchGuidance, type Sdk} from './sdk.ts';
import type {App} from './catalog.ts';
import {createMailbox} from './mailbox.ts';

/** One setup invocation carries the guide destination through the task and preview owners. */
export type SetUp = Readonly<{kind: 'SET_UP'; guide(): void}>;

/** Preview destination fixed at build acceptance, including the folder URI used for preferences. */
export type FilePreview = Readonly<{setup?: SetUp; app: App; skins?: readonly string[]; directory: string; folderUri: string}>;

export type FileStart = Readonly<{kind: 'FILE'; cwd: string; folderUri: string; path: string; configured?: true}>;

export type Resume = FileStart | Readonly<{kind: 'CONFIGURED_SETUP'; setup: SetUp; folderUri: string}>;
type Prepared = Operation | Readonly<{message: string}>;
type SelectedSetup = Readonly<{kind: 'SELECTED_SETUP'; display: FilePreview}>;
export type Decision = SelectedSetup | Readonly<{message: string}> | (() => Prepared);
export type PreviewOffer = Readonly<{
  /** Cost: one scaffold prompt or serial selection request; deliver one admitted action. */
  decide(): Promise<Decision>;
}>;

/** Immutable admitted task input, retained through acquisition and completion. */
export type Operation = Readonly<{sdk: Sdk; cwd: string; origin: 'COMMAND' | 'SAVE'} & ({kind: 'CONFIGURE'; command: string; resume?: Resume}
  | {kind: 'BUILD'; directory: string; target: string; display?: FilePreview})>;

type Command = Readonly<{kind: Operation['kind']}> | Resume | SetUp;
export type BuildStart = Command | SelectedSetup | Readonly<{kind: 'SAVE'}>;

/** Wiring owns the panel lifetime marker, folder URI and resolved build directory. */
export type SaveScope = Readonly<{panel: object; folder: string; directory: string}>;
type OpenWindow = Readonly<{kind: 'OPEN';
  /** Cost: Build once when discarding an open window; releases its single clock registration. */
  cancel(): void;
}>;
type Demand = Readonly<{scope: SaveScope; window: OpenWindow | {readonly kind: 'DUE'}}>;

/** Cost: Build compares one pending scope per arrival or admission, no rows. */
function sameScope(scope: SaveScope, current: SaveScope | undefined): boolean {
  return current !== undefined && current.panel === scope.panel &&
    current.folder === scope.folder && current.directory === scope.directory;
}

/** Activation-owned task ports. Execution identity belongs to the task service. */
export type BuildPorts<E extends object> = Readonly<{
  admitted(): boolean;
  /** Cost: idle trusted start once; folder admission and one operation, scaffold offer or diagnostic. */
  prepare(start: BuildStart): Operation | PreviewOffer | Readonly<{message: string}>;
  /** Cost: Build calls once per accepted file start; Selection records one destination identity. */
  fileAccepted(display: FilePreview): void;
  execute(operation: Operation): PromiseLike<E>;
  /** Cost: Build on success once; ordinary reload or one Selection-owned FILE request. */
  reload(display?: FilePreview): Promise<void> | void;
  /** Cost: Build once per automatic attempt or covering BUILD; wiring samples its slot and settings, no rows. */
  saveScope(): SaveScope | undefined;
  /** Cost: Build per new idle window; one timer, cancelled once on replacement, coverage or shutdown. */
  after(ms: number, callback: () => void): () => void;
  /** Cost: only after a Configure process fails; at most one task PATH lookup for a bare emcmake launcher. */
  toolFound(word: string, cwd: string, env?: Readonly<Record<string, string>>): Promise<boolean>;
  /** Cost: one status write; Configure success checks the catalog, late detail amends only its operation. */
  report(message: string, cause?: Operation | 'configured', detail?: string): void;
  /** Nonthrowing asynchronous fault sink. Cost: once per failed settlement drain. */
  fault(error: unknown): void;
}>;

/** Cost: match the bare launcher at the start, without parsing the task shell command. */
const emcmakeWord = /^[ \t\r\n]*(emcmake(?:\.(?:bat|cmd|exe|py))?)(?=[ \t\r\n]|$)/i;
const configureHelp = 'https://github.com/SimplySmirkySoftware/loka-vscode#if-configure-cannot-find-emcmake';

/** Acquisition owns early end facts; the acquired identity selects its outcome. */
export type BuildRun<E> = Readonly<{kind: 'IDLE' | 'DISPOSED'}
  | {kind: 'ASKING'; start: BuildStart}
  | {kind: 'STARTING'; operation: Operation; early: ReadonlyArray<Readonly<{execution: E; exit: number | undefined; process: boolean}>>}
  | {kind: 'RUNNING'; operation: Operation; execution: E}>;
type Event<E> = Readonly<{kind: 'DISPOSE'} | Command | {kind: 'ANSWER'; decision: Decision} | {kind: 'SAVED'; scope: SaveScope} | {kind: 'WINDOW'; window: OpenWindow}
  | {kind: 'SETTLED'; request: Promise<void>} | {kind: 'WAKE'} | {kind: 'ACQUIRED'; execution: E}
  | {kind: 'MISSING_TOOL'; operation: Operation; failure: string; word: string}
  | {kind: 'REJECTED'; error: unknown} | {kind: 'PROCESS_ENDED'; execution: E; exit: number | undefined}
  | {kind: 'TASK_ENDED'; execution: E}>;

/** Construct one activation's build owner.
 * Cost: activation once; no task rows walked. */
export function createBuild<E extends object>(ports: BuildPorts<E>) {
  return new class Build {
    private run: BuildRun<E> = {kind: 'IDLE'};
    private demand?: Demand;
    private settling?: Promise<void>;
    private readonly mailbox = createMailbox<Event<E>>(event => this.handle(event), () => this.handle({kind: 'DISPOSE'}));

    /** Cost: wiring once per eligible document; posts its scope without walking any rows. */
    saved(scope: SaveScope): void { this.mailbox.post({kind: 'SAVED', scope}); }
    /** Cost: each timer or promise callback posts one owner event and reports at most one drain fault. */
    private postAsync(event: Event<E>): void {
      try { this.mailbox.post(event); } catch (error) { ports.fault(error); }
    }
    /** Cost: command once; posts one owner event. */
    start(kind: Operation['kind'] = 'BUILD'): void { this.mailbox.post({kind}); }
    /** Cost: palette or notification once; post one intent. */
    setUp(intent: SetUp): void { this.mailbox.post(intent); }
    /** Cost: admitted editor once; post the captured path and folder, no task scan. */
    startFile(cwd: string, folderUri: string, path: string): void {
      this.mailbox.post({kind: 'FILE', cwd, folderUri, path});
    }
    /** Cost: process listener per end; posts one identity/result pair. */
    ended(execution: E, exit: number | undefined): void { this.mailbox.post({kind: 'PROCESS_ENDED', execution, exit}); }
    /** Cost: task listener per end; posts one execution identity. */
    taskEnded(execution: E): void { this.mailbox.post({kind: 'TASK_ENDED', execution}); }
    /** Cost: deactivate once; posts one event, task remains owned by the service. */
    dispose(): void { this.mailbox.post({kind: 'DISPOSE'}); }

    /** Cost: mailbox once per event; own run, demand and settlement only. STARTING copies its early facts
     * per end; ACQUIRED scans those facts at most twice, with no foreign task walk. */
    private handle(event: Event<E>): void {
      if (this.run.kind === 'DISPOSED') return;
      /** Cost: replacement, covering command or shutdown once; release the single owned window. */
      const clearDemand = (): void => {
        const window = this.demand?.window;
        this.demand = undefined;
        if (window?.kind === 'OPEN') window.cancel();
      };
      /** Cost: terminal transition or matching settlement/expiry once; inspect one owned deadline. */
      const wakeIfDue = (): void => {
        if (this.demand?.window.kind === 'DUE') this.mailbox.post({kind: 'WAKE'});
      };
      const setupOf = (operation: Operation) => operation.kind === 'BUILD' ? operation.display?.setup
        : operation.resume?.kind === 'CONFIGURED_SETUP' ? operation.resume.setup : undefined;
      const intentOf = (start: BuildStart) => start.kind === 'SET_UP' ? start
        : start.kind === 'CONFIGURED_SETUP' ? start.setup : start.kind === 'SELECTED_SETUP' ? start.display.setup : undefined;
      /** Cost: one reconciled or running end; publish once, resume at most one captured start after Configure. */
      const finish = (process: boolean, exit: number | undefined): void => {
        if (this.run.kind !== 'RUNNING') return;
        const operation = this.run.operation;
        this.run = {kind: 'IDLE'};
        const name = operation.kind === 'CONFIGURE' ? 'Configure' : 'Build';
        if (!process) ports.report(name + ' ended without a process result');
        else if (operation.kind === 'CONFIGURE' && exit === undefined) ports.report('Configure ended without an exit code');
        else if (exit === 0) {
          if (operation.kind === 'CONFIGURE') {
            if (operation.resume) this.mailbox.post(operation.resume);
            ports.report('Configured', operation.resume?.kind === 'CONFIGURED_SETUP' ? undefined : 'configured');
          } else {
            ports.report('Built ' + operation.target);
            const request = ports.reload(operation.display);
            if (request) {
              this.settling = request;
              void request.then(() => this.postAsync({kind: 'SETTLED', request}));
            }
          }
        } else {
          const failure = name + ' failed: ' + String(exit);
          const word = operation.kind === 'CONFIGURE' && emcmakeWord.exec(operation.command)?.[1];
          ports.report(failure, word ? operation : undefined);
          if (word) void ports.toolFound(word, operation.cwd, operation.sdk.kind === 'found' ? operation.sdk.env : undefined).then(found => {
            if (!found) this.postAsync({kind: 'MISSING_TOOL', operation, failure, word});
          }, ports.fault);
        }
        if (!process || exit !== 0) setupOf(operation)?.guide();
        wakeIfDue();
      };
      /** Cost: one prepared result; start at most one native task or publish its diagnostic. */
      const execute = (operation: Operation | Readonly<{message: string}>, start: BuildStart): void => {
        if ('message' in operation) {
          if (start.kind !== 'SAVE') ports.report(operation.message);
          intentOf(start)?.guide();
          return;
        }
        if (start.kind === 'BUILD' && this.demand && !this.settling &&
            sameScope(this.demand.scope, ports.saveScope())) clearDemand();
        this.run = {kind: 'STARTING', operation, early: []};
        if (operation.kind === 'BUILD' && operation.display && !operation.display.setup) ports.fileAccepted(operation.display);
        let pending: PromiseLike<E>;
        try { pending = ports.execute(operation); }
        catch (error) { this.mailbox.post({kind: 'REJECTED', error}); return; }
        Promise.resolve(pending).then(execution => this.postAsync({kind: 'ACQUIRED', execution}),
          error => this.postAsync({kind: 'REJECTED', error}));
      };
      /** Cost: one admitted start; one preparation and at most one prompt or task. */
      const launch = (start: BuildStart): void => {
        const result = ports.prepare(start);
        if ('decide' in result) {
          this.run = {kind: 'ASKING', start};
          void result.decide().then(decision => this.postAsync({kind: 'ANSWER', decision}),
            error => this.postAsync({kind: 'ANSWER', decision: {message: String(error)}}));
        } else execute(result, start);
      };
      switch (event.kind) {
        case 'MISSING_TOOL': {
          if (this.run.kind !== 'IDLE') return;
          const message = `${event.failure}; ${event.word} not found on VS Code's PATH`;
          const sdk = event.operation.sdk;
          const searched = sdk.kind === 'absent' ? sdk.searched : [sdk.root];
          ports.report(message, event.operation, sdkSearchGuidance(searched, sdk.kind === 'absent') + '\n' + message + '\n' + configureHelp);
          return;
        }
        case 'SAVED': {
          const scope = event.scope;
          if (this.demand && sameScope(this.demand.scope, scope)) return;
          clearDemand();
          if (this.run.kind === 'IDLE') {
            const window: OpenWindow = {kind: 'OPEN',
              cancel: ports.after(200, () => this.postAsync({kind: 'WINDOW', window}))};
            this.demand = {scope, window};
          } else this.demand = {scope, window: {kind: 'DUE'}};
          return;
        }
        case 'ANSWER': {
          if (this.run.kind !== 'ASKING') return;
          const {start} = this.run;
          this.run = {kind: 'IDLE'};
          const {decision} = event;
          if (typeof decision !== 'function' && 'message' in decision) execute(decision, start);
          else if (!ports.admitted()) execute({message: 'Trust the workspace to build'}, start);
          else if (typeof decision === 'function') execute(decision(), start);
          else launch(decision);
          wakeIfDue();
          return;
        }
        case 'WINDOW':
          if (this.demand?.window !== event.window) return;
          this.demand = {scope: this.demand.scope, window: {kind: 'DUE'}};
          wakeIfDue();
          return;
        case 'SETTLED':
          if (event.request !== this.settling) return;
          this.settling = undefined;
          wakeIfDue();
          return;
        case 'WAKE': {
          if (this.run.kind !== 'IDLE' || this.demand?.window.kind !== 'DUE' || this.settling) return;
          const scope = this.demand.scope;
          this.demand = undefined;
          if (sameScope(scope, ports.saveScope())) launch({kind: 'SAVE'});
          return;
        }
        case 'SET_UP': case 'CONFIGURED_SETUP': case 'FILE': case 'BUILD': case 'CONFIGURE':
          if (this.run.kind !== 'IDLE') { ports.report('Build already active'); return; }
          if (!ports.admitted()) { ports.report('Trust the workspace to build'); intentOf(event)?.guide(); return; }
          launch(event);
          return;
        case 'ACQUIRED': {
          if (this.run.kind !== 'STARTING') return;
          const early = this.run.early;
          const end = early.find(fact => fact.execution === event.execution && fact.process)
            ?? early.find(fact => fact.execution === event.execution);
          this.run = {kind: 'RUNNING', operation: this.run.operation, execution: event.execution};
          if (end) finish(end.process, end.exit);
          return;
        }
        case 'REJECTED':
          if (this.run.kind !== 'STARTING') return;
          const setup = setupOf(this.run.operation);
          const name = this.run.operation.kind === 'CONFIGURE' ? 'Configure' : 'Build';
          this.run = {kind: 'IDLE'};
          ports.report(name + ' failed: ' + String(event.error));
          setup?.guide();
          wakeIfDue();
          return;
        case 'PROCESS_ENDED': case 'TASK_ENDED': {
          const process = event.kind === 'PROCESS_ENDED';
          const exit = event.kind === 'PROCESS_ENDED' ? event.exit : undefined;
          if (this.run.kind === 'STARTING') {
            this.run = {kind: 'STARTING', operation: this.run.operation, early: [...this.run.early, {execution: event.execution, exit, process}]};
            return;
          }
          if (this.run.kind !== 'RUNNING' || this.run.execution !== event.execution) return;
          finish(process, exit);
          return;
        }
        case 'DISPOSE':
          this.run = {kind: 'DISPOSED'};
          this.settling = undefined;
          clearDemand();
          return;
      }
    }
  }();
}
