import assert from 'node:assert/strict';
import test from 'node:test';
import {toolFound} from '../src/configureTool.ts';

test('Windows lookup searches PATH and PATHEXT and resolves explicit paths against the task folder', async () => {
  const env = {PATH: 'C:\\first;"D:\\sdk bin"', PATHEXT: '.CMD;.BAT'};
  const files = ['D:\\sdk bin\\emcmake.BAT', 'C:\\work\\bin\\config.py'];
  const found = (word: string) => toolFound(word, 'C:\\work', true, env, async file => files.includes(file));
  assert.ok(await found('emcmake'));
  assert.ok(await found('emcmake.BAT'));
  assert.ok(await found('.\\bin\\config.py'));
  assert.ok(await found(files[1]));
  assert.equal(await found('.\\emcmake'), false);
  assert.equal(await found('missing'), false);
  assert.equal(await toolFound('emcmake', 'C:\\work', true, env, async file => file.endsWith('emcmake')), false);
});

test('POSIX lookup searches executable files on PATH and checks explicit paths as files', async () => {
  const env = {PATH: '/absent:/bin'};
  const found = (word: string) => toolFound(word, '/workspace', false, env, async (file, executable) =>
    executable ? file === '/bin/sh' : file === '/workspace/tools/configure');
  assert.ok(await found('sh'));
  assert.ok(await found('./tools/configure'));
  assert.ok(await found('/workspace/tools/configure'));
  assert.equal(await found('./sh'), false);
});
