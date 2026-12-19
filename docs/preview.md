# Developing the preview

## VS Code shell

The first workspace folder owns the build directory, catalog and configure command. For a build in a different directory, change the resource-scoped settings in that folder. Use F5 from the extension checkout for source debugging. The placed generation contains compiled output and has its own manifest entry point.

| Source | Responsibility |
| --- | --- |
| `src/catalog.ts` | Decode the generated catalog and resolve the selection. |
| `src/wire.ts` | Adapt workspace, command, task and webview APIs. |
| `src/build.ts` | Reconcile task starts and ends by execution identity, including early end events. |
| `src/preview.ts` | Own the panel and serialize preview events and document replacement. |
| `src/previewHtml.ts` | Render the document, its nonce-based content security policy and module lifecycle. |

For **Preview This File**, open the component’s saved `src/<Stem>.h` or `.hpp` in the first workspace folder. When a valid catalog has no matching row and the expected preview is missing, the command looks for a non-template class or struct definition named after the header. Choosing **Create** writes `previews/<Stem>.cpp` with the entry header, the actual component header and `LOKA_WEB_PREVIEW(qualified_name)`. This requires a Loka checkout that provides the macro. The extension runs Configure once, then builds and shows the registered target. Cancel or dismissal keeps the missing-preview guidance. An existing preview without a row needs `loka_add_web_previews` in its owning CMakeLists.txt and a Configure.

Closing the panel or reloading the window can destroy a document before it acknowledges disposal. Native disposal revokes panel access synchronously. For a live document, the production-shell browser cells exercise startup, click handling, disposal while startup is pending, failed module loads, nonce removal and Wasm CSP. They open the Tutorial component through the same shell. The outside-app stage supplies a version 2 catalog and both outside targets. The framework owns its separate rail fixtures.

Placement builds under the repository’s `.place.lock`, stages the compiled files and licence, validates reachable relative imports, publishes a generation and renames the manifest to point to it. If placement is interrupted, check that no placement is running before removing the leftover lock. Rerun placement against the same workspace. If another tool deletes the installed directory and VS Code opens the workspace while it is absent, place it again and repeat **Install Workspace Extension**.

## VS Code preview smoke

Run the Linux commands in the [README](../README.md) after building the extension. Supply the real pinned executable inside the extracted VS Code archive. The supervisor creates run directories under this repository’s `build/vscode-smoke`. Each launch has its own workspace and profile. The launcher uses Xvfb and Chrome DevTools Protocol observations to check what VS Code actually displays.

| Launch | What a pass establishes |
| --- | --- |
| T3 | After trust, Build with a missing catalog starts no task. Configure observes both a failed and a successful task. Open displays the missing-catalog status. |
| R | In a fresh restricted workspace, the development extension’s checks refuse commands and the example picker. The successful T3 launch supplies the positive task control. |
| T2 | The first catalog module from `LOKA_WEB_BUILD` starts and reports Running. The additional image assertion applies when that module is LokaImageSmoke. |
| F | Configure and Build use tracked files copied from `LOKA_DIR` into a fresh source tree. The launcher reads skin expectations from Loka’s `tools/style-vocab.json`. F1–F9 exercise selection, rendering, skin changes, and successful and failing builds on save. F10 accepts creation for Step2Node and checks the running counter. |
| W | The ordinary workspace installation activates at the placed path. After placement of a marked update, restarting loads the new generation. |
| WR | A cancelled trust prompt leaves the workspace extension uninstalled. A previously installed copy stays disabled on an untrusted restart. |

The W and WR launches install a test driver in an isolated extensions directory. They use the normal Workspace Recommendations UI. Set `LOKA_SMOKE_VERBOSE=1` to expose child process logs during diagnosis. Run `python3 scripts/test/workspace-install-run.py 1` or `2` from a disposable extension checkout with the smoke prerequisites available to exercise the manifest-entry or second-placement mutation. The harness builds, requires a passing baseline, checks the expected failure, restores the source and requires a passing smoke again.

The [full design record](design.md) includes the shell and placement ownership rules, smoke cells and reproduction commands.
