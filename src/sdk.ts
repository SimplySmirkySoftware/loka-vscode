import {posix, win32} from 'node:path';

export type Sdk = Readonly<{kind: 'found'; root: string; env: Readonly<Record<string, string>>}
  | {kind: 'absent'; searched: readonly string[]}>;

/** Cost: one environment lookup on POSIX, one key scan on Windows. */
export function pathKey(env: NodeJS.ProcessEnv, windows: boolean): string {
  return (windows && Object.keys(env).find(key => key.toUpperCase() === 'PATH')) || 'PATH';
}

/** Cost: one task admission; at most one small file read per candidate. */
export function findSdk(setting: string, home: string, env: NodeJS.ProcessEnv, windows: boolean,
  read: (file: string) => string): Sdk {
  const path = windows ? win32 : posix;
  const candidates = setting ? [setting] : [env.EMSDK, path.join(home, 'emsdk'), windows && 'C:\\emsdk'];
  const searched: string[] = [];
  for (const root of new Set(candidates)) {
    if (!root) continue;
    searched.push(root);
    let config: string;
    try { config = read(path.join(root, '.emscripten')); }
    catch { continue; }
    const values = new Map<string, string>();
    for (const line of config.split(/\r?\n/)) {
      const match = /^\s*(EMSCRIPTEN_ROOT|NODE_JS)\s*=\s*(['"])(.*?)\2\s*(?:#.*)?$/.exec(line);
      if (match && match[3] && !match[3].includes(match[2])) {
        values.set(match[1], path.normalize(match[3].replace(/\$CFGDIR\b/g, () => root)));
      }
    }
    const compiler = values.get('EMSCRIPTEN_ROOT'), node = values.get('NODE_JS');
    if (!compiler || !node) continue;
    const key = pathKey(env, windows);
    const directories = [root, compiler, path.dirname(node)];
    if (env[key] !== undefined) directories.push(env[key]);
    return Object.freeze({kind: 'found', root, env: Object.freeze({
      [key]: directories.join(path.delimiter), EMSDK: root, EMSDK_NODE: node,
    })});
  }
  return Object.freeze({kind: 'absent', searched: Object.freeze(searched)});
}
