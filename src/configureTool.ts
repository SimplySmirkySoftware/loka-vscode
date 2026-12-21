import {constants, promises} from 'node:fs';
import {posix, win32} from 'node:path';

/** Cost: one probe per candidate, one stat and (for POSIX PATH entries) one execute check. */
async function usableFile(file: string, executable: boolean): Promise<boolean> {
  try {
    if (!(await promises.stat(file)).isFile()) return false;
    if (executable) await promises.access(file, constants.X_OK);
    return true;
  } catch { return false; }
}

/** Post-failure diagnosis only: the task shell can have a different PATH from the extension host.
 * Cost: one failed Configure; explicit paths use one directory, bare words walk PATH until found.
 * On Windows each directory can require one additional probe per PATHEXT suffix. */
export async function toolFound(word: string, cwd: string, windows = process.platform === 'win32',
  env: NodeJS.ProcessEnv = process.env, isFile = usableFile): Promise<boolean> {
  const path = windows ? win32 : posix;
  const explicit = path.isAbsolute(word) || word.includes('/') || (windows && word.includes('\\'));
  const directories = explicit ? [''] : env.PATH?.split(path.delimiter) ?? [];
  const extensions = windows ? (env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean) : [];
  // Bare Windows names need an executable suffix; an extensionless sibling can be a POSIX script.
  const exact = explicit || !windows || extensions.some(ext => word.toLowerCase().endsWith(ext.toLowerCase()));
  for (const directory of directories) {
    const file = path.resolve(cwd, windows ? directory.replace(/^"(.*)"$/, '$1') : directory, word);
    if (exact && await isFile(file, !windows && !explicit)) return true;
    for (const ext of extensions) if (await isFile(file + ext, false)) return true;
  }
  return false;
}
