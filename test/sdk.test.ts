import test from 'node:test';
import assert from 'node:assert/strict';
import {chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, posix, win32} from 'node:path';
import {findSdk} from '../src/sdk.ts';
import {toolFound} from '../src/configureTool.ts';

test('missing launchers and configs fall through in candidate order on Windows', () => {
  const probes: string[] = [];
  const sdk = findSdk('', 'D:\\home', {EMSDK: 'D:\\first'}, 'win32', (file, executable) => {
    assert.equal(executable, false);
    probes.push(file);
    return ['D:\\home\\emsdk\\upstream\\emscripten\\emcmake.bat', 'C:\\emsdk\\upstream\\emscripten\\emcmake.bat',
      'C:\\emsdk\\.emscripten'].includes(file);
  }, () => []);
  assert.deepEqual(probes, [
    'D:\\first\\upstream\\emscripten\\emcmake.bat',
    'D:\\home\\emsdk\\upstream\\emscripten\\emcmake.bat', 'D:\\home\\emsdk\\.emscripten',
    'C:\\emsdk\\upstream\\emscripten\\emcmake.bat', 'C:\\emsdk\\.emscripten',
  ]);
  assert.equal(sdk.kind === 'found' && sdk.root, 'C:\\emsdk');
});

test('POSIX discovery requires an executable regular launcher and a regular config', {skip: process.platform === 'win32'}, t => {
  const home = mkdtempSync(join(tmpdir(), 'loka-sdk-'));
  t.after(() => rmSync(home, {recursive: true, force: true}));
  const root = join(home, 'emsdk');
  const compiler = join(root, 'upstream', 'emscripten');
  const launcher = join(compiler, 'emcmake');
  mkdirSync(compiler, {recursive: true});
  const config = join(root, '.emscripten');
  writeFileSync(config, '', {mode: 0o644});
  const env = {EMSDK: join(home, 'missing'), EM_CONFIG: '/other/config', PATH: '/bin'};
  const search = () => findSdk('', home, env, 'linux');
  const absent = {kind: 'absent', searched: [env.EMSDK, root]};
  assert.deepEqual(search(), absent);
  mkdirSync(launcher);
  assert.deepEqual(search(), absent);
  rmSync(launcher, {recursive: true});
  writeFileSync(launcher, '', {mode: 0o644});
  assert.deepEqual(search(), absent);
  chmodSync(launcher, 0o755);
  rmSync(config);
  assert.deepEqual(search(), absent);
  mkdirSync(config);
  assert.deepEqual(search(), absent);
  rmSync(config, {recursive: true});
  writeFileSync(config, '', {mode: 0o644});
  const sdk = search();
  assert.deepEqual(sdk, {kind: 'found', root, env: {
    PATH: [root, compiler, '/bin'].join(':'), EMSDK: root, EM_CONFIG: join(root, '.emscripten'),
  }});
  assert.ok(sdk.kind === 'found' && Object.isFrozen(sdk) && Object.isFrozen(sdk.env));
});

test('configured root is exclusive even with a missing launcher', () => {
  const probes: string[] = [];
  const sdk = findSdk('/chosen', '/home', {EMSDK: '/other'}, 'linux', file => {
    probes.push(file); return false;
  });
  assert.deepEqual(probes, ['/chosen/upstream/emscripten/emcmake']);
  assert.deepEqual(sdk, {kind: 'absent', searched: ['/chosen']});
  assert.ok(sdk.kind === 'absent' && Object.isFrozen(sdk.searched));
});

test('SDK environment preserves Windows PATH spelling and selects its own config', async () => {
  for (const key of ['Path', 'PATH']) {
    const root = 'D:\\SDK dir';
    const sdk = findSdk(root, '', {[key]: 'C:\\bin', EM_CONFIG: 'C:\\other'}, 'win32', () => true, () => []);
    assert.equal(sdk.kind, 'found');
    if (sdk.kind !== 'found') return;
    assert.deepEqual(sdk.env, {[key]: root + ';' + root + '\\upstream\\emscripten;C:\\bin',
      EMSDK: root, EM_CONFIG: root + '\\.emscripten'});
    assert.ok(await toolFound('emcmake', 'C:\\work', true, sdk.env, async file => file === root + '\\upstream\\emscripten\\emcmake.BAT'));
  }
});

test('automatic search stops at the first usable root', () => {
  const probes: string[] = [];
  const sdk = findSdk('', '/home/user', {EMSDK: '/first'}, 'linux', file => { probes.push(file); return true; });
  assert.equal(sdk.kind === 'found' && sdk.root, '/first');
  assert.deepEqual(probes, ['/first/upstream/emscripten/emcmake', '/first/.emscripten']);
});

for (const platform of ['win32', 'darwin'] as const) {
  const windows = platform === 'win32';
  const path = windows ? win32 : posix;
  const root = windows ? 'D:\\sdk' : '/sdk';
  const launcherPath = path.join('upstream', 'emscripten', windows ? 'emcmake.bat' : 'emcmake');
  const launcher = path.join(root, launcherPath);
  const config = path.join(root, '.emscripten');
  const python = (version: string) => path.join(root, 'python', version, windows ? 'python.exe' : 'bin/python3');

  test(platform + ' selects the last sorted usable bundled interpreter', () => {
    const listings: string[] = [];
    const sdk = findSdk(root, '', {}, platform, (file, executable) => {
      assert.equal(executable, !windows && file !== config);
      return [launcher, config, python('a'), python('b')].includes(file);
    }, directory => { listings.push(directory); return ['b', 'c', 'a']; });
    assert.deepEqual(listings, [path.join(root, 'python')]);
    assert.equal(sdk.kind === 'found' && sdk.env.EMSDK_PYTHON, python('b'));
  });

  test(platform + ' inherits EMSDK_PYTHON without listing', () => {
    for (const inherited of ['/host/python', '']) {
      let listings = 0;
      const sdk = findSdk(root, '', {EMSDK_PYTHON: inherited}, platform, () => true,
        () => { ++listings; return ['b']; });
      assert.ok(sdk.kind === 'found' && !Object.hasOwn(sdk.env, 'EMSDK_PYTHON'));
      assert.equal(listings, 0);
    }
  });

  test(platform + ' retains the SDK when bundled Python is unavailable', () => {
    for (const list of [() => { throw new Error('unreadable'); }, () => ['missing']]) {
      const sdk = findSdk(root, '', {}, platform, file => file === launcher || file === config, list);
      assert.ok(sdk.kind === 'found' && !Object.hasOwn(sdk.env, 'EMSDK_PYTHON'));
    }
  });

  test(platform + ' omits relative EMSDK from probes and searched roots', () => {
    const home = windows ? 'D:\\home' : '/home/user';
    const roots = [path.join(home, 'emsdk')];
    if (windows) roots.push('C:\\emsdk');
    for (const relative of windows ? ['relative', 'D:relative', '\\relative'] : ['relative']) {
      const probes: string[] = [];
      const sdk = findSdk('', home, {EMSDK: relative}, platform, file => { probes.push(file); return false; });
      assert.deepEqual(sdk, {kind: 'absent', searched: roots});
      assert.deepEqual(probes, roots.map(root => path.join(root, launcherPath)));
    }
  });
}

test('Linux skips bundled Python discovery', () => {
  let listings = 0;
  const sdk = findSdk('/sdk', '', {}, 'linux', () => true, () => { ++listings; return ['a']; });
  assert.ok(sdk.kind === 'found' && !Object.hasOwn(sdk.env, 'EMSDK_PYTHON'));
  assert.equal(listings, 0);
});

test('managed SDK is last after all Windows user roots and an explicit setting stays exclusive', () => {
  const home = 'D:\\home', env = {EMSDK: 'D:\\env'}, managed = 'D:\\store\\emsdk';
  const roots = [env.EMSDK, win32.join(home, 'emsdk'), 'C:\\emsdk', managed];
  for (const [i, root] of roots.entries()) {
    const sdk = findSdk('', home, env, 'win32', file => roots.slice(i).some(r => file.startsWith(r + '\\')),
      () => [], managed);
    assert.equal(sdk.kind === 'found' && sdk.root, root);
  }
  assert.deepEqual(findSdk('D:\\chosen', home, env, 'win32', () => false, () => [], managed),
    {kind: 'absent', searched: ['D:\\chosen']});
});
