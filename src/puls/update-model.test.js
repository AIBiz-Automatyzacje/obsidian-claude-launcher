'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { updateView, updateHeadline, telegramState, canUpdateFromPanel, missingScreenText } = require('./update-model');

const BASE = { can_update: true, message: 'Jest nowa wersja', local_revision: 'a', remote_revision: 'b' };

test('updateView: stary Puls bez auto — „Aktualizuj teraz” i ostrzeżenie o przebiegach', () => {
  const view = updateView(BASE, 2);
  assert.match(view.desc, /po kliknięciu/);
  assert.deepEqual(view.button, { label: 'Aktualizuj teraz' });
  assert.deepEqual(view.notes, ['Restart teraz przerwie 2 trwające przebiegi. Rutyny z opcją „Uruchom po starcie” dokończę po restarcie.']);
});

test('updateView: czekanie na przerwę → notatka i „Zrestartuj teraz”', () => {
  const view = updateView({ ...BASE, auto: { enabled: true, phase: 'waiting', since: null, last_error: '' } }, 1);
  assert.match(view.desc, /sama w przerwie/);
  assert.equal(view.notes[0], 'Czekam na przerwę między przebiegami. Rutyny działają normalnie.');
  assert.match(view.notes[1], /^Restart teraz przerwie 1 trwający przebieg\./);
  assert.deepEqual(view.button, { label: 'Zrestartuj teraz' });
});

test('updateView: restart w toku bez przycisku; rezygnacja i błąd jako notatki', () => {
  assert.equal(updateView({ ...BASE, auto: { enabled: true, phase: 'restarting', last_error: '' } }, 3).button, null);
  const gaveUp = updateView({ ...BASE, auto: { enabled: true, phase: 'gave_up', last_error: 'brak sieci' } }, 0);
  assert.deepEqual(gaveUp.notes, ['Rutyny pracowały bez przerwy przez 10 minut. Spróbuję przy następnym sprawdzeniu.', 'Ostatnia próba: brak sieci']);
});

test('updateView: brak aktualizacji albo brak odpowiedzi → bez przycisku', () => {
  assert.equal(updateView({ ...BASE, can_update: false }, 0).button, null);
  assert.deepEqual(updateView(null, 0).notes, []);
});

test('updateView: instancja testowa → bez przycisku i bez obietnicy aktualizacji', () => {
  const view = updateView({ ...BASE, can_update: false, status: 'disabled' }, 2);
  assert.deepEqual(view, { desc: '', notes: [], button: null });
});

test('updateView: Puls zna kierunek zmiany — notatka tylko, gdy wersja nie jest na pewno nowsza', () => {
  const auto = { enabled: true, phase: 'idle', last_error: '' };
  assert.deepEqual(updateView({ ...BASE, auto, relation: 'ahead' }, 0).notes, []);
  assert.match(updateView({ ...BASE, auto, relation: 'unknown' }, 0).notes[0], /sam jej nie zainstaluję/);
  // Starszy Puls bez pola `relation` instaluje jak dawniej, więc bez notatki.
  assert.deepEqual(updateView({ ...BASE, auto }, 0).notes, []);
});

test('serwer na Linuksie: bez przycisku i bez odsyłania do Ustawień', () => {
  const linux = { autostart: { platform: 'linux' } };
  const mac = { autostart: { platform: 'macos' } };
  assert.equal(canUpdateFromPanel(linux), false);
  assert.equal(canUpdateFromPanel(mac), true);
  assert.equal(canUpdateFromPanel(null), true);

  const view = updateView(BASE, 2, { fromPanel: false });
  assert.equal(view.button, null);
  assert.match(view.notes[0], /nie da się zaktualizować z tego ekranu/);
  assert.deepEqual(updateView({ ...BASE, can_update: false }, 0, { fromPanel: false }).notes, []);

  assert.doesNotMatch(missingScreenText('nie liczy jeszcze użycia', linux), /Ustawieniach/);
  assert.match(missingScreenText('nie liczy jeszcze użycia', mac), /Zaktualizuj go w Ustawieniach/);
});

test('updateHeadline: cisza przy najnowszej wersji, inaczej co się dzieje', () => {
  const head = (update, runs = 0) => updateHeadline(update, updateView(update, runs));
  assert.equal(head({ ...BASE, can_update: false, status: 'current' }), null);
  assert.match(head({ ...BASE, can_update: false, status: 'error', message: 'Brak sieci' }).sub, /Brak sieci/);
  assert.equal(head(BASE).title, 'Nowa wersja jest gotowa');
  assert.match(head({ ...BASE, auto: { enabled: true, phase: 'idle' } }).sub, /sama/);
  assert.equal(head({ ...BASE, auto: { enabled: true, phase: 'restarting' } }).title, 'Wgrywam nową wersję');
});

test('telegramState: działa dopiero z tokenem i czatem', () => {
  assert.equal(telegramState({ masked_token: '••1', chat_id: '5' }), 'ustawiony');
  assert.equal(telegramState({ masked_token: '••1', chat_id: '' }), 'brakuje czatu');
  assert.equal(telegramState({ masked_token: '', chat_id: '5' }), 'brakuje tokenu');
  assert.equal(telegramState({ masked_token: '', chat_id: '' }), 'nie ustawiono');
});
