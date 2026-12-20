'use strict';

// Gdzie jest lokalny Puls: wskaźnik ~/.claude-cron-home (pisze go setup) → katalog
// instalacji → data/instance.json (pisze go serwer po starcie, z portem po `--port auto`).
// Każdy brak schodzi na domyślny port 7777 — stary Puls 1.x nie ma pliku instancji.

const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_PORT = 7777;
const POINTER = '.claude-cron-home';

function readJson(file, fsImpl) {
  try {
    return JSON.parse(fsImpl.readFileSync(file, 'utf-8'));
  } catch {
    return null;
  }
}

function findLocalInstance({ homeDir = os.homedir(), fsImpl = fs } = {}) {
  let installDir = null;
  try {
    installDir = fsImpl.readFileSync(path.join(homeDir, POINTER), 'utf-8').trim() || null;
  } catch {
    // Brak wskaźnika = Puls niezainstalowany albo bardzo stary; zostaje domyślny port.
  }
  const info = installDir ? readJson(path.join(installDir, 'data', 'instance.json'), fsImpl) : null;
  const port = info && Number.isInteger(info.port) && info.port > 0 ? info.port : DEFAULT_PORT;
  return {
    installDir,
    port,
    pid: info && Number.isInteger(info.pid) ? info.pid : null,
    source: info ? 'instance-file' : 'default',
    baseUrl: `http://127.0.0.1:${port}`,
  };
}

module.exports = { findLocalInstance, DEFAULT_PORT, POINTER };
