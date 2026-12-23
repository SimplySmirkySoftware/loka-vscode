import {constants, promises} from 'node:fs';
import {pathKey} from './sdk.ts';
import {win32} from 'node:path';

/** Cost: one probe per candidate, one stat and (for POSIX PATH entries) one execute check. */
async function usableFile(file: string, executable: boolean): Promise<boolean> {
  try {
    if (!(await promises.stat(file)).isFile()) return false;
    if (executable) await promises.access(file, constants.X_OK);
    return true;
  } catch { return false; }
}

function windowsDirectories(path: string): string[] {
  const directories: string[] = [];
  let directory = '';
  let quoted = false;
  for (const char of path) {
    if (char === '"') quoted = !quoted;
    else if (char === ';' && !quoted) {
      directories.push(directory);
      directory = '';
    } else directory += char;
  }
  directories.push(directory);
  return directories;
}

// Leave .. for the filesystem to interpret after following any preceding symlink.
function appendComponent(directory: string, component: string): string {
  return directory + (directory.endsWith('/') ? '' : '/') + component;
}

/** Post-failure diagnosis only: the task shell can further modify the prepared PATH.
 * Cost: one failed Configure; walk PATH for the captured bare name until found.
 * On Windows each directory can require one additional probe per PATHEXT suffix. */
export async function toolFound(word: string, cwd: string, windows = process.platform === 'win32',
  env: NodeJS.ProcessEnv = process.env, isFile = usableFile): Promise<boolean> {
  const path = env[pathKey(env, windows)];
  if (path === undefined) return false;
  if (!windows) {
    for (const entry of path.split(':')) {
      const directory = entry.startsWith('/') ? entry : entry ? appendComponent(cwd, entry) : cwd;
      if (await isFile(appendComponent(directory, word), true)) return true;
    }
    return false;
  }
  const extensions = (env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean);
  // Bare Windows names need an executable suffix; an extensionless sibling can be a POSIX script.
  const exact = win32.extname(word) !== '';
  for (const directory of windowsDirectories(path)) {
    const file = win32.resolve(cwd, directory, word);
    if (exact && await isFile(file, false)) return true;
    for (const ext of extensions) if (await isFile(file + ext, false)) return true;
  }
  return false;
}
