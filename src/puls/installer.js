'use strict';

// Przycisk „Zainstaluj Pulsa”. Instalator NIE trafia do linii komend (`curl | bash`,
// `irm | iex`): pobieramy skrypt do pliku i odpalamy go przez `bash <plik>` /
// `powershell -File <plik>` z trybem bez pytań. Każdy krok zwraca komunikat dla
// człowieka zamiast rzucać — kursant ma wiedzieć, co zrobić dalej.

const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const { spawn, execFile } = require('child_process');
const PIN = require('./pin');

// Obsidian uruchomiony z Docka ma ubogi PATH, więc pytamy powłokę logowania, a potem
// sprawdzamy typowe miejsca instalacji. Absolutna ścieżka trafia do definicji usługi
// (zagrożenie #1: plist zamraża PATH instalującego procesu).
function claudeCandidates(platform, home) {
  if (platform === 'win32') {
    return [path.join(home, '.local', 'bin', 'claude.exe'), path.join(home, 'AppData', 'Roaming', 'npm', 'claude.cmd')];
  }
  return [
    path.join(home, '.local', 'bin', 'claude'),
    path.join(home, '.claude', 'local', 'claude'),
    '/opt/homebrew/bin/claude',
    '/usr/local/bin/claude',
  ];
}

function execText(file, args, execImpl = execFile) {
  return new Promise((resolve) => {
    execImpl(file, args, { timeout: 10000, windowsHide: true }, (err, stdout) => resolve(err ? '' : String(stdout)));
  });
}

async function resolveClaudeBin({ platform = process.platform, home = os.homedir(), exec = execText, exists = fs.existsSync, shell = process.env.SHELL } = {}) {
  let fromShell = '';
  if (platform === 'win32') {
    fromShell = (await exec('where.exe', ['claude'])).split(/\r?\n/).map((l) => l.trim()).find((l) => /\.(exe|cmd)$/i.test(l)) || '';
  } else {
    const out = await exec(shell || '/bin/zsh', ['-lic', 'command -v claude']);
    fromShell = out.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith('/')).pop() || '';
  }
  if (fromShell && exists(fromShell)) return fromShell;
  return claudeCandidates(platform, home).find((p) => exists(p)) || null;
}

function buildInstallPlan({ platform = process.platform, pin = PIN, vaultPath, claudeBin, tmpDir = os.tmpdir() }) {
  const revision = pin.sha || pin.ref;
  const win = platform === 'win32';
  const scriptName = win ? 'install.ps1' : 'install.sh';
  const scriptFile = path.join(tmpDir, `puls-${scriptName}`);
  const setupArgs = ['--yes', '--workspace', vaultPath, '--port', 'auto', '--claude', claudeBin, '--no-open'];
  return {
    url: `https://raw.githubusercontent.com/${pin.repo}/${revision}/${scriptName}`,
    scriptFile,
    command: win ? 'powershell.exe' : '/bin/bash',
    args: win ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptFile, ...setupArgs] : [scriptFile, ...setupArgs],
    // CLAUDE_CRON_REF = przypięte SHA: instalator pobiera dokładnie tę rewizję. Nie
    // zostaje w usłudze (autostart ma własną listę zmiennych), więc aktualizacje dalej
    // idą kanałem stable.
    env: { CLAUDE_CRON_REF: revision },
    revision,
  };
}

function download(url, file, { httpsImpl = https, redirects = 3 } = {}) {
  return new Promise((resolve) => {
    const req = httpsImpl.get(url, { timeout: 30000 }, (res) => {
      if ([301, 302, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) {
        res.resume();
        return resolve(download(new URL(res.headers.location, url).toString(), file, { httpsImpl, redirects: redirects - 1 }));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return resolve({ ok: false, message: `Nie pobrałem instalatora (HTTP ${res.statusCode}).` });
      }
      const out = fs.createWriteStream(file);
      res.pipe(out);
      out.on('finish', () => resolve({ ok: true }));
      out.on('error', (err) => resolve({ ok: false, message: `Nie zapisałem instalatora: ${err.message}` }));
    });
    req.on('timeout', () => req.destroy(new Error('przekroczony czas')));
    req.on('error', (err) => resolve({ ok: false, message: `Nie pobrałem instalatora: ${err.message}. Sprawdź internet.` }));
  });
}

// Odpala instalator, oddaje linie wyjścia na bieżąco. Wynik: { ok, code, message }.
function runInstaller(plan, onLine = () => {}, spawnImpl = spawn) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawnImpl(plan.command, plan.args, {
        env: { ...process.env, ...plan.env },
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      return resolve({ ok: false, code: null, message: `Nie uruchomiłem instalatora: ${err.message}` });
    }
    const feed = (chunk) => String(chunk).split(/\r?\n/).filter(Boolean).forEach(onLine);
    child.stdout.on('data', feed);
    child.stderr.on('data', feed);
    child.on('error', (err) => resolve({ ok: false, code: null, message: `Nie uruchomiłem instalatora: ${err.message}` }));
    child.on('close', (code) => resolve(code === 0
      ? { ok: true, code, message: 'Puls zainstalowany.' }
      : { ok: false, code, message: `Instalator zakończył się błędem (kod ${code}). Szczegóły w logu powyżej.` }));
  });
}

async function installPuls({ vaultPath, onLine = () => {}, deps = {} }) {
  const resolveBin = deps.resolveClaudeBin || resolveClaudeBin;
  const claudeBin = await resolveBin();
  if (!claudeBin) {
    return { ok: false, message: 'Nie znalazłem Claude Code. Zainstaluj go i sprawdź w nowym terminalu komendą `claude --version`.' };
  }
  onLine(`Claude Code: ${claudeBin}`);
  const plan = buildInstallPlan({ vaultPath, claudeBin, ...(deps.plan || {}) });
  onLine(`Pobieram instalator Pulsa (${plan.revision})…`);
  const got = await (deps.download || download)(plan.url, plan.scriptFile);
  if (!got.ok) return got;
  return (deps.runInstaller || runInstaller)(plan, onLine);
}

module.exports = { claudeCandidates, resolveClaudeBin, buildInstallPlan, download, runInstaller, installPuls };
