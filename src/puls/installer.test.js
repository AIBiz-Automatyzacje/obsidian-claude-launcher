'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const inst = require('./installer');

const pin = { repo: 'AIBiz-Automatyzacje/claude-cron', ref: 'stable', sha: 'a'.repeat(40) };

test('plan na Macu: plik + bash, flagi bez pytań, przypięte SHA w CLAUDE_CRON_REF', () => {
  const plan = inst.buildInstallPlan({ platform: 'darwin', pin, vaultPath: '/Users/k/Vault Ze Spacją', claudeBin: '/Users/k/.local/bin/claude', tmpDir: '/tmp' });
  assert.equal(plan.url, `https://raw.githubusercontent.com/AIBiz-Automatyzacje/claude-cron/${'a'.repeat(40)}/install.sh`);
  assert.equal(plan.command, '/bin/bash');
  assert.deepEqual(plan.args, [path.join('/tmp', 'puls-install.sh'), '--yes', '--workspace', '/Users/k/Vault Ze Spacją',
    '--port', 'auto', '--claude', '/Users/k/.local/bin/claude', '--no-open']);
  assert.deepEqual(plan.env, { CLAUDE_CRON_REF: 'a'.repeat(40) });
});

test('plan na Windowsie: powershell -File (nie irm | iex); bez SHA → kanał', () => {
  const plan = inst.buildInstallPlan({ platform: 'win32', pin: { ...pin, sha: null }, vaultPath: 'C:\\Vault', claudeBin: 'C:\\c.exe', tmpDir: 'C:\\Temp' });
  assert.match(plan.url, /\/stable\/install\.ps1$/);
  assert.equal(plan.command, 'powershell.exe');
  assert.deepEqual(plan.args.slice(0, 5), ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join('C:\\Temp', 'puls-install.ps1')]);
  assert.ok(plan.args.includes('--yes'));
  assert.equal(plan.env.CLAUDE_CRON_REF, 'stable');
});

test('resolveClaudeBin: najpierw powłoka logowania, potem typowe miejsca, inaczej null', async () => {
  const exists = (p) => p === '/opt/homebrew/bin/claude' || p === '/x/claude';
  const fromShell = await inst.resolveClaudeBin({ platform: 'darwin', home: '/h', exists, exec: async () => 'motd\n/x/claude\n' });
  assert.equal(fromShell, '/x/claude');
  const fallback = await inst.resolveClaudeBin({ platform: 'darwin', home: '/h', exists, exec: async () => '' });
  assert.equal(fallback, '/opt/homebrew/bin/claude');
  const none = await inst.resolveClaudeBin({ platform: 'win32', home: 'C:\\h', exists: () => false, exec: async () => '' });
  assert.equal(none, null);
  const win = await inst.resolveClaudeBin({ platform: 'win32', home: 'C:\\h', exists: () => true, exec: async () => 'C:\\a\\claude\r\nC:\\a\\claude.exe\r\n' });
  assert.equal(win, 'C:\\a\\claude.exe');
});

test('runInstaller: linie wyjścia na bieżąco, kod 0 = sukces, inny = komunikat', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-inst-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const script = path.join(dir, 'fake.js');
  fs.writeFileSync(script, 'console.log("krok 1"); console.error("ostrzezenie"); process.exit(Number(process.env.KOD));');
  const lines = [];
  const ok = await inst.runInstaller({ command: process.execPath, args: [script], env: { KOD: '0' } }, (l) => lines.push(l));
  assert.equal(ok.ok, true);
  assert.deepEqual(lines.sort(), ['krok 1', 'ostrzezenie']);
  const bad = await inst.runInstaller({ command: process.execPath, args: [script], env: { KOD: '3' } });
  assert.deepEqual([bad.ok, bad.code], [false, 3]);
  const missing = await inst.runInstaller({ command: path.join(dir, 'nie-ma'), args: [], env: {} });
  assert.equal(missing.ok, false);
  assert.match(missing.message, /Nie uruchomiłem instalatora/);
});

test('installPuls: brak Claude Code zatrzymuje przed pobieraniem', async () => {
  let downloaded = false;
  const out = await inst.installPuls({ vaultPath: '/v', deps: { resolveClaudeBin: async () => null, download: async () => { downloaded = true; } } });
  assert.equal(out.ok, false);
  assert.match(out.message, /Nie znalazłem Claude Code/);
  assert.equal(downloaded, false);
});

test('installPuls: pad pobierania wraca jako komunikat, instalator nie rusza', async () => {
  let ran = false;
  const out = await inst.installPuls({
    vaultPath: '/v',
    deps: {
      resolveClaudeBin: async () => '/c', download: async () => ({ ok: false, message: 'Nie pobrałem' }),
      runInstaller: async () => { ran = true; }, plan: { pin, platform: 'darwin', tmpDir: '/tmp' },
    },
  });
  assert.deepEqual([out.ok, out.message, ran], [false, 'Nie pobrałem', false]);
});
