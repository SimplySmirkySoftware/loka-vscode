import {join} from 'node:path';
import {emsdkCommit, sdkVersion, type PlatformInstall} from './sdkPins.ts';
import {installIO} from './sdkInstallIO.ts';

const archive = 'https://github.com/emscripten-core/emsdk/archive/' + emsdkCommit + '.tar.gz';
const deps = 'https://storage.googleapis.com/webassembly/emscripten-releases-builds/deps/';
type UI = Readonly<{
  confirm(message: string): PromiseLike<boolean>;
  progress(work: (step: (name: string) => void) => Promise<void>, cancel: () => void): PromiseLike<void>;
  report(message: string): void;
  output(chunk: string): void;
  failed(message: string): void;
  found(): void;
}>;

/** Cost: activation once; capture immutable ports and one optional in-flight controller. */
export function createInstaller(storage: string, platform: PlatformInstall | undefined, ui: UI, io = installIO) {
  let active: AbortController | undefined;
  const destination = join(storage, 'emsdk');
  return Object.freeze({
    destination,
    /** Cost: one abort notification to the active command. */
    dispose() { active?.abort(); },
    /** Cost: one modal, one progress notification, up to two streamed downloads and four child processes. */
    async install() {
      if (active) { ui.report('Emscripten SDK installation already running'); return; }
      const controller = new AbortController();
      active = controller;
      const {signal} = controller;
      let step = 'Check platform';
      let release: (() => Promise<void>) | undefined;
      try {
        if (!platform) throw new Error('Unsupported platform. See manual SDK setup in the README.');
        step = 'Confirm installation';
        if (!await ui.confirm('Install Emscripten SDK ' + sdkVersion + '? Download approximately ' +
            platform.mib + ' MiB to ' + destination + '.')) return;
        signal.throwIfAborted();
        await ui.progress(async progress => {
          const start = (name: string) => { signal.throwIfAborted(); step = name; progress(name); };
          start('Lock installer storage');
          release = await io.lock(storage);
          if (!release) { ui.report('Emscripten SDK installation is running in another window'); return; }
          start('Check destination');
          if (io.usable(destination)) {
            ui.found(); ui.report('Emscripten SDK already installed at ' + destination); return;
          }
          start('Locate Python');
          let python = platform.python ? undefined : io.python();
          if (!platform.python && !python) throw new Error('Linux requires python3 on PATH.');
          start('Prepare destination');
          await io.remove(storage, destination);
          await io.mkdir(destination);
          const temp = await io.temporary(storage);
          let cleaned = false;
          try {
            const child = (command: string, args: string[]) => io.run(command, args, destination, signal, ui.output);
            const extract = (file: string, directory: string, strip: boolean) =>
              child(io.tar, ['-xf', file, '-C', directory, ...(strip ? ['--strip-components=1'] : [])]);
            start('Download emsdk');
            const source = join(temp, 'emsdk.tar.gz');
            await io.download(archive, source, signal);
            start('Extract emsdk');
            await extract(source, destination, true);
            if (platform.python) {
              const {file, sha256} = platform.python;
              const zip = file.endsWith('.zip');
              const bootstrap = join(temp, file);
              start('Download bootstrap Python');
              await io.download(deps + file, bootstrap, signal);
              start('Verify bootstrap Python');
              if (await io.hash(bootstrap, signal) !== sha256) throw new Error('SHA-256 mismatch for ' + file);
              start('Extract bootstrap Python');
              await extract(bootstrap, temp, !zip);
              python = join(temp, zip ? 'python.exe' : 'bin/python3');
            }
            for (const action of ['install', 'activate']) {
              start('emsdk ' + action);
              await child(python!, [join(destination, 'emsdk.py'), action, sdkVersion]);
            }
            start('Verify installed SDK');
            if (!io.usable(destination)) throw new Error('SDK launcher or .emscripten missing or unusable');
          } finally {
            try { await io.remove(storage, temp); cleaned = true; }
            catch (error) {
              ui.failed('Remove temporary files: ' + error);
            }
          }
          signal.throwIfAborted();
          if (!cleaned) return;
          ui.found(); ui.report('Emscripten SDK installed at ' + destination);
        }, () => controller.abort());
      } catch (error) {
        if (signal.aborted) ui.report('Emscripten SDK installation cancelled');
        else ui.failed(step + ': ' + error);
      } finally {
        try { await release?.(); }
        catch (error) { ui.failed('Release installer lock: ' + error); }
        finally { active = undefined; }
      }
    },
  });
}
