'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = require('../package.json');
const scratch = process.argv[2];
const entries = fs.readFileSync(path.join(scratch, 'files'), 'utf8').trimEnd().split('\n').sort();
const pkg = require(path.join(scratch, 'package.json'));
const steps = source.contributes.walkthroughs.flatMap(guide => guide.steps);
const expected = ['package.json', 'readme.md', 'LICENSE.md', 'out/extension.js',
  ...fs.globSync('src/**/*.ts').map(file => 'out/' + file.replace(/\.ts$/, '.js')),
  ...steps.map(step => step.media.markdown)];
assert.deepEqual(entries, ['[Content_Types].xml', 'extension.vsixmanifest',
  ...expected.map(file => 'extension/' + file)].sort(), 'Exact VSIX entries');
assert.equal(pkg.version, source.version, 'Packaged version');
for (const file of [pkg.main, ...pkg.contributes.walkthroughs.flatMap(guide => guide.steps.map(step => step.media.markdown))]) {
  assert.ok(entries.includes('extension/' + file.replace(/^\.\//, '')), 'Missing manifest file ' + file);
}

const placed = path.join(scratch, '.vscode/extensions/loka-preview');
const generation = path.dirname(require(path.join(placed, 'package.json')).main);
const files = fs.readdirSync(path.join(placed, generation), {recursive: true, withFileTypes: true})
  .filter(entry => entry.isFile())
  .map(entry => path.relative(path.join(placed, generation), path.join(entry.parentPath, entry.name)));
const normalized = files.map(file => file === 'README.md' ? 'readme.md' : file.endsWith('.js') ? 'out/' + file : file);
assert.deepEqual(['package.json', ...normalized].sort(), expected.sort(), 'Placed generation matches VSIX payload');
console.log('[pass] VSIX entries, version, manifest paths and placement');
