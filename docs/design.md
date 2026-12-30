# Loka Preview design

## Packaging and release

The `files` allowlist in `package.json` selects the payload for both vsce and development placement. It includes the manifest, README, MIT licence, compiled entry point and runtime modules, and walkthrough Markdown. Placement stores the runtime in an immutable generation and rewrites manifest paths. The VSIX keeps the original runtime paths. The package test verifies the archive and compares its file list with a placed generation.

To cut a release, bump `version` in `package.json`, sync the lockfile, merge, then publish a GitHub Release tagged `v<version>`. The release workflow checks the exact tag, builds and tests that revision, and attaches its versioned VSIX. An existing asset of the same name causes the upload to fail.

The release workflow has two jobs. `package` runs repository and dependency code with a read-only token and hands the VSIX over as a workflow artifact. `attach` holds the write permissions, checks out nothing, and only attests the file's build provenance and uploads it. Both workflows install with `npm ci --ignore-scripts`: no dependency needs an install script to build, test or package. Actions are pinned by commit; `.github/dependabot.yml` proposes updates for them and for the npm lockfile. A third job, `marketplace`, publishes the same VSIX to the Visual Studio Marketplace; it runs only when the repository variable `MARKETPLACE_PUBLISH` is `true`, after `attach`, with the token `VSCE_PAT` held by the `marketplace` environment and a read-only repository token.

## VS Code shell

The extension owns the Chromium cells for the production document’s startup,
disposal, load failures, nonce and CSP, plus one component through the shell.
Run `node test/browser/run.mjs` with `LOKA_WEB_BUILD` set
to the absolute `web` preset build directory (the Release modules the extension previews by default). Set `LOKA_OUTSIDE_APP_STAGE`
to the stage from [WebOutsideAppTest.sh](https://github.com/SimplySmirkySoftware/Loka/blob/main/tests/scripts/WebOutsideAppTest.sh) to check the outside app and picture.

The shell procedures live in `src/previewHtml.ts` (documents),
`src/preview.ts` (panel lifetime), `src/build.ts` (task lifetime), and
`src/catalog.ts` (synchronous catalog decoding and current-example resolution).
`src/wire.ts` supplies the native VS Code ports. Externally destroyed documents
(panel close or window reload) terminate abruptly: there is no host disposal
call and no completion acknowledgement.

Each owner uses an event queue: nested calls only enqueue, so the current event
may still install a document, post disposal, or launch a task before a queued
close/dispose takes effect. The task owner retains early end facts and reconciles
them by execution identity at acquisition, preferring process results; rejection
or disposal drops them. Unexpected exceptions stop that owner's queue permanently;
recovery requires reopening the panel or reloading the window. Panel access uses
an `install` / `postDispose` capability seam: the adapter revokes capability
synchronously on native disposal before posting CLOSE. Native disposal and fault
retirement share a capability-taking cleanup path.

The first workspace folder owns the Web build. It can be the app project or the Loka
checkout. For extension development, open the repository in Remote WSL with
Node/npm and an activated Emscripten SDK. With extension dependencies
installed, select **Loka: Preview Extension** and press F5. The unchanged
prelaunch task runs a clean `npm run build`; a failed build stops launch (do not
choose Debug Anyway). The Extension Development Host cannot open the folder
that the debugging window already has open: VS Code drops such a folder
argument and opens an empty window, and Open Folder on the same folder only
focuses the first window. Open the app project or the Loka checkout there and run the commands in that
window. Opening a source file does not open or select a preview.

**Workspace installation.** The install/trust/restart protocol is
runtime-verified on a local Linux window (the VS Code 1.145.3 probe and smoke
cells W/WR below) and, by the hand run recorded below, in a Remote WSL window
with the Loka repository on a Windows drive. F5 above remains the route for
developing the extension itself.

From the extension root, with dependencies installed, set `workspace` to the absolute
path of the existing app folder or Loka checkout and run `npm run place -- "$workspace"` (Node and npm must be on the
shell's `PATH`; in a WSL shell without them, source the emsdk environment
first). In Extensions, find **Loka Preview**
under **Workspace Recommendations** and choose **Install Workspace Extension**,
then run **Loka: Open Preview**. The trust modal belongs to VS Code. Placement
alone does not install the extension. To update, run `npm run place -- "$workspace"` and reopen
the window; no reinstall is needed. Updating through Reload Window in a running
window has not been runtime-verified. Use F5 for extension debugging with source maps.

Placement holds `.place.lock/` during the build, copies the selected runtime
files into a private stage, validates the rewritten manifest and its reachable
relative requires, then publishes an immutable `gen-*` directory. A single
manifest rename commits the new `main`. Placement never deletes published
generations: even an older manifest already read by an open window remains
usable. After many updates, **close every window for this workspace** and run
`npm run place:clean -- "$workspace"`; it keeps the current generation and removes other
`gen-*` and leftover `.stage-*` directories. The command cannot check whether
windows are closed. Placement prints this cleanup reminder above 20 generations.

Recovery:

- A leftover lock means another placement is running or was interrupted. Only
  after confirming none is running, remove `.place.lock/`
  and rerun `npm run place -- "$workspace"`. An interrupted first placement may leave only
  `.stage-*` / `gen-*`, without a manifest; it is not yet a scannable extension
  and the next placement accepts that layout. Other unowned contents are refused.
- If `git clean -fdx` or another external action deletes `.vscode/extensions/`,
  opening a window while the copy is absent silently drops VS Code's workspace
  installation record. Run `npm run place -- "$workspace"` and **Install Workspace Extension**
  again. An unreadable/missing manifest at startup has the same recovery.
- After switching extension branches, run `npm run place -- "$workspace"`: the installed copy otherwise
  continues to run its old code. Catalog schema checks are the existing version
  handshake; placement adds no extension/module version negotiation.

The caller supplies the workspace to both package scripts. The destination is
`.vscode/extensions/loka-preview` in that workspace. The Loka checkout ignores
its placed extensions. The W/WR fixtures live under `test/smoke`.
The installer knows its own package directory and the supplied workspace root;
it does not discover repository layout. The user owns cleanup and reinstallation.

The removed `loka.preview.module` and `loka.preview.buildCommand` settings are
no longer read. Remove those overrides and set `loka.preview.buildDirectory`
and `loka.preview.configureCommand` together. The former is absolute or relative
to the first workspace folder; the latter is responsible for configuring that
directory. The extension neither infers nor rewrites presets. For the presets in the Loka checkout (`LOKA_DIR`), the pairs are:

| Preset | buildDirectory | configureCommand |
| --- | --- | --- |
| web | `build/wasm/web` | `emcmake cmake --preset web` |
| testing-web | `build/wasm/testing` | `emcmake cmake --preset testing-web` |

A terminated Configure process reports `Configure ended without an exit code`. A nonzero exit is reported immediately. Only a bare, unquoted
first word matching `emcmake` case-insensitively, optionally suffixed with `.bat`,
`.cmd`, `.exe` or `.py`, triggers an asynchronous lookup on the admitted SDK PATH (the extension-host PATH when discovery misses)
(PATHEXT on Windows). A miss appends `<captured word> not found on VS Code's PATH` and
writes SDK instructions and the repository troubleshooting URL to Loka Preview output.
Build accepts the hint only while idle, and the status writer checks that the same
operation still owns the report. The task shell can have a different PATH. Configure and Build capture SDK discovery at admission. Each candidate gets one regular-file probe for `upstream/emscripten/emcmake` (executable on POSIX) or `upstream/emscripten/emcmake.bat` on Windows. A successful launcher probe triggers one regular-file check for `<root>/.emscripten`, without reading it or requiring execute permission. The selected root and its `upstream/emscripten` directory prefix the inherited PATH. The task also sets `EMSDK=<root>` and `EM_CONFIG=<root>/.emscripten`. With EMSDK_PYTHON unset on Windows or macOS, discovery lists the selected SDK’s python directory once and probes entries in descending lexical order until it finds a usable interpreter for EMSDK_PYTHON. Emscripten reads the configuration. An unusable explicit SDK setting refuses Configure and leaves Build available.

Use **Loka: Configure**, **Loka: Select Example**, **Loka: Build**, then
**Loka: Open Preview**. Configure and Build share one task owner and refuse a
second operation during acquisition or execution. Configure needs trust and a
folder, but no catalog; success reports `Configured` without reloading. Build
reads the catalog and selection at admission and starts a `cmake` process with
`--build`, the absolute build directory, `--target`, and the selected target as
separate arguments, with the workspace folder as cwd. Configure uses a shell
command with the same cwd. Changes to the Configure shell's environment do not
persist into a later Build task. Build keeps its immutable operation through
completion, reports the captured target on success, and calls parameterless
reload on the current panel, if any. It never opens a panel.

Select reads the catalog after trust admission and presents its labels in
producer order. It saves only the chosen identity in `workspaceState`, under a
key containing the opening folder's URI. Cancellation does nothing. Successful
persistence calls the activation's current-slot reload, never a captured panel.
Picker, persistence, reload and error-notification failures are contained by the
asynchronous handler. An activation-owned Selection serializes picker and
file-build saves in request order. Build and preview preparation read its last committed identity
for the folder, loaded from workspace storage on first use. A rejected save
keeps that identity. Shutdown releases queued requests and display continuations.
A storage write already issued can still settle.

**Loka: Select Skin** reads the build catalog only in a trusted workspace. Catalog
versions 1 and 2 can publish `skins`, an ordered array of unique strings with
`web` first. The picker presents that order. In an untrusted workspace, or
when the catalog is missing, unreadable, malformed or omits the field, the
picker uses the historical order `web`, `win32`, `macos`, `classic`. It stores the chosen name in `workspaceState` under
`loka.preview.skin:<folder URI>`, using the folder captured before the picker
opens. The picker marks the requested preference, not the skin actually applied
by the module. Missing, non-string or unknown saved values resolve to the first
name (`web`). Successful persistence reloads the current preview, if any; the
next Open otherwise reads the preference. Cancellation changes nothing. A late
skin save can finish after shutdown. It uses the captured key, borrows the
current panel on success and contains notification failures.

Each successful preparation reads the skin into an immutable document input;
the factory receives it as `lokaSkin` through the existing script escaping.
A file build captures the available names with its destination and reads the
folder's preference when preparing the document.
Preview replacement checks trust before preparation. This does not claim command
availability in Restricted Mode: the manifest disables the extension there.

Extension/module version skew is outside the admission fingerprint: an older
module falls back to `web` for unknown names or ignores the option, while an
extension predating catalog skins offers only its shipped names. If a selection has no effect, align
the extension and workspace module versions. There is no applied-skin response
or capability handshake. Runtime-verified in Linux VS Code 1.145.3 with the
development extension, within one session: selecting `web` ↔ `macos` changes the
replacement document's marker offset (HelloWorld inner Box padding; MineSweeper
Window content margin), and reopening the picker reports the selected skin as
`Requested`. This does not verify persistence across restart, the Reload
command, completion of old-document disposal, other skins or the four VS Code
themes. This repository’s CI requires the skin-selection flow in F.

Build and every preview replacement read trust afresh. When the extension is
running (for example in the development host), untrusted workspaces run no task
and receive a script-free MESSAGE page; Select Example does not read the catalog.
For a workspace-installed copy in Restricted Mode, VS Code does not load the
extension at all: Loka commands do not exist and its own refusal page is not reached.
Catalog reads and validation are synchronous at Select, Build and replacement
preparation, with no file watcher or configuration listener; the save listener
queues demand without reading the catalog. Missing, malformed,
unsupported-version, empty and unreadable catalogs diagnose **Configure**.
A nonempty saved identity absent from a valid catalog diagnoses **Select Example**;
it never falls back silently. Missing or empty selection uses `apps[0]`, without
sorting or promising HelloWorld as the default. Explicit identity survives
reordering. Validation precedes task creation and resource URI derivation, using
the producer's lexical path rules. The build directory is the lexical containment root for catalog paths;
the selected JavaScript file’s directory is the webview resource root;
JavaScript, companion Wasm and factory name come from the validated row. Missing
artifacts diagnose **Build**. Open reveals an existing panel; Reload replaces it.

The following limitations are intentional and pinned by the shell tests:

- Build completion and displayed artifacts are not paired. Selecting B during a
  build of A can load B immediately and A's completion can reload B again. B may
  be missing, stale or fail startup. Preview status can overwrite the captured
  target's success report in the shared status item.
- Replacement resolves selection, settings and a newly validated catalog when
  preparing installation, including after disposal acknowledgement or the two
  second timeout. Intermediate selections may never be displayed. Reloads
  during DISPOSING retain the original deadline and produce no extra disposal
  post or replacement.
- Manual settings changes and catalog regeneration leave the current document
  untouched until the next operation. A picker may save an identity removed
  after it opened; subsequent resolution diagnoses it. Without explicit
  selection, catalog reordering or membership changes may change the default.
- A running task retains its initial target and directory. Success reloads the
  panel that exists then, resolving the selection and directory at replacement
  time, including after closing and reopening the panel or changing directories.
- Reload during Build uses whatever artifacts exist at replacement and browser
  fetch time. JavaScript and Wasm are not an atomic snapshot: missing, partial
  or differently aged files can fail to load. The displayed document is not
  guaranteed to be the completed task's result.
- These stale/availability outcomes do not bypass trust, schema or lexical path
  containment. Only the first workspace folder participates; no folder picker
  is provided.

### Verification before the repository split

Verified on Linux x86_64 with Node 24.19.0 and Emscripten 7.0.0: `npm run check` and `npm run build` exited 0,
`node test/artifact.cjs` passed, `node --test` over the extension tests passed,
and the mutation script with type checking enabled killed every mutant.
The extension artifact is build-verified. Native `ctest --preset testing`
exited 0; with Node available, `scriptVscodeLoka`, `scriptVscodeLokaLauncher`
and `scriptScenarioTools` pass, while without emsdk,
`scriptWebAppCatalogIntegration` prints its skip. The browser driver passed,
including `preview shell mine`. `cmake --build "$LOKA_DIR/build/wasm/web" --target LokaMineWeb` compiled and linked with an environment stripped of every emsdk
variable (`PATH=/usr/bin:/bin`).

Runtime-verified by hand on 2026-11-12 with VS Code 1.145.3 in Remote WSL
(Ubuntu), VS Code started from a shell with the emsdk environment: F5 on
**Loka: Preview Extension** starts the Extension Development Host; with a
second checkout on the WSL filesystem opened there, **Configure**, **Select
Example** (MineSweeper), **Build** and **Open Preview** show the 8x8 board and
cells react to clicks; **Select Example** (HelloWorld) followed by **Build**
replaces the panel with HelloWorld, whose buttons react. The same run showed
that the development host opens empty when the launch passes the debugging
window's own folder, which is why the launch no longer passes one.

Runtime-verified by hand on 2026-11-16 with VS Code 1.145.3 (commit dcd3ad6e,
Windows x64 host) in a Remote WSL (Ubuntu) window on the Loka checkout
under `/mnt/c`, without an Extension Development Host: `npm run place`,
**Install Workspace Extension** from Workspace Recommendations, **Open
Preview**, then **Configure** and **Build** with the emsdk environment
available, showed HelloWorld in the panel. In the same run, **Configure** from
a window without the emsdk environment failed with `emcmake: command not
found`, and `npm` was absent from a WSL shell that had not sourced it.

Runtime-verified on Linux with VS Code 1.145.3 and the development
extension: the smoke checks Configure, Build, Open Preview and Select Example
refusals in Restricted Mode. The local Linux workspace-install probe separately
verified installed-extension manifest enforcement. Workspace installation in a
native Windows or macOS window remains unverified.

Not runtime-verified: Build from a VS Code started without the emsdk environment,
New Game inside the webview, the four themes, and webview resource enforcement.

### Getting Started

**Loka: Getting Started** delegates to the native walkthrough editor. Each button invokes one palette command. **Loka: Check Emscripten SDK** uses the task trust gate, first folder and SDK search. Status shows the discovered root or the SDK diagnostic. On a miss the Loka Preview output channel lists the searched folders.

VS Code owns walkthrough progress. The activation's single `setContext` writer takes completed facts from the existing owners.

| Context key | Source |
| --- | --- |
| `loka.preview.sdkFound` | The manual check or an admitted Configure found the SDK. |
| `loka.preview.configured` | The current build catalog decoded successfully. Configure exit zero triggers one trusted read. Select, Build and preview preparation also contribute their ordinary reads. |
| `loka.preview.selected` | Selection committed a picker choice to workspace storage. |
| `loka.preview.built` | Build reconciled its own process exit zero and called its reload port. |
| `loka.preview.opened` | Preview accepted the current document's startup acknowledgement and entered RUNNING, including windowless startup. |

These keys record observed milestones. Checking SDK performs no write to the workspace and starts no task. Placement copies the five local Markdown files into the immutable generation and rewrites their manifest paths before publication.

The G cell opens the guide in the trusted development host. WG repeats the command after W installs and activates the placed extension, with native open-on-install disabled in the test profile. Both cells close editors first and require the visible, fully qualified SDK step in the workbench DOM. Runtime confirmation is pending on the pinned Linux host.

### First-open setup

The two workspace activation events match the literal paths `cmake/LokaWebApp.cmake` and `CMakeLists.txt`. Command contributions also activate the extension. Wiring decides once when trusted, either during activation or on the first grant of trust. VS Code can defer activation itself until trust is granted. Only the first workspace folder participates. A workspace memento suppresses repeat offers. Without the repository marker, wiring reads the top-level CMakeLists once and checks for the case-insensitive command invocation `loka_add_web_app` or the literal filename `LokaWebApp.cmake`. A successful decode in the configured build directory suppresses the offer. Wiring writes `loka.preview.setupShown` when presenting the two actions, including when the user dismisses them.

**Set up** and **Loka: Set Up Preview** post the same intent into Build. Configure retains its one resume value and posts it only on process success. The resumed start checks the captured folder and reads the catalog once. A missing or invalid catalog at that point diagnoses Configure and ends setup. With a usable catalog, Build waits in its existing ASKING state for Selection. At the head of the serial write queue, Selection returns the committed identity or persists the first catalog app and returns its identity on success. A stale identity diagnoses Select Example. Build admits the completed destination after checking trust and folder again, captures the SDK, then runs the target. On success the display port compares the captured app with the committed selection. A match opens or reveals the app. A different selection ends setup silently. If panel creation or reveal throws, wiring reports the Open failure and opens the guide. If installation after disposal acknowledgement or timeout throws, Preview reports the Open failure and invokes the guide carried by the pending display. The LOADING document retains the guide action until its startup result. Task and preview failures keep their diagnostics and dispatch the existing guide command.

Setup shares the command busy check, task process reconciliation, Selection storage repair and Preview replacement deadline. It introduces no timer, watcher, lifecycle phase or activation-owned progress flags. The flow smoke cell S observes the prompt and its actions after trust in F's fresh workspace copy, before F1 creates a catalog. The T3 and W fixtures have neither Loka marker.

### Creating a preview from a header

Build admits FILE under the same trust and idle checks as a task. An unregistered file uses the expected path from `previewForFile`. A missing preview for a saved `src/<Stem>.h` or `.hpp` can produce a two-choice prompt. A lexical scan captures the namespace path of a matching non-template class or struct definition. It skips ordinary strings, comments, forward declarations, preprocessor directives and literal `#if 0` branches. It scans both branches of unknown conditionals. Other source paths, unreadable headers and unknown types retain the existing diagnostic.

Build owns the outstanding prompt. Its answer returns through the mailbox. Acceptance rechecks trust and the captured first folder, creates the previews directory if needed, and uses exclusive creation for the three-line macro file. A concurrent creator keeps its bytes. Cancellation or dismissal reports the original missing-file message. Successful creation admits one Configure task with the captured FILE as its continuation. A successful Configure posts that FILE once for fresh catalog resolution, even if the editor has moved. A missing row reports the registration guidance. A found row takes the usual Build, selection save and display path. Shutdown ignores a late answer.

### Build on save

With a preview panel open, saving a local `.cpp`, `.hpp`, `.h`, `.c`, `.cmake`, or
`CMakeLists.txt` in the first trusted workspace folder rebuilds the example selected
at build admission. This includes hidden and diagnostic panels. The resource setting
`loka.preview.buildOnSave` defaults to true. The resolved build directory is excluded,
so choosing the workspace folder or an ancestor excludes every file. JavaScript inputs
and changes made outside the editor do not trigger a build. Idle saves share a 200 ms
window from the first save. Saves during a task can request one follow-up, which waits
for any successful Preview This File selection write to settle. A hung task holds that
follow-up, and repeated editor saves can sustain one build per run. Automatic tasks
keep terminal focus and reveal disabled and request the normal panel reload on success.

An older extension that reports v2 as unsupported needs to be placed again.

## VS Code preview smoke

The optional Linux smoke in `test/smoke/` loads the development
extension with Workspace Trust enabled. Launch order is T3, R, optional T2, then F and S2 when the SDK tools are available,
with a fresh profile and owned workspace for each launch. F and S2 each copy tracked source files from the Loka checkout (`LOKA_DIR`) before Configure. W and WR follow
these cells using ordinary installed drivers (no extension development path).

| Launch | Cells, in order | Observation |
| --- | --- | --- |
| T3 | T1, K3, K2, K4, K1, K5, G, T3 | Grant trust; Build with no catalog starts no task (two-second window); Configure `/bin/sh -c 'exit 3'` reports exit 3; T3 uses `/bin/sh` for the PATH probe and task automation profile; T3 uses an isolated home with EMSDK unset and emcmake absent from its launch PATH. K4 checks exit 127 and the missing-tool hint. K1 changes the command to `exit 0` and Configure succeeds. K5 sets the SDK folder, checks the EMSDK, EM_CONFIG and argument recorded by its emcmake stub, and observes Configured. G opens the development walkthrough. First Open reports missing catalog. |
| R | R1, R3, R2, R4, R5 | Activation and all eleven contributed commands; Configure refusal; first Open refusal; Build refusal; Select Example refusal toast with no quick-input element, then successful command settlement after `notifications.clearAll`. No task starts throughout this suite. |
| T2 | T1', T2 | Grant trust and first Open with the supplied built Web tree. |
| F | F1–F10 | Configure, Build, first Open, Select Skin, Select Example, Build the selected example, Select Skin back to web, then successful and failing builds on save and creation of a component preview. |
| S2 | S2 | Grant trust in a fresh SDK workspace and wait for the setup notification as evidence of automatic activation. Press Set up, observe both task exits and the running module, then reorder the private catalog and reload to verify the committed choice. |
| W | W3, WG, W4 | Initially absent; place, trust, install from Workspace Recommendations, activate at the exact placed path. WG opens the installed walkthrough. Place a marked payload and restart without reinstall, observing the changed status. |
| WR | WR1, WR2 | Cancel an untrusted install at the VS Code trust modal; restart W’s installed profile with fresh shared storage and verify no extension, command or status while the install record persists. |

Only W/WR pass `--shared-data-dir`, isolating trust as well as user data. Their
driver is placed in each fresh `--extensions-dir` and declares untrusted-workspace
support. Git is disabled and no `.vscode/extensions.json` is created. The driver
queries `@recommended ` and waits for the Workspace Recommendations row before
installing; after granting trust it closes the modal trust editor. WR sends the
install without awaiting its promise, then clicks Cancel through CDP. W/WR cover
installation, activation, update and refusal; T/F own preview rendering evidence.

K3 is provisional until K2 passes. R runs only after K1 passes; otherwise it is
printed as not run because its control is not established. Positive task
observations subscribe before checking an empty execution list and invoking the
command. Exactly one start must match name, source, definition type, workspace
folder, ShellExecution command line or ProcessExecution `cmake` and the entire args array, and cwd; process events must refer to that
same execution object. The window includes events before command settlement and
500 ms after task completion. `processId` is diagnostic only. This is attribution
within an isolated fixture, not proof of causation. K1 uses the same subscription
code in a separate launch; it does not prove that R's particular subscription
instance could fire. The same-launch folder-setting update awaits
`ConfigurationTarget.WorkspaceFolder` and reads a newly obtained configuration.

Status observations are narrow. `Loka: Running` means the document called
`module.web.start()`, reported status 0 and the extension accepted its `started`
message; it does not prove rendering, continued health or current-source origin.
The missing-catalog status means ENOENT at the effective build directory. Refusal
statuses identify the admission branches. R3, R2 and R4 alternate status text so
R4 cannot pass using R3's old text. R5 uses the toast and absence of quick-input
elements before and during the command, conditional on the fresh profile and pin;
it is not a general proof that no picker opened.

F owns a fresh build tree under its run directory and never uses LOKA_WEB_BUILD.
Each cell starts with no task execution and no visible quick input. A failed cell
leaves later cells reported as not run because an earlier cell failed.

| Cell | What the exit observation establishes |
| --- | --- |
| F1 | Configure task identity and exit 0, `Configured`, and a catalog file. Before F2, fixture ids must be `LokaHelloWeb` and `LokaMineWeb` in that order. |
| F2 | Build task identity for apps[0], exit 0 and `Built <target>` before a panel exists. |
| F3 | First Open, `Running`, and HelloWorld's `Loka Sample` leaf offset for `web`. This offset is inner Box padding, not Window content margin. |
| F4 | Picker selects `macos`; root background and first Button background/radius match the vocabulary; HelloWorld's offset changes to that skin's spacing; reopening reports only `macos` as `Requested`. |
| F5 | Select Example chooses apps[1], whose JavaScript is absent; status is `Loka: Build the module JavaScript and Wasm files first`, body is the unprefixed text, with no script or fixture marker. |
| F6 | Build task identity for apps[1] and exit 0; `Running` and MineSweeper's `New Game` button offset for `macos`. This is Window content margin. It does not require the transient `Built` status. |
| F7 | Select `web` with focus checked independently of `Requested`; MineSweeper's Window content margin changes; reopening reports only `web` as `Requested`. |
| F8 | Saving a comment in the copied MineSweeper WebMain.cpp starts one Build with reveal Never and exit 0. The focused editor and hidden workbench panel are sampled before and after. The running module has a fresh script version and the expected New Game button. Toggling the terminal then makes the panel visible. |
| F9 | Saving `#error smoke` in the same source starts a quiet Build with a nonzero process exit and matching Build failed status. The same editor and panel checks apply. Restoring and saving the original text builds successfully and reloads the preview. |
| F10 | The private Loka workspace omits the Step2Node preview before F1. Preview This File on its header offers the expected path. Accepting starts Configure then Build, and the running webview displays the Step 2 counter. |

The shared picker procedure checks closed-before, exactly one visible widget,
active INPUT within it, the complete ordered aria-label list and exactly one
focused row. It acknowledges each single downward move before another command,
never wraps, and accepts only after observing the target row. Closing waits for
command settlement and zero visible widgets, including the F4/F7 reopen checks.
Selectors, row classes/aria-labels, `workbench.action.quickOpenSelectNext`,
`workbench.action.acceptSelectedQuickOpenItem`, `workbench.action.closeQuickOpen`
and webview `iframe#active-frame` are pin-dependent.

Every webview poll reacquires the target list and active document. Zero outer
`iframe` targets with `vscode-webview://` URLs waits; more than one fails. A local
CDP connection is closed on every path. Missing/unreadable bodies wait and cannot
satisfy either expectation. Module observations require `Running` and exactly one
visible, positive-sized fixture marker, at its body-relative offset rounded to
pixels within ±1. Skin names and spacing[2] come from [tools/style-vocab.json](https://github.com/SimplySmirkySoftware/Loka/blob/main/tools/style-vocab.json)
`webSkins`; equal `web` and `macos` values fail the fixture premise.

F also checks root background and first Button background/radius after F4 and F7
against the vocabulary. Fixed CDP code reads computed colours (including host
system-colour probes); data is compared in Node, never spliced into evaluated
expressions. F does not cover all skin values, pixels, continued module
health, old-document disposal completion, restart persistence or theme coverage.
W/WR cover installed-extension manifest enforcement. Reload, Remote WSL/Windows
hosts and the default relative build path remain outside the smoke. CDP captures no images.

From the extension root, use the [README setup](../README.md#develop-and-test)
to prepare the pinned Loka checkout, Web build, emsdk and VS Code executable.
Build the extension immediately before collecting evidence, and keep its
`out/` and any supplied Web tree unchanged during the run:

```sh
export LOKA_DIR="${LOKA_DIR:?Set LOKA_DIR to the absolute pinned Loka checkout}"
export LOKA_WEB_BUILD="$LOKA_DIR/build/wasm/web"
export LOKA_VSCODE="${LOKA_VSCODE:?Set LOKA_VSCODE to the pinned archive executable}"
npm run build
LOKA_REQUIRE_VSCODE_RUNTIME=1 LOKA_REQUIRE_VSCODE_FLOW=1 bash scripts/test/VscodeLokaSmokeTest.sh
LOKA_REQUIRE_VSCODE_FLOW=1 LOKA_REQUIRE_SMOKE_PROCESS_TESTS=1 node --test test/smoke/*.test.mjs
python3 -m unittest discover -s test/smoke -p '*_test.py'
```

The entry requires a built extension and does not download VS Code; W exercises
placement’s build under lock and F builds its Web examples. Use the archive-root executable, not
`bin/code`. It resolves symlinks and checks `resources/app/product.json` against
[vscode-pin.json](../test/smoke/vscode-pin.json). The pin fixes
VS Code 1.145.3, its commit and the Linux x64 archive SHA-256. Pin upgrades need
new evidence for `workbench.trust.manage`, `.workspace-trust-editor`'s `Trust`
button, the extension's status item ID, `.notifications-toasts` message elements,
`.quick-input-widget` and `notifications.clearAll`.

With `LOKA_DIR` unset the shell entry prints a named skip and exits 0, or fails
if SMOKE, RUNTIME or FLOW is required. With the checkout supplied,
Linux, a Node version in `verifiedSignalVersions`, python3, Xvfb, xauth,
LOKA_VSCODE and built `out/extension.js` are prerequisites. Missing prerequisites produce named skips and exit 77;
`LOKA_REQUIRE_VSCODE_SMOKE=1` makes them failures. Without LOKA_WEB_BUILD,
T1'/T2 print a named skip and the remaining successful cells return 0.
`LOKA_REQUIRE_VSCODE_RUNTIME=1` requires the Web tree and implies required smoke.
F checks `emcmake` and `cmake` separately. Missing tools print a named F1–F10 and S2 skip;
the other launches can still pass. `LOKA_REQUIRE_VSCODE_FLOW=1` requires both and
implies required smoke at the shell, supervisor and launcher prerequisite doors.
SMOKE does not imply FLOW. A present but broken tool fails F1, rather than skipping.
This repository’s [CI workflow](../.github/workflows/ci.yml) checks out the Loka revision in
[loka-pin.json](../loka-pin.json), sources emsdk and requires F.
Invalid supplied inputs, pin mismatches, assertion failures and cleanup
residuals always fail (exit 1). This is not registered with CTest or made a
build prerequisite. Vehicle tests need no VS Code. Process tests print named skips
when their Python/Xvfb/xauth prerequisites are absent or
`LOKA_SKIP_SMOKE_PROCESS_TESTS=1`; `LOKA_REQUIRE_SMOKE_PROCESS_TESTS=1` makes either
condition a failure. Python unit tests use fake process operations.

The suite publishes immutable `step-<n>.json` values by rename, and the launcher
acknowledges each successful observation with `go-<n>`. `error.json` wins over a
step. Failure never acknowledges another step; abort means killing the code group.
Only the final successful go allows graceful exit. The launcher owns one deadline
per step: first 40 seconds, task stages 45 seconds, other stages 15 seconds;
UI observation gets 10 seconds and final exit 15 seconds. The suite has task
budgets, a 20-second trust budget from ready publication, a five-second clearAll
settlement budget and a separate 180-second race on its returned promise.
F uses task end budgets of 60 seconds for Configure and 120 seconds for Build,
with the common 10-second task-start budget; its launcher task steps get 75 and
135 seconds. F's independent suite lifetime cap is 420 seconds from suite entry,
so it can expire before the sum of local budgets. Picker settlement has five seconds.
A terminal mark prevents late continuations from issuing operations.

The shell entry starts the production Python supervisor, which enables
PR_SET_CHILD_SUBREAPER and proves adoption using a forked grandchild's pipe report.
It only signals unreaped direct children, and only its main loop calls waitpid.
After the launcher exits, it allows two seconds for voluntary exits, then kills
and reaps successive direct-child batches for at most five seconds. ECHILD is the
only empty-tree verdict. Leftovers after grace fail even an otherwise successful
launcher; failure codes are retained, signal exits normalized, and incomplete
collection fails. SIGINT/SIGTERM is recorded by handlers and relayed once while
the launcher remains unreaped, with SIGKILL after 20 seconds from the first request.
An escaped session cannot evade this ownership. The limit is the supervisor's own
SIGKILL: descendants then move to the host reaper. It detects leftovers surviving
the final grace, not transient leftovers between launches. Tests use this same
supervisor; independent fixture PID/pidfd watches include fault controls for
missing subreaper, bypassed self-check, missing cleanup kill, successful launches
with escaped leftovers and a short-lived crash-handler surrogate.

The supervisor creates the unique directory under `build/vscode-smoke/`, rejecting
symlinked `build/` or `build/vscode-smoke/`, and hands it off via LOKA_SMOKE_RUN_ROOT.
The launcher refuses a missing hand-off, creates only contents and never removes
the parent. The supervisor removes it only after ECHILD, with a 30-second removal
deadline. Failure to reach ECHILD retains the tree; removal failure or timeout
reports its retained path. Cleanup failure converts exit 0/77 to 1 and preserves
existing failure/signal codes. Launcher start failure follows the same cleanup
rule. A launcher SIGKILL no longer prevents directory cleanup after collection;
a supervisor SIGKILL can still leave it. The emsdk cache (and any externally
enabled compiler cache) remains external and is never removed by this smoke.

The Node launcher owns Xvfb, code groups, CDP and timers. Every signal passes through `signalOwnChild`, whose
setImmediate callback synchronously checks the captured ChildProcess exit fields
before sending. An ended child is never signalled. The exact source-audited Node
versions are maintained only in `verifiedSignalVersions` in
[run.mjs](../test/smoke/run.mjs). Other versions produce a named prerequisite skip of all cells (exit 77), or
a failure when SMOKE, RUNTIME or FLOW is required;
`signalOwnChild` also refuses to signal on an unaudited version. The audit relies on libuv draining
all reaped-child notifications before the check phase on the owning loop, and
Node synchronously updating exit fields. It does not cover downstream patches or
native addons that independently reap children. Fake-child tests check routing,
not libuv internals. Launcher waits are bounded. A launcher SIGKILL can leave an
X lock, but the supervisor still collects descendants before removing its tree. No sandbox or workspace-trust bypass flags are added.

This repository’s CI downloads the pinned VS Code archive into runner temporary storage and checks its
SHA-256 before extraction. Download/checksum failures fail the step. Binaries,
profiles and UI captures are not published, cached or committed; extracted
licence files are preserved. The smoke uses the supplied VS Code distribution
for development/testing and does not redistribute it.

The following evidence predates F and the directory-ownership transfer; it remains
evidence for the earlier cells, not a runtime verification of these changes.
Runtime-verified on 2026-11-13 on Ubuntu 24.04 (WSL2, x86-64) with the pinned
VS Code 1.145.3, Node 24.19.0, Python 3.12 and an extension built immediately
before the runs. The suite read `security.workspace.trust.enabled` as true in
every launch.

- Without LOKA_WEB_BUILD: `T1 K3 K2 K1 T3` and `R1 R3 R2 R4 R5` passed, T1'/T2
  printed their skip, exit 0 (about 10 s). With a Web tree built by the `web`
  preset: T1'/T2 passed as well. K1 changed `configureCommand` inside the
  launch; the next Configure ran the new command.
- Extension mutations on the built `out/`, each failing the named step with the
  expected and last-read text: admission always true (R3), the untrusted Build
  command doing nothing (R4: status still the Open refusal), Select Example's
  trust check removed (R5), the `Configured` report removed (K1), the failure
  report removed (K2), Build's catalog check skipped (K3).
- A Configure command that ignores hangup and starts a child in another session
  (`trap '' HUP; (setsid sleep N &); sleep M`), held in the real VS Code until
  K2's task deadline, and again with SIGTERM sent to the supervisor while it
  ran: the run failed, the supervisor printed both processes as residual and
  collected them; afterwards neither sleep, no `code` or Xvfb process, no X
  lock and no run directory remained (counted by exact command name,
  independently of the supervisor's report).
  SIGTERM before any task had started: the run failed as interrupted, nothing
  remained. SIGKILL of the launcher itself while the task ran: the supervisor
  collected every process (VS Code's and both sleeps) and exited 137; the X
  lock and the run directory stayed behind, as that path cannot run the
  launcher's own cleanup.
- Vehicle tests: step mechanism, task identity, the single signalling door,
  supervisor units, and real-process controls for the supervisor (subreaper
  missing, self-check removed, collection removed, a passing flow that leaves a
  process, a crash-handler-like child that ends within the grace, a stuck
  launcher, a killed launcher).

- Flow launch F (emsdk 7.0.0 in the environment), same day and rig, all at the
  final tree of that change: F1–F7 passed; the whole smoke with every cell
  required took 31 to 35 s with a warm Emscripten cache, and 105 s with an
  empty private one (`EM_CACHE` pointed at a new directory, which grew to
  49 MB; the shared cache was not touched). The run directory peaked near 67 MB (three VS Code profiles and the
  Web build tree) and was gone afterwards; from the last pass line to exit
  (final collection and directory removal) took 0.06 s; no file under the Emscripten SDK
  changed during the run and no Emscripten temporary directory was left.
- Mutations for F, each failing the named cell: the skin not saved, and the
  skin not passed to the module factory (both F4: HelloWorld's marker stayed at
  9); the example not saved (F5: the build-first message never appeared); Build
  always building the first example (F6: task identity, while F2 passed); a
  wrong Build target (F2); a failing Configure command (F1). A source mutation
  making the Web root pass a zero margin failed F6 only (MineSweeper's marker
  at 0,0) while F3 and F4 passed, which is the difference between the two
  fixtures.
- Interruptions during the real F2 build (up to 38 build processes inside the
  run tree at the time), counted by working directory independently of the
  supervisor: SIGTERM to the supervisor, and the build task's deadline
  shortened to 1.5 s — the run failed and no process, X lock or run directory
  remained. SIGKILL of the launcher: the supervisor reported 30 residual
  processes (compilers, ninja, cmake, VS Code), collected them, removed the
  run directory and exited 137; only the X lock stayed, because Xvfb was
  killed rather than stopped.
- Without emcmake on PATH: F skipped by name, the other launches passed,
  exit 0; with `LOKA_REQUIRE_VSCODE_FLOW=1`: failure.

On GitHub's hosted Ubuntu runner an extracted archive exits with SIGTRAP at
launch until its `chrome-sandbox` helper is owned by root with mode 4755, which
the CI step sets; the cause is inferred from that fix. A local archive on a host
that allows unprivileged user namespaces needs no such step.

The earlier mutations were re-run on this shape and each failed: `activate`
throws and one command registration removed (the activation check of the first
launch), admission always false (K3), the `started` message ignored (T2), the
trust click omitted (T1). Remote WSL/Windows hosts and the exclusions above
remain unverified.

## Install Emscripten SDK (step 2b)

The walkthrough and Command Palette share one installer per activation. It reserves the command before opening the modal. Only **Install** admits work. A single cancellable notification covers discovery, download, extraction, install, activation, final discovery and cleanup. Before checking the destination, the installer atomically publishes a storage-wide lock with its process ID. Other windows report a live owner or reclaim a stale lock. The owner releases the lock after verification and temporary cleanup. An existing usable destination skips the downloads. Both success paths publish sdkFound only when Check SDK’s folder-scoped discovery succeeds. An incomplete destination is replaced on a confirmed retry. Automatic discovery tries the managed destination last. An explicit SDK setting remains exclusive.

`src/sdkPins.ts` pins SDK 7.0.0, the emsdk source commit, the bootstrap Python filenames and SHA-256 digests, and the download estimates. GitHub serves the source archive over HTTPS at the commit-specific URL. Its bytes can change between archive generations. The installer follows up to four HTTPS redirects and hashes each Windows or macOS Python archive before extraction. emsdk’s own tool downloads rely on HTTPS only. emsdk does not hash-check those downloads.

The installer extracts emsdk under the extension host’s global storage and uses a temporary sibling for archives and bootstrap Python. On Windows, io.tar selects `%SystemRoot%\System32\tar.exe` because a GNU tar earlier on PATH cannot extract the bootstrap ZIP. Linux uses python3 from PATH. The installer spawns Python directly for install and activate with PYTHONHOME and PYTHONPATH removed. Child output goes to Loka Preview. Activation is local to the SDK. Cancellation aborts the current transfer or kills the child process tree before cleanup. POSIX sends SIGKILL to the detached process group. Windows runs System32’s taskkill.exe directly with /T /F. The runner waits for the child’s pipes to close. Windows and macOS installations have not yet been runtime-verified.
