import assert from 'node:assert/strict';
import test from 'node:test';
import {toolFound} from '../src/configureTool.ts';

test('Windows lookup searches PATH and PATHEXT', async () => {
  const env = {PATH: 'C:\\first;"D:\\sdk bin"', PATHEXT: '.CMD;.BAT'};
  const files = ['D:\\sdk bin\\emcmake.BAT'];
  const found = (word: string) => toolFound(word, 'C:\\work', true, env, async file => files.includes(file));
  assert.ok(await found('emcmake'));
  assert.ok(await found('emcmake.BAT'));
  assert.equal(await found('missing'), false);
  assert.equal(await toolFound('emcmake', 'C:\\work', true, env, async file => file.endsWith('emcmake')), false);
});

test('POSIX lookup searches executable files on PATH', async () => {
  const found = (word: string) => toolFound(word, '/workspace', false, {PATH: '/absent:bin'}, async (file, executable) =>
    executable && file === '/workspace/bin/emcmake');
  assert.ok(await found('emcmake'));
  assert.equal(await found('emcmake.py'), false);
});

test('Windows probes an explicit extension before expanding PATHEXT', async () => {
  const env = {PATH: 'C:\\sdk', PATHEXT: '.COM;.EXE'};
  for (const word of ['emcmake.exe', 'emcmake.bat', 'emcmake.cmd', 'emcmake.py']) {
    const exact = 'C:\\sdk\\' + word;
    for (const match of [exact, exact + '.EXE']) {
      const probes: string[] = [];
      assert.ok(await toolFound(word, 'C:\\work', true, env, async file => {
        probes.push(file);
        return file === match;
      }));
      assert.deepEqual(probes, match === exact ? [exact] : [exact, exact + '.COM', match]);
    }
  }
});

test('Windows splits PATH only at unquoted semicolons', async () => {
  const env = {PATH: '"C:\\first;dir";"D:\\sdk;tools\\bin";E:\\last', PATHEXT: '.CMD'};
  const probes: string[] = [];
  assert.ok(await toolFound('emcmake', 'C:\\work', true, env, async file => {
    probes.push(file);
    return file === 'E:\\last\\emcmake.CMD';
  }));
  assert.deepEqual(probes, [
    'C:\\first;dir\\emcmake.CMD', 'D:\\sdk;tools\\bin\\emcmake.CMD', 'E:\\last\\emcmake.CMD'
  ]);
});

test('POSIX preserves parent components and probes empty PATH entries in the supplied cwd', async () => {
  const probes: string[] = [];
  const env = {PATH: '/opt/current/../bin:relative/../bin:'};
  assert.ok(await toolFound('emcmake', '/workspace', false, env, async (file, executable) => {
    assert.ok(executable);
    probes.push(file);
    return file === '/workspace/emcmake';
  }));
  assert.deepEqual(probes, [
    '/opt/current/../bin/emcmake', '/workspace/relative/../bin/emcmake', '/workspace/emcmake'
  ]);
});
