import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createReadStream, readFileSync, existsSync, mkdtempSync, mkdirSync, readdirSync, writeFileSync, rmSync} from 'node:fs';
import {createServer, get} from 'node:http';
import {tmpdir} from 'node:os';
import {join, basename} from 'node:path';
import test from 'node:test';
import {createInstaller} from '../src/sdkInstall.ts';
import {download, installIO} from '../src/sdkInstallIO.ts';

test('local HTTP install streams both archives, verifies Python and discovers the activated SDK', async t => {
  const root = mkdtempSync(join(tmpdir(), 'loka-install-flow-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const requests = [];
  const server = createServer((req, res) => {
    requests.push(req.url);
    createReadStream(join(root, req.url === '/source' ? 'source.tar.gz' : 'bootstrap.zip')).pipe(res);
  });
  try {
    await new Promise((yes, no) => server.once('error', no).listen(0, '127.0.0.1', yes));
  } catch (error) {
    if (process.env.LOKA_REQUIRE_SDK_INSTALL_FLOW === '1') throw error;
    console.log('[skip] SDK install flow: ' + error.message);
    t.skip(error.message); return;
  }
  t.after(() => new Promise(yes => server.close(yes)));
  const base = new URL('http://127.0.0.1:' + server.address().port);
  const dir = join(root, 'emsdk-commit');
  mkdirSync(dir);
  writeFileSync(join(dir, 'emsdk.py'), `
    const assert = require('node:assert/strict'), fs = require('node:fs');
    assert.equal(process.env.PYTHONHOME, undefined);
    assert.equal(process.env.PYTHONPATH, undefined);
    const [action, version] = process.argv.slice(2);
    assert.equal(version, '7.0.0');
    if (action === 'install') {
      fs.mkdirSync('upstream/emscripten', {recursive: true});
      fs.writeFileSync('upstream/emscripten/' + (process.platform === 'win32' ? 'emcmake.bat' : 'emcmake'), '', {mode: 0o755});
    } else {
      assert.equal(action, 'activate');
      fs.writeFileSync('.emscripten', '');
    }
    fs.writeSync(1, 'stub ' + action);
  `);
  execFileSync('tar', ['-czf', 'source.tar.gz', 'emsdk-commit'], {cwd: root, stdio: 'inherit'});
  const marker = 'stand-in interpreter';
  writeFileSync(join(root, 'python.exe'), marker);
  execFileSync('cmake', ['-E', 'tar', 'cf', 'bootstrap.zip', '--format=zip', 'python.exe'], {cwd: root, stdio: 'inherit'});
  const digest = createHash('sha256').update(readFileSync(join(root, 'bootstrap.zip'))).digest('hex');
  const storage = join(root, 'global storage');
  const destination = join(storage, 'emsdk');
  mkdirSync(destination, {recursive: true});
  writeFileSync(join(destination, 'stale'), '');
  const output = [], reports = [], failures = [];
  let facts = 0;
  const installer = createInstaller(storage, {mib: 1, python: {file: 'bootstrap.zip', sha256: digest}}, {
    confirm: async () => true, progress: work => work(() => {}), report: msg => reports.push(msg),
    output: chunk => output.push(chunk), failed: msg => failures.push(msg), found: () => facts++,
  }, {...installIO,
    // Map only the two pinned initial requests onto this server. Redirect policy stays in download().
    download: (source, file, signal) => download(source, file, signal, (url, signal) => {
      assert.equal(url.href, source);
      const route = url.pathname.endsWith('.tar.gz') ? '/source' : '/bootstrap';
      return new Promise((yes, no) => get(new URL(route, base), {signal}, yes).on('error', no));
    }),
    run: async (command, args, cwd, signal, log) => {
      if (basename(command) === 'python.exe') {
        assert.equal(readFileSync(command, 'utf8'), marker);
        await installIO.run(process.execPath, args, cwd, signal, log);
      } else if (process.platform === 'linux' && args[1].endsWith('.zip')) {
        // Linux production installs never receive zip. CMake's libarchive reads this flat Windows fixture.
        assert.deepEqual(args, ['-xf', args[1], '-C', args[3]]);
        await installIO.run('cmake', ['-E', 'tar', 'xf', args[1]], args[3], signal, log);
      } else await installIO.run(command, args, cwd, signal, log);
    },
  });
  await installer.install();
  assert.deepEqual(failures, []);
  assert.deepEqual(requests, ['/source', '/bootstrap']);
  assert.equal(facts, 1);
  assert.deepEqual(reports, ['Emscripten SDK installed at ' + destination]);
  assert.match(output.join(''), /stub install[\s\S]*stub activate/);
  assert.deepEqual(readdirSync(storage), ['emsdk']);
  assert.equal(existsSync(join(destination, 'stale')), false);
});
