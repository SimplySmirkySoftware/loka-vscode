import {spawn, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createReadStream, createWriteStream} from 'node:fs';
import {mkdir, mkdtemp, readdir, rename, rm, rmdir, unlink, writeFile} from 'node:fs/promises';
import {get} from 'node:https';
import type {IncomingMessage} from 'node:http';
import {join, resolve, dirname, basename, isAbsolute} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {findSdk, usableLauncher} from './sdk.ts';

type Request = (url: URL, signal: AbortSignal) => Promise<IncomingMessage>;
const httpsGet: Request = (url, signal) => new Promise((yes, no) => {
  get(url, {signal}, yes).on('error', no);
});

/** Cost: one streamed archive write, at most four redirect requests beyond the initial GET. */
export async function download(source: string, file: string, signal: AbortSignal, request = httpsGet) {
  let url = new URL(source);
  for (let hops = 0; ; hops++) {
    if (url.protocol !== 'https:') throw new Error('HTTPS required for ' + url);
    const response = await request(url, signal);
    const status = response.statusCode;
    if (status === 200) {
      await pipeline(response, createWriteStream(file, {flags: 'wx'}), {signal});
      return;
    }
    response.destroy();
    if (!status || ![301, 302, 303, 307, 308].includes(status) || !response.headers.location)
      throw new Error('HTTP ' + status + ' from ' + url);
    if (hops === 4) throw new Error('Too many redirects from ' + source);
    url = new URL(response.headers.location, url);
  }
}

const windowsTool = (name: string) => join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', name);

/** Cost: one process group and two forwarded streams; one taskkill on Windows cancellation. */
export function run(command: string, args: string[], cwd: string, signal: AbortSignal, output: (chunk: string) => void,
  launch = spawn): Promise<void> {
  signal.throwIfAborted();
  const env = {...process.env};
  for (const key of Object.keys(env)) if (/^PYTHON(HOME|PATH)$/i.test(key)) delete env[key];
  return new Promise((yes, no) => {
    const child = launch(command, args, {cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
      detached: process.platform !== 'win32'});
    let failure: Error | undefined;
    const cancel = () => {
      if (!child.pid) return;
      try {
        if (process.platform === 'win32') {
          const kill = spawnSync(windowsTool('taskkill.exe'), ['/pid', String(child.pid), '/T', '/F'], {windowsHide: true});
          if (kill.status !== 0) throw kill.error ?? new Error('taskkill exited with ' + kill.status);
        } else process.kill(-child.pid, 'SIGKILL');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ESRCH') return;
        failure = error as Error;
        child.kill('SIGKILL');
        child.stdout?.destroy();
        child.stderr?.destroy();
      }
    };
    signal.addEventListener('abort', cancel, {once: true});
    if (signal.aborted) cancel();
    for (const stream of [child.stdout!, child.stderr!]) stream.setEncoding('utf8').on('data', output);
    child.on('error', error => { failure = error; });
    child.once('close', (code, killed) => {
      signal.removeEventListener('abort', cancel);
      if (failure) no(failure);
      else if (signal.aborted) no(signal.reason);
      else if (code !== 0) no(new Error(command + ' exited with ' + (code ?? killed)));
      else yes();
    });
  });
}

/** Cost: one containment check and at most one recursive removal of an installer-owned direct child. */
export async function removeOwned(storage: string, target: string) {
  // Only remove our SDK or temporary sibling directly under extension global storage. rm unlinks a leaf symlink.
  if (!isAbsolute(storage) || dirname(target) !== resolve(storage) ||
      !(basename(target) === 'emsdk' || /^sdk-install-[a-zA-Z0-9]{6}$/.test(basename(target))))
    throw new Error('Refusing to remove ' + target + ' outside installer storage');
  await rm(target, {recursive: true, force: true});
}

const errno = (error: unknown) => (error as NodeJS.ErrnoException).code;

/** Cost: one empty-directory removal; a successor may already occupy the lock. */
async function removeEmptyLock(path: string) {
  try { await rmdir(path); }
  catch (error) {
    if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(errno(error) ?? '')) throw error;
  }
}

/** Cost: read one marker and probe one pid; reclaim only the observed stale generation. */
async function liveLock(path: string, conflict: unknown) {
  let entries: string[];
  try { entries = await readdir(path); }
  catch (error) {
    if (errno(error) !== 'ENOENT') throw error;
    if (errno(conflict) === 'EPERM' || errno(conflict) === 'EACCES') throw conflict;
    return false;
  }
  if (entries.length > 1) throw conflict;
  const marker = entries[0];
  if (marker) {
    const pid = Number(/^\.sdk-owner-(\d+)-/.exec(marker)?.[1]);
    if (pid > 0 && pid <= 0x7fffffff) {
      try { process.kill(pid, 0); return true; }
      catch (error) {
        if (errno(error) === 'EPERM') return true;
        if (errno(error) !== 'ESRCH') throw error;
      }
    }
    await rm(join(path, marker), {force: true});
  }
  await removeEmptyLock(path);
  return false;
}

/** Cost: one private directory and one atomic rename per attempt; on contention inspect the current owner. */
export async function lock(storage: string) {
  await mkdir(storage, {recursive: true});
  const path = join(storage, 'sdk-install.lock');
  const staging = await mkdtemp(join(storage, '.sdk-owner-' + process.pid + '-'));
  const owner = basename(staging);
  let published = false;
  try {
    await writeFile(join(staging, owner), '', {flag: 'wx'});
    for (;;) {
      try { await rename(staging, path); break; }
      catch (error) {
        if (!['EEXIST', 'ENOTEMPTY', 'EPERM', 'EACCES'].includes(errno(error) ?? '')) throw error;
        if (await liveLock(path, error)) return;
      }
    }
    published = true;
    return async () => {
      await unlink(join(path, owner));
      await removeEmptyLock(path);
    };
  } finally {
    if (!published) {
      await rm(join(staging, owner), {force: true});
      await rmdir(staging);
    }
  }
}

export const installIO = Object.freeze({
  download, run, lock, remove: removeOwned,
  // Windows: the system bsdtar reads zip; a GNU tar earlier on PATH (Git's) does not.
  tar: process.platform === 'win32' ? windowsTool('tar.exe') : 'tar',
  /** Cost: one findSdk check restricted to the managed destination. */
  usable: (root: string) => findSdk(root, '', process.env, process.platform).kind === 'found',
  /** Cost: create the storage and destination directories on confirmed install. */
  mkdir: async (path: string) => { await mkdir(path, {recursive: true}); },
  /** Cost: create one private sibling directory for this attempt. */
  temporary: (storage: string) => mkdtemp(join(storage, 'sdk-install-')),
  /** Cost: at most one executable probe per Linux PATH entry. */
  python: () => process.env.PATH?.split(':').map(dir => resolve(dir, 'python3'))
    .find(file => usableLauncher(file, true)),
  /** Cost: one streaming read of the bootstrap archive. */
  async hash(file: string, signal: AbortSignal) {
    const hash = createHash('sha256');
    await pipeline(createReadStream(file), hash, {signal});
    return hash.digest('hex');
  },
});
