'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { runTitle, runMeta, runDuration, noteFor } = require('./run-text');

test('runTitle: notatka, potem stan, potem błąd', () => {
  assert.equal(runTitle({ status: 'success', result_note: '3 maile do odpowiedzi' }), '3 maile do odpowiedzi');
  assert.equal(runTitle({ status: 'killed' }), 'Zatrzymany ręcznie');
  assert.equal(runTitle({ status: 'failed', error_msg: 'Job not found' }), 'Rutyna już nie istnieje');
  assert.equal(runTitle({ status: 'timeout', error_msg: 'Idle timeout — no output for 300s' }), 'Przerwany po 5 min bez odpowiedzi');
  assert.equal(runTitle({ status: 'killed', error_msg: 'Killed by user' }), 'Zatrzymany ręcznie');
  assert.equal(runTitle({ status: 'killed', error_msg: 'Anulowany przed startem' }), 'Anulowany przed startem');
  assert.equal(runTitle({ status: 'success' }), 'Udany');
});

test('runMeta i runDuration: rutyna, data, czas trwania tylko po końcu', () => {
  const run = { status: 'success', started_at: '2026-12-18T07:30:00.000Z', finished_at: '2026-12-18T07:32:05.000Z' };
  assert.equal(runDuration(run), 125000);
  assert.match(runMeta(run, 'Przegląd skrzynki'), /^Przegląd skrzynki · pt 18\.12, \d+:30 · 2 min 5 s$/);
  assert.equal(runDuration({ status: 'queued' }), null);
  assert.ok(!runMeta({ ...run, status: 'running', finished_at: null }, 'X').includes('min'));
});

test('noteFor: trwający, przerwany, nieudany bez notatki', () => {
  assert.equal(noteFor({ status: 'running' }), 'Pojawi się, gdy przebieg się skończy.');
  assert.equal(noteFor({ status: 'killed' }), 'Przebieg zatrzymany przyciskiem „Przerwij”.');
  assert.equal(noteFor({ status: 'killed', error_msg: 'Przerwany — restart serwera' }), 'Przerwany — restart serwera');
  assert.equal(noteFor({ status: 'failed', error_msg: 'Timeout' }), 'Timeout');
});

test('runTitle: kolejka z powodem (krok 5) pokazuje powód', () => {
  assert.equal(runTitle({ status: 'queued', error_msg: 'Czeka na limit konta do 15:00' }), 'Czeka na limit konta do 15:00');
  assert.equal(runTitle({ status: 'queued' }), 'Czeka w kolejce');
  assert.equal(runTitle({ status: 'skipped', error_msg: 'Pominięty: limit konta do 15:00' }), 'Pominięty: limit konta do 15:00');
});

test('runMeta: zbiorczy wpis pominięć pokazuje okno od–do zamiast czasu trwania', () => {
  const skip = { status: 'skipped', skip_count: 4, queued_at: '2026-12-18T07:15:00.000Z', finished_at: '2026-12-18T08:00:00.000Z' };
  assert.match(runMeta(skip, 'Skrzynka'), /^Skrzynka · pt 18\.12, \d+:15 – \d+:00$/);
  assert.match(runMeta({ ...skip, finished_at: '2026-12-19T08:00:00.000Z' }, 'X'), /^X · pt 18\.12, \d+:15 – sob 19\.12, \d+:00$/);
  assert.match(runMeta({ ...skip, skip_count: 1 }, 'X'), /^X · pt 18\.12, \d+:15$/);
});
