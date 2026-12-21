import assert from 'node:assert/strict';
import test from 'node:test';
import {toolFound} from '../src/configureTool.ts';

test('Windows lookup searches PATH and PATHEXT and resolves explicit paths against the task folder', () => {
  const env = {PATH: 'C:\\first;"D:\\sdk bin"', PATHEXT: '.CMD;.BAT'};
  const files = ['D:\\sdk bin\\emcmake.BAT', 'C:\\work\\bin\\config.py'];
  const found = (word: string) => toolFound(word, 'C:\\work', true, env, file => files.includes(file));
  assert.ok(found('emcmake'));
  assert.ok(found('emcmake.BAT'));
  assert.ok(found('.\\bin\\config.py'));
  assert.ok(found(files[1]));
  assert.equal(found('.\\emcmake'), false);
  assert.equal(found('missing'), false);
  assert.equal(toolFound('emcmake', 'C:\\work', true, env, file => file.endsWith('emcmake')), false);
});

test('POSIX lookup searches executable files on PATH and checks explicit paths as files', () => {
  const env = {PATH: '/absent:/bin'};
  const found = (word: string) => toolFound(word, '/workspace', false, env, (file, executable) =>
    executable ? file === '/bin/sh' : file === '/workspace/tools/configure');
  assert.ok(found('sh'));
  assert.ok(found('./tools/configure'));
  assert.ok(found('/workspace/tools/configure'));
  assert.equal(found('./sh'), false);
});
