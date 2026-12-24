# Loka Preview for VS Code

Loka Preview builds and runs a Loka Web app or component in a VS Code webview. Open the app folder or a Loka checkout as the first workspace folder. The extension reads the generated `loka-web-apps.json` catalog from that workspace’s Web build.

## Install

Download `loka-preview-<version>.vsix` from the [GitHub Releases page](https://github.com/SimplySmirkySoftware/loka-vscode/releases). In VS Code, run **Extensions: Install from VSIX…** from the Command Palette and choose the downloaded file. Open your Loka workspace and review the workspace trust prompt. On first open in a trusted workspace without a preview catalog, choose **Set up** in the **Set up the Loka preview?** notification. No account is needed.

Each release file carries a build provenance attestation. To check that a downloaded file was built by this repository's release workflow, run `gh attestation verify loka-preview-<version>.vsix --repo SimplySmirkySoftware/loka-vscode` (GitHub CLI).

## Getting started

The first time you open a trusted Loka workspace without a preview catalog, VS Code asks **Set up the Loka preview?** Choose **Set up** to configure the project, select the first app, build it and open its preview. **Open the guide** takes you to the walkthrough. Dismissing the notification also counts as shown for that workspace.

You can run **Loka: Set Up Preview** from the Command Palette at any time. It uses the configured build directory, skips Configure when the catalog is valid and keeps an existing selection. If a step fails, its diagnostic tells you where setup stopped and the walkthrough opens.

For the manual steps, run **Loka: Getting Started**. The walkthrough gives each step its own button.

1. **Check the Emscripten SDK** to see which SDK the tasks will use.
2. **Configure** to generate the Web build catalog.
3. **Select a preview** to choose an app or component from the catalog.
4. **Build** to compile the selected target.
5. **Open the preview** to start the module in the Loka Preview panel.

## Preview commands

| Command palette entry | Action |
| --- | --- |
| Loka: Configure | Run the workspace configure command to generate the catalog. |
| Loka: Select Example | Choose an app or component from the catalog. |
| Loka: Build | Build the selected CMake target. |
| Loka: Open Preview | Open the preview panel for the selection. |
| Loka: Preview This File | Resolve the active source file against the catalog and open its preview. |
| Loka: Reload | Reload the preview document. |
| Loka: Select Skin | Choose a requested skin for the preview. |

For a header such as `src/Card.hpp` or `src/Card.h` that defines a non-template class or struct named `Card`, **Preview This File** offers to create a missing `previews/Card.cpp` in a trusted workspace. Choose **Create** to write the macro preview, run Configure, and build and open the newly registered component. Choose **Cancel** or dismiss the picker to keep the existing status guidance. If Configure still cannot find the preview, add `loka_add_web_previews` to the owning CMakeLists.txt and run Configure again.

The defaults are `loka.preview.buildDirectory = build/wasm/web` and `loka.preview.configureCommand = emcmake cmake --preset web`. For an app with a different build layout, set both values in the app workspace so Configure writes the catalog where Preview reads it. With a preview open, saving a C/C++ or CMake file can rebuild the selection. Set `loka.preview.buildOnSave` to `false` to disable this.

### Install the SDK from the extension

Choose **Install SDK** in the walkthrough or run **Loka: Install Emscripten SDK**. The confirmation shows the download size and the extension host’s per-user destination. Choose **Install** to download and activate Emscripten SDK 7.0.0 there. Follow progress in **Output → Loka Preview**. You can cancel and run the command again later.

| Extension host | Approximate download |
| --- | ---: |
| Windows x64 | 778 MiB |
| macOS arm64 | 372 MiB |
| macOS x64 | 364 MiB |
| Linux x64 | 338 MiB |
| Linux arm64 | 320 MiB |

Linux requires `python3` on PATH for installation and subsequent builds. Windows and macOS download a temporary Python interpreter.

### If Configure cannot find emcmake

If you need the SDK, follow the [Emscripten installation instructions](https://emscripten.org/docs/getting_started/downloads.html) to install and activate it. Set `loka.preview.emsdk` to the root folder of your activated Emscripten SDK, the folder containing `upstream/emscripten/emcmake` (the `emcmake.bat` launcher on Windows). In a remote workspace, use a path on the extension host. With the setting empty, the extension tries the host’s `EMSDK` directory if its path is absolute, then `emsdk` in the host user’s home directory, then `C:\emsdk` on Windows, then the extension’s installed SDK. With an explicit setting, it resolves relative paths against the workspace folder and checks only that directory. An unusable setting stops Configure. Build can still use an existing build tree.

Configure and Build use the first SDK whose launcher and root `.emscripten` are both regular files. The launcher also needs execute permission on POSIX. With an SDK selected, the task PATH contains the SDK root and its `upstream/emscripten` directory followed by the extension host’s PATH, so for tools available only through `terminal.integrated.env.*`, put them on VS Code’s PATH or leave `loka.preview.emsdk` empty with no SDK in the searched locations. It sets `EMSDK` to the root and `EM_CONFIG` to `<root>/.emscripten`. Emscripten reads its own Node configuration. The extension inherits `EMSDK_NODE`. Configure logs the selected SDK in **Output → Loka Preview**.

When the host has no `EMSDK_PYTHON`, the extension checks `<root>/python/<version>/python.exe` on Windows and `<root>/python/<version>/bin/python3` on macOS. It sets the task’s `EMSDK_PYTHON` to the last usable interpreter in lexicographic version-directory order. Linux skips this search. The layout is taken from emsdk's documented behaviour and is NOT verified on a real Windows or macOS host.

If automatic discovery finds nothing, tasks inherit VS Code’s environment. When Configure exits with an error and its command starts with bare, unquoted `emcmake` (optionally suffixed with `.bat`, `.cmd`, `.exe` or `.py`, case-insensitive), the extension checks the task’s prepared PATH or the host PATH when inherited. A miss adds `<captured word> not found on VS Code's PATH` to the status. The output lists the SDK locations checked, and the task terminal shows the shell’s actual error.

Alternatively, quit VS Code completely, activate the SDK environment in a shell (`source "<emsdk>/emsdk_env.sh"` on Linux/macOS or `emsdk_env.bat` in Windows Command Prompt), then start VS Code from that shell.

## Development

### Place into a workspace

Clone this extension and run these commands from its root with Node and npm on your path. CI uses Node 24.19.0. Supply the absolute path to your existing app folder or framework checkout.

```sh
npm ci
node scripts/place.cjs /absolute/Workspace
```

Open that workspace in VS Code. In **Extensions → Workspace Recommendations**, find **Loka Preview** and choose **Install Workspace Extension**. Review the workspace trust prompt before granting trust. Configure runs a workspace shell command, Build runs CMake, and Preview loads workspace JavaScript and Wasm.

Placement writes `.vscode/extensions/loka-preview` in the destination workspace. To update, pull the extension changes, run `npm ci`, run the same placement command and reopen the workspace window. Each generation carries its own licence and remains usable by open windows. To reclaim older generations, close every window for that workspace, then run:

```sh
npm run place:clean -- /absolute/Workspace
```

### Build and test

After `npm ci`, run the source suite with **`npm test`** from the root. These checks run independently of the framework:

```sh
npm run check
npm run build
npm test
node test/artifact.cjs
bash scripts/test/VscodeLokaLauncherTest.sh
```

For F5, open the extension repository in VS Code and select **Loka: Preview Extension**. The prelaunch task builds the extension. Open a separate app folder or framework checkout in the Extension Development Host.

CI checks out the repository and full commit specified by [loka-pin.json](loka-pin.json). To reproduce its integration tests on Linux, use a clean checkout of that revision and a sourced emsdk matching the checkout’s `tests/web/driver/ci-pins.json`. The following example assumes Loka is checked out at `$HOME/loka`. The build commands write to that checkout.

```bash
export LOKA_DIR="$HOME/loka"
export LOKA_WEB_BUILD="$LOKA_DIR/build/wasm/web"
source "$HOME/emsdk/emsdk_env.sh"
(cd "$LOKA_DIR" && emcmake cmake --preset web && cmake --build build/wasm/web)
export LOKA_OUTSIDE_APP_STAGE="$(mktemp -d)/outside"
LOKA_REQUIRE_EMSDK=1 bash "$LOKA_DIR/tests/scripts/WebOutsideAppTest.sh"

python3 -m unittest discover -s test/smoke -p '*_test.py'
LOKA_REQUIRE_VSCODE_FLOW=1 LOKA_REQUIRE_SMOKE_PROCESS_TESTS=1 node --test test/smoke/*.test.mjs
CHROMIUM=/absolute/path/to/chrome LOKA_REQUIRE_CHROMIUM=1 LOKA_REQUIRE_SHELL_BROWSER=1 node test/browser/run.mjs
npm run package
LOKA_VSCODE=/absolute/path/to/VSCode-linux-x64/code LOKA_REQUIRE_VSCODE_RUNTIME=1 LOKA_REQUIRE_VSCODE_FLOW=1 bash scripts/test/VscodeLokaSmokeTest.sh
```

Use the Chromium pin from Loka and the Linux x64 executable matching [vscode-pin.json](test/smoke/vscode-pin.json). The smoke starts its own Xvfb display and needs xauth. The browser driver accepts an absolute Web build directly. The flow tests and VS Code smoke read their framework inputs from `LOKA_DIR`. See the [developer notes](docs/preview.md) for the observations and the [CI workflow](.github/workflows/ci.yml) for tool installation and checksum verification.

See the [preview design record](docs/design.md) for the shell, workspace placement and smoke tests.
