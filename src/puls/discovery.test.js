'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { findLocalInstance, DEFAULT_PORT } = require('./discovery');

function home(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-home-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('wskaźnik → data/instance.json: port i pid z pliku', (t) => {
  const homeDir = home(t);
  const install = path.join(homeDir, 'claude-cron');
  fs.mkdirSync(path.join(install, 'data'), { recursive: true });
  fs.writeFileSync(path.join(homeDir, '.claude-cron-home'), `${install}\n`);
  fs.writeFileSync(path.join(install, 'data', 'instance.json'), JSON.stringify({ port: 7790, pid: 55 }));
  assert.deepEqual(findLocalInstance({ homeDir }), {
    installDir: install, port: 7790, pid: 55, source: 'instance-file', baseUrl: 'http://127.0.0.1:7790',
  });
});

test('brak wskaźnika → domyślny port, Puls niezainstalowany', (t) => {
  const info = findLocalInstance({ homeDir: home(t) });
  assert.deepEqual([info.installDir, info.port, info.source], [null, DEFAULT_PORT, 'default']);
});

test('Puls 1.x (wskaźnik bez pliku instancji) albo zepsuty plik → domyślny port', (t) => {
  const homeDir = home(t);
  const install = path.join(homeDir, 'claude-cron');
  fs.mkdirSync(path.join(install, 'data'), { recursive: true });
  fs.writeFileSync(path.join(homeDir, '.claude-cron-home'), install);
  assert.equal(findLocalInstance({ homeDir }).port, DEFAULT_PORT);
  fs.writeFileSync(path.join(install, 'data', 'instance.json'), '{"port": "abc"');
  const info = findLocalInstance({ homeDir });
  assert.deepEqual([info.installDir, info.port], [install, DEFAULT_PORT]);
});
