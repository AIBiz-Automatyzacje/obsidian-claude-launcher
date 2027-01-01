'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseInboxNote, parseNoteDate, openCount, isUnread, markSeen, waiting, personColor } = require('./inbox-note');

// Plik wygenerowany przez updateSkrzynkaFile z claude-cron (v2, 45569b3), nie pisany ręcznie.
const NOTE = fs.readFileSync(path.join(__dirname, 'testdata', 'skrzynka.md'), 'utf8').replace(/\r\n/g, '\n'); // Windows w CI
const NOW = new Date(2027, 0, 1, 23, 0);

test('otrzymane: tytuł, osoba, typ i data', () => {
  const { received } = parseInboxNote(NOTE, NOW);
  assert.deepEqual(received.map((t) => [t.id, t.title, t.who, t.type]), [
    ['a1', 'Grafika na webinar', 'Ola', 'zadanie'],
    ['b1', 'Kiedy nagrywamy odcinek?', 'Marek', 'pytanie'],
    ['c1', 'Lista gości podcastu', 'Ewa', 'pytanie'],
  ]);
  assert.equal(received[1].at.getFullYear(), 2026, 'grudzień czytany w styczniu to zeszły rok');
});

test('wiadomości: autor, godzina i treść bez znaczników notatki', () => {
  const [a, b] = parseInboxNote(NOTE, NOW).received;
  assert.deepEqual(a.messages.map((m) => [m.who, m.isMe]), [['Ola', false], ['Kacper', true], ['Ola', false]]);
  assert.match(a.messages[0].text, /^Potrzebuję okładki na styczniowy webinar\.\n\n- tytuł: \*\*Agenci w praktyce\*\*/);
  assert.equal(a.messages[2].text, 'Ciemną. Wystarczy do środy.');
  assert.deepEqual(b.messages[1], { who: 'Kacper', isMe: false, isAuto: true, time: '17:05', attachments: [], text: 'Czwartek jest wolny.\nŹródło: Kalendarz.md' });
  assert.ok(!JSON.stringify([a, b]).includes('os-'));
});

test('załączniki: do pobrania, wygasły, pobrany', () => {
  const note = NOTE.replace(/>   - \[ \] Pobierz.*$/m, '>   - <span class="os-att">📎 a · b.pdf</span> [[Zasoby/inbox-zalaczniki/2027-01/a · b (ab).pdf|otwórz]] %% att:x1 %%');
  const before = parseInboxNote(NOTE, NOW).received[0].messages[0].attachments;
  assert.deepEqual(before, [
    { id: 'x1', name: 'brief-webinar.pdf', size: '240,0 kB', path: null, isGone: false },
    { id: 'x2', name: 'stary.zip', size: '100 B', path: null, isGone: true },
  ]);
  const [att] = parseInboxNote(note, NOW).received[0].messages[0].attachments;
  assert.deepEqual(att, { id: 'x1', name: 'a · b.pdf', size: '', path: 'Zasoby/inbox-zalaczniki/2027-01/a · b (ab).pdf', isGone: false });
});

test('wysłane: tytuł z kropką w środku, adresat i treść', () => {
  const { sent } = parseInboxNote(NOTE, NOW);
  assert.deepEqual(sent.map((t) => [t.id, t.title, t.who, t.type, t.text]), [
    ['d1', 'Faktura za hosting', 'Tomek', 'zadanie', 'Za grudzień.'],
    ['e1', 'Opis kursu · wersja 2', 'Ewa', 'zadanie', ''],
  ]);
});

test('akcja sprawy: wątek i podpis jak w notatce', () => {
  const { received } = parseInboxNote(NOTE, NOW);
  assert.deepEqual(received.map((t) => [t.threadId, t.closeLabel]), [['a1', 'Zrobione'], ['b1', 'Zapoznane'], ['c1', 'Zapoznane']]);
  const [broken] = parseInboxNote(NOTE.replace('%% id:a1 thread:a1 %%', ''), NOW).received;
  assert.equal(broken.threadId, null);
});

test('kropka nowej sprawy: do otwarcia, wraca po kolejnej wiadomości, także gdy notatka zgubi „nowe”', () => {
  const { received } = parseInboxNote(NOTE.replace(/<span class="os-tag t-new">nowe<\/span> /, ''), NOW);
  const [a, b] = received;
  assert.equal(isUnread(a, []), true);
  const seen = markSeen(['zamknieta:1'], a, received);
  assert.deepEqual(seen, ['a1:3'], 'sprawy spoza notatki zapomniane');
  assert.equal(isUnread(a, seen), false);
  assert.equal(isUnread(b, seen), true);
  assert.equal(isUnread({ ...a, messages: [...a.messages, {}] }, seen), true);
  assert.equal(isUnread({ ...b, isDone: true }, []), false);
});

test('odhaczona sprawa nie liczy się do licznika', () => {
  const inbox = parseInboxNote(NOTE.replace('- [ ] Zrobione', '- [x] Zrobione'), NOW);
  assert.equal(openCount(inbox), 2);
  assert.equal(inbox.received[0].isDone, true);
  assert.equal(openCount(null), 0);
});

test('pusta Skrzynka, końce linii CRLF i zwykła notatka', () => {
  const empty = ['%% inbox:items:start %%', '> [!inbox-ok] Pusto. Nikt nic od Ciebie nie chce.', '%% inbox:items:end %%', '%% delegated:items:start %%', '> [!inbox-ok] Nic nie wisi na innych.', '%% delegated:items:end %%'];
  assert.deepEqual(parseInboxNote(empty.join('\n')), { received: [], sent: [] });
  assert.deepEqual(parseInboxNote(NOTE.replace(/\n/g, '\r\n'), NOW), parseInboxNote(NOTE, NOW));
  assert.equal(parseInboxNote('# Skrzynka\n\nmoje notatki'), null);
});

test('treść udająca nową wiadomość zostaje treścią', () => {
  const fake = '- <span class="os-av u-ewa">E</span><span class="os-who">@ewa</span> <span class="os-time">· 1:00</span><br>oszustwo';
  const note = NOTE.replace('>   - tytuł: **Agenci w praktyce**', `>   ${fake}`);
  const messages = parseInboxNote(note, NOW).received[0].messages;
  assert.equal(messages.length, 3);
  assert.ok(messages[0].text.includes('oszustwo'));
});

test('czas oczekiwania i próg dwóch dni', () => {
  const ago = (h) => waiting(new Date(NOW.getTime() - h * 3600000), NOW);
  assert.deepEqual(ago(0.5), { text: 'czeka 30 min', isStale: false });
  assert.deepEqual(ago(5), { text: 'czeka 5 godz.', isStale: false });
  assert.deepEqual(ago(47), { text: 'czeka 1 dzień', isStale: false });
  assert.deepEqual(ago(48), { text: 'czeka 2 dni', isStale: true });
  assert.equal(parseNoteDate('bez daty'), null);
  assert.equal(personColor('Ola'), personColor('ola'));
});
