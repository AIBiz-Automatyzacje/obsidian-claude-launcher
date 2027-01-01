'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readInbox, isInboxPath } = require('./inbox-source');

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

test('znajduje notatkę także w podfolderze vaulta i bierze najnowsze archiwum', async () => {
  const inbox = await readInbox(vault({
    'Praca/Zadania/Skrzynka.md': NOTE,
    'Praca/Zasoby/inbox-archive/2026-11.md': '',
    'Praca/Zasoby/inbox-archive/2026-12.md': '',
    'Praca/Zasoby/inbox-archive/auto-replies-2027-01.md': '',
  }), null);
  assert.equal(inbox.file.path, 'Praca/Zadania/Skrzynka.md');
  assert.equal(inbox.archive.path, 'Praca/Zasoby/inbox-archive/2026-12.md');
  assert.equal(inbox.received.length, 3);
});

test('znana notatka bez znaczników zgłasza uszkodzenie zamiast zniknąć', async () => {
  const good = await readInbox(vault({ 'Zadania/Skrzynka.md': NOTE }), null);
  const broken = await readInbox(vault({ 'Zadania/Skrzynka.md': 'konflikt' }), good);
  assert.equal(broken.isBroken, true);
});
