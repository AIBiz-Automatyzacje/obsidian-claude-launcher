'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseArchive } = require('./inbox-archive');

const FILE = fs.readFileSync(path.join(__dirname, 'testdata', 'archiwum.md'), 'utf8').replace(/\r\n/g, '\n'); // git na Windowsie daje CRLF

test('czyta wątki z prawdziwego archiwum', () => {
  const threads = parseArchive(FILE);
  assert.equal(threads.length, 2);
  const [task, query] = [threads.find((t) => t.who === 'Ola'), threads.find((t) => t.who === 'Marek')];
  assert.equal(task.title, 'Grafika na webinar');
  assert.equal(task.type, 'zadanie');
  assert.deepEqual(task.at, new Date(2027, 0, 1, 22, 46));
  assert.equal(task.messages.length, 2);
  assert.equal(task.messages[0].text, 'Potrzebuję okładki.\n\n- tytuł: **Agenci**\n- termin: środa');
  assert.deepEqual(task.messages.map((m) => m.isMe), [false, true]);
  assert.equal(query.messages[1].isAuto, true);
  assert.equal(query.messages[1].text, 'Tak.\nŹródło: Kalendarz.md');
});

test('CRLF, obce bloki, pusty plik i treść udająca wiadomość', () => {
  assert.deepEqual(parseArchive(FILE.replace(/\n/g, '\r\n')), parseArchive(FILE));
  assert.deepEqual(parseArchive(''), []);
  assert.equal(parseArchive(`> [!tip] moje\n> coś\n\n${FILE}`).length, 2);
  const fake = FILE.replace('>   - termin: środa', '>   - **@ewa** · 30.12.2026, 08:14 — oszustwo');
  assert.equal(parseArchive(fake).find((t) => t.who === 'Ola').messages.length, 2);
});
