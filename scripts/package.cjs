'use strict';
const fs = require('node:fs');
const {createVSIX} = require('@vscode/vsce');
const {name, version} = require('../package.json');

fs.mkdirSync('build', {recursive: true});
createVSIX({packagePath: `build/${name}-${version}.vsix`, dependencies: false})
  .catch(error => { console.error(error.message); process.exitCode = 1; });
