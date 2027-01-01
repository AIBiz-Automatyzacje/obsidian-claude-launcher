'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readInbox, isInboxPath, inboxSignature } = require('./inbox-source');

const NOTE = fs.readFileSync(path.join(__dirname, 'testdata', 'skrzynka.md'), 'utf8');
const vault = (files) => ({
  getMarkdownFiles: () => Object.keys(files).map((p) => ({ path: p })),
  cachedRead: async (f) => files[f.path],
});

test('bez notatki Skrzynki (albo ze zwykłą o tej nazwie) nie ma ekranu', async () => {
  assert.equal(await readInbox(vault({ 'Zadania/Dashboard.md': '' }), null), null);
  assert.equal(await readInbox(vault({ 'Notatki/Skrzynka.md': '# moja lista' }), null), null);
  assert.equal(isInboxPath('Zadania/MojaSkrzynka.md'), false);
});

test('znajduje notatkę także w podfolderze vaulta i archiwa od najnowszego', async () => {
  const inbox = await readInbox(vault({
    'Praca/Zadania/Skrzynka.md': NOTE,
    'Praca/Zasoby/inbox-archive/2026-11.md': '',
    'Praca/Zasoby/inbox-archive/2026-12.md': '',
    'Praca/Zasoby/inbox-archive/auto-replies-2027-01.md': '',
  }), null);
  assert.equal(inbox.file.path, 'Praca/Zadania/Skrzynka.md');
  assert.deepEqual(inbox.archives.map((f) => f.path.slice(-10)), ['2026-12.md', '2026-11.md']);
  assert.equal(inbox.received.length, 3);
});

test('znana notatka bez znaczników zgłasza uszkodzenie zamiast zniknąć', async () => {
  const good = await readInbox(vault({ 'Zadania/Skrzynka.md': NOTE }), null);
  const broken = await readInbox(vault({ 'Zadania/Skrzynka.md': 'konflikt' }), good);
  assert.equal(broken.isBroken, true);
});

test('odcisk nie zależy od zegara w notatce, tylko od spraw', async () => {
  const read = async (note) => {
    const inbox = await readInbox(vault({ 'Zadania/Skrzynka.md': note }), null);
    inbox.file.parent = { children: [inbox.file] }; // prawdziwy TFile ma cykl
    return inboxSignature(inbox);
  };
  const minuteLater = NOTE.replace(/czeka [^<]+/g, 'czeka 99 min');
  assert.notEqual(minuteLater, NOTE);
  assert.equal(await read(minuteLater), await read(NOTE));
  assert.notEqual(await read(NOTE.replace('Pasuje Ci czwartek?', 'Pasuje Ci piątek?')), await read(NOTE));
  assert.equal(inboxSignature(null), null);
});
