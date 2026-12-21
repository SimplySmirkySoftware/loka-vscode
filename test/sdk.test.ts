import test from 'node:test';
import assert from 'node:assert/strict';
import {findSdk} from '../src/sdk.ts';
import {toolFound} from '../src/configureTool.ts';

const config = `NODE_JS = "$CFGDIR/node/bin/node"
EMSCRIPTEN_ROOT = '$CFGDIR/upstream/emscripten' # SDK compiler
IGNORED = something()`;

test('unreadable and incomplete SDKs fall through in candidate order', () => {
  const reads: string[] = [];
  const sdk = findSdk('', 'D:\\home', {EMSDK: 'D:\\first'}, true, file => {
    reads.push(file);
    if (reads.length === 1) throw new Error('unreadable');
    return reads.length === 2 ? 'NODE_JS = "node"' : config;
  });
  assert.deepEqual(reads, ['D:\\first\\.emscripten', 'D:\\home\\emsdk\\.emscripten', 'C:\\emsdk\\.emscripten']);
  assert.equal(sdk.kind === 'found' && sdk.root, 'C:\\emsdk');
});

test('configured root is exclusive even when unusable', () => {
  for (const invalid of ['', 'NODE_JS = "$CFGDIR/node"', 'EMSCRIPTEN_ROOT = "/cc"\nNODE_JS = run()', config.replace('"$CFGDIR/node/bin/node"', '"node" + "more"')]) {
    const reads: string[] = [];
    const sdk = findSdk('/chosen', '/home', {EMSDK: '/other'}, false, file => {
      reads.push(file); return invalid;
    });
    assert.deepEqual(reads, ['/chosen/.emscripten']);
    assert.deepEqual(sdk, {kind: 'absent', searched: ['/chosen']});
  }
});

test('SDK environment expands both quoted paths and preserves Windows PATH spelling', async () => {
  for (const key of ['Path', 'PATH']) {
    const root = 'D:\\SDK dir';
    const sdk = findSdk(root, '', {[key]: 'C:\\bin'}, true, () => config.replaceAll('/node', '\\node'));
    assert.equal(sdk.kind, 'found');
    if (sdk.kind !== 'found') return;
    assert.deepEqual(sdk.env, {[key]: root + ';' + root + '\\upstream\\emscripten;' + root + '\\node\\bin;C:\\bin',
      EMSDK: root, EMSDK_NODE: root + '\\node\\bin\\node'});
    assert.ok(Object.isFrozen(sdk) && Object.isFrozen(sdk.env));
    assert.ok(await toolFound('emcmake', 'C:\\work', true, sdk.env, async file => file === root + '\\upstream\\emscripten\\emcmake.BAT'));
  }
});

test('automatic search stops at the first usable root and records every miss', () => {
  const reads: string[] = [];
  const env = {EMSDK: '/first'};
  const sdk = findSdk('', '/home/user', env, false, file => { reads.push(file); return config; });
  assert.equal(sdk.kind === 'found' && sdk.root, '/first');
  assert.deepEqual(reads, ['/first/.emscripten']);
  const absent = findSdk('', '/home/user', env, false, () => { throw new Error('missing'); });
  assert.deepEqual(absent, {kind: 'absent', searched: ['/first', '/home/user/emsdk']});
  assert.ok(absent.kind === 'absent' && Object.isFrozen(absent.searched));
});
