import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createReadStream, createWriteStream} from 'node:fs';
import {mkdir, mkdtemp, rm} from 'node:fs/promises';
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

/** Cost: one directly spawned process, forward both streams and wait for close, including on cancellation. */
export function run(command: string, args: string[], cwd: string, signal: AbortSignal, output: (chunk: string) => void,
  launch = spawn): Promise<void> {
  signal.throwIfAborted();
  const env = {...process.env};
  for (const key of Object.keys(env)) if (/^PYTHON(HOME|PATH)$/i.test(key)) delete env[key];
  return new Promise((yes, no) => {
    const child = launch(command, args, {cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true});
    const cancel = () => { child.kill('SIGKILL'); };
    signal.addEventListener('abort', cancel, {once: true});
    if (signal.aborted) cancel();
    for (const stream of [child.stdout!, child.stderr!]) stream.setEncoding('utf8').on('data', output);
    let failure: Error | undefined;
    child.on('error', error => { failure = error; });
    child.once('close', (code, killed) => {
      signal.removeEventListener('abort', cancel);
      if (failure) no(failure);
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

export const installIO = Object.freeze({
  download, run, remove: removeOwned,
  // Windows: the system bsdtar reads zip; a GNU tar earlier on PATH (Git's) does not.
  tar: process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar',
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
