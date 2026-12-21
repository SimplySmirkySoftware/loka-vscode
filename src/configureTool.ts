import {accessSync, constants, statSync} from 'node:fs';
import {posix, win32} from 'node:path';

/** Cost: one probe per candidate, one stat and (for POSIX PATH entries) one execute check. */
function usableFile(file: string, executable: boolean): boolean {
  try {
    if (!statSync(file).isFile()) return false;
    if (executable) accessSync(file, constants.X_OK);
    return true;
  } catch { return false; }
}

/** Post-failure diagnosis only: the task shell can have a different PATH from the extension host.
 * Cost: one failed Configure; explicit paths use one directory, bare words walk PATH until found.
 * On Windows each directory can require one additional probe per PATHEXT suffix. */
export function toolFound(word: string, cwd: string, windows = process.platform === 'win32',
  env: NodeJS.ProcessEnv = process.env, isFile = usableFile): boolean {
  const path = windows ? win32 : posix;
  const explicit = path.isAbsolute(word) || word.includes('/') || (windows && word.includes('\\'));
  const directories = explicit ? [''] : env.PATH?.split(path.delimiter) ?? [];
  const extensions = windows ? (env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean) : [];
  // Bare Windows names need an executable suffix; an extensionless sibling can be a POSIX script.
  const exact = explicit || !windows || extensions.some(ext => word.toLowerCase().endsWith(ext.toLowerCase()));
  return directories.some(directory => {
    const file = path.resolve(cwd, windows ? directory.replace(/^"(.*)"$/, '$1') : directory, word);
    return (exact && isFile(file, !windows && !explicit)) || extensions.some(ext => isFile(file + ext, false));
  });
}
