'use strict';

// Skąd karta bierze Skrzynkę: notatka w vaulcie. Bez niej (kursant bez zespołu) karta nie
// pokazuje ikony. Czytanie nie potrzebuje więc Pulsa; potrzebują go tylko akcje (inbox-host.js).

const { parseInboxNote } = require('./inbox-note');

const DEFAULT_PATH = 'Zadania/Skrzynka.md';
const isInboxPath = (path) => path === DEFAULT_PATH || path.endsWith('/Skrzynka.md') || path === 'Skrzynka.md';

function candidates(vault) {
  const files = vault.getMarkdownFiles().filter((f) => isInboxPath(f.path));
  return files.sort((a, b) => (b.path === DEFAULT_PATH) - (a.path === DEFAULT_PATH));
}

// Od najnowszego miesiąca. Archiwum leży obok folderu z notatką (env-loader.mjs w claude-cron): <baza>/Zasoby/inbox-archive.
function archiveFiles(vault, notePath) {
  const base = notePath.split('/').slice(0, -2).join('/');
  const dir = `${base ? `${base}/` : ''}Zasoby/inbox-archive/`;
  const files = vault.getMarkdownFiles().filter((f) => f.path.startsWith(dir) && /\/\d{4}-\d{2}\.md$/.test(f.path));
  return files.sort((a, b) => b.path.localeCompare(a.path));
}

// previous: poprzedni wynik. Notatka, która była Skrzynką i straciła znaczniki, ma to
// powiedzieć na ekranie, a nie zniknąć razem z ikoną.
async function readInbox(vault, previous) {
  for (const file of candidates(vault)) {
    const content = await vault.cachedRead(file);
    const parsed = parseInboxNote(content);
    if (parsed) return { file, archives: archiveFiles(vault, file.path), isBroken: false, ...parsed };
    if (previous && previous.file.path === file.path) return { file, archives: [], isBroken: true, received: [], sent: [] };
  }
  return null;
}

// Pliki z vaulta wskazują na siebie nawzajem, więc do porównania bierzemy same ścieżki.
const inboxSignature = (inbox) => inbox && JSON.stringify({ ...inbox, file: inbox.file.path, archives: inbox.archives.map((f) => f.path) });

module.exports = { readInbox, isInboxPath, inboxSignature };
