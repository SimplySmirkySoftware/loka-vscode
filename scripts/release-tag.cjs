'use strict';
const {version} = require('../package.json');
const expected = 'v' + version;
if (process.env.TAG !== expected) {
  console.error('Expected release tag ' + expected + ', got ' + JSON.stringify(process.env.TAG));
  process.exitCode = 1;
}
