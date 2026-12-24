import {accessSync, constants, readdirSync, statSync} from 'node:fs';
import {posix, win32} from 'node:path';

export type Sdk = Readonly<{kind: 'found'; root: string; env: Readonly<Record<string, string>>}
  | {kind: 'absent'; searched: readonly string[]}>;

/** Cost: Check SDK or refused Configure once; format the setting the user can correct. */
export const sdkMissing = (setting: string): string =>
  'Emscripten SDK not found' + (setting ? ' at ' + setting : '') + '; check loka.preview.emsdk';

/** Cost: Check SDK or a failed Configure hint once; list the captured search roots. */
export const sdkSearchGuidance = (searched: readonly string[], automatic = false): string =>
  'Set loka.preview.emsdk to the Emscripten SDK folder. Searched: ' + searched.join(', ') + '.' +
  (automatic ? ' Run Loka: Install Emscripten SDK.' : '');

/** Cost: one environment lookup on POSIX, one key scan on Windows. */
export function pathKey(env: NodeJS.ProcessEnv, windows: boolean): string {
  return (windows && Object.keys(env).find(key => key.toUpperCase() === 'PATH')) || 'PATH';
}

/** Cost: one stat and, for a regular POSIX file, one execute-access check. */
export function usableLauncher(file: string, executable: boolean): boolean {
  try {
    if (!statSync(file).isFile()) return false;
    if (executable) accessSync(file, constants.X_OK);
    return true;
  } catch { return false; }
}

/** Cost: one listing, one sort, at most one file probe per entry until a match. */
function bundledPython(root: string, platform: NodeJS.Platform, isFile: typeof usableLauncher,
  list: (directory: string) => string[]): string | undefined {
  const windows = platform === 'win32';
  const path = windows ? win32 : posix;
  const directory = path.join(root, 'python');
  let versions: string[];
  try { versions = list(directory); } catch { return undefined; }
  for (const version of versions.sort().reverse()) {
    const file = path.join(directory, version, windows ? 'python.exe' : 'bin/python3');
    if (isFile(file, !windows)) return file;
  }
}

/** Cost: one launcher probe per distinct candidate, one config probe per usable launcher, one optional Python search after success. */
export function findSdk(setting: string, home: string, env: NodeJS.ProcessEnv, platform: NodeJS.Platform,
  isFile = usableLauncher, list: (directory: string) => string[] = readdirSync, destination?: string): Sdk {
  const windows = platform === 'win32';
  const path = windows ? win32 : posix;
  const inherited = env.EMSDK;
  const absolute = inherited && path.isAbsolute(inherited) && (!windows || win32.parse(inherited).root.length > 1);
  const candidates = setting ? [setting] : [absolute && inherited, path.join(home, 'emsdk'), windows && 'C:\\emsdk', destination];
  const searched: string[] = [];
  for (const root of new Set(candidates)) {
    if (!root) continue;
    searched.push(root);
    const compiler = path.join(root, 'upstream', 'emscripten');
    if (!isFile(path.join(compiler, windows ? 'emcmake.bat' : 'emcmake'), !windows)) continue;
    const config = path.join(root, '.emscripten');
    if (!isFile(config, false)) continue;
    const key = pathKey(env, windows);
    const directories = [root, compiler];
    if (env[key] !== undefined) directories.push(env[key]);
    const overrides: Record<string, string> = {
      [key]: directories.join(path.delimiter), EMSDK: root, EM_CONFIG: config,
    };
    if (env.EMSDK_PYTHON === undefined && (windows || platform === 'darwin')) {
      const python = bundledPython(root, platform, isFile, list);
      if (python) overrides.EMSDK_PYTHON = python;
    }
    return Object.freeze({kind: 'found', root, env: Object.freeze(overrides)});
  }
  return Object.freeze({kind: 'absent', searched: Object.freeze(searched)});
}
