import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import test from 'node:test';
import manifest from '../package.json' with {type: 'json'};

test('release guard accepts only the exact manifest version tag', () => {
  const expected = 'v' + manifest.version;
  for (const tag of [expected, manifest.version, expected + '-rc', expected + '\n', '']) {
    const result = spawnSync(process.execPath, ['scripts/release-tag.cjs'], {
      env: {...process.env, TAG: tag}, stdio: 'ignore'
    });
    assert.ifError(result.error);
    assert.equal(result.status, tag === expected ? 0 : 1, JSON.stringify(tag));
  }
});
