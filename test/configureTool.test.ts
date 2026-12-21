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
