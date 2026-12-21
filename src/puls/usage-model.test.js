'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fc = require('fast-check');
const { niceMax, dayLabels, rangeLabel, limitRows } = require('./usage-model');
const { MONTHS_GENITIVE } = require('./calendar');

test('niceMax: okrągłe wartości osi', () => {
  assert.deepEqual([0, 7, 1_200_000, 2_000_000, 2_000_001, 13.5].map(niceMax), [1, 10, 2_000_000, 2_000_000, 5_000_000, 20]);
});

test('niceMax [Własność]: ≥ max i mniej niż 5 × max (wykres nie jest płaski)', async () => {
  await fc.assert(fc.property(fc.double({ min: 1, max: 1e12, noNaN: true }), (max) => {
    const nice = niceMax(max);
    assert.ok(nice >= max);
    assert.ok(nice < 5 * max + 1e-9);
  }));
});

test('dayLabels: 14 dni podpisane wszystkie, 30 co piąty i dziś', () => {
  const days = (n) => Array.from({ length: n }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}` }));
  assert.deepEqual(dayLabels(days(3)), ['1', '2', '3']);
  const thirty = dayLabels(days(30));
  assert.deepEqual(thirty.filter(Boolean), ['1', '6', '11', '16', '21', '26', '30']);
});

test('rangeLabel: jeden miesiąc i przełom', () => {
  assert.equal(rangeLabel('2026-12-07', '2026-12-20', MONTHS_GENITIVE), '7–20 grudnia');
  assert.equal(rangeLabel('2026-11-25', '2026-12-08', MONTHS_GENITIVE), '25 listopada – 8 grudnia');
});

test('limitRows: kolejność okien, procent nieznany, pełne okno, wstrzymanie', () => {
  const now = new Date('2026-12-20T12:00:00.000Z');
  const { rows, readAt, hold } = limitRows({
    read_at: '2026-12-20T11:50:00.000Z',
    windows: [
      { type: 'nowe_okno', status: 'allowed', percent: null, resets_at: null },
      { type: 'seven_day', status: 'allowed', percent: 31, resets_at: '2026-12-23T09:00:00.000Z' },
      { type: 'five_hour', status: 'rejected', percent: 100, resets_at: '2026-12-20T14:00:00.000Z' },
    ],
  }, { since: '2026-12-20T11:40:00.000Z', until: '2026-12-20T14:00:00.000Z' }, now);
  assert.deepEqual(rows.map((r) => r.label), ['Okno 5 godzin', 'Tydzień', 'nowe_okno']);
  assert.deepEqual(rows.map((r) => r.percent), [100, 31, null]);
  assert.deepEqual(rows.map((r) => r.full), [true, false, false]);
  assert.match(rows[0].note, /^Reset dziś, \d+:00$/);
  assert.equal(rows[2].note, '');
  assert.match(readAt, /^odczyt dziś, \d+:50$/);
  assert.match(hold, /^Rutyny czekają na reset limitu do dziś, \d+:00$/);
});

test('limitRows: okno po resecie nie straszy starym procentem', () => {
  const { rows, hold } = limitRows({ read_at: null, windows: [{ type: 'five_hour', status: 'rejected', percent: 100, resets_at: '2026-12-20T14:00:00.000Z' }] },
    { until: '2026-12-20T14:00:00.000Z' }, new Date('2026-12-20T14:00:01.000Z'));
  assert.deepEqual([rows[0].percent, rows[0].full, hold], [null, false, '']);
  assert.match(rows[0].note, /Zresetowany/);
});

test('limitRows: brak odczytu (Puls sprzed kroku 5) = pusto', () => {
  assert.deepEqual(limitRows(null, null), { rows: [], readAt: '', hold: '' });
  assert.deepEqual(limitRows(undefined, undefined).rows, []);
});

test('limitRows [Własność]: procent zawsze null albo całkowity 0–100', async () => {
  const win = fc.record({ type: fc.string(), status: fc.constantFrom('allowed', 'allowed_warning', 'rejected'), percent: fc.oneof(fc.constant(null), fc.double(), fc.integer()), resets_at: fc.constant(null) });
  await fc.assert(fc.property(fc.array(win, { maxLength: 6 }), (windows) => {
    const { rows } = limitRows({ read_at: null, windows }, null);
    assert.equal(rows.length, windows.length);
    for (const r of rows) assert.ok(r.percent === null || (Number.isInteger(r.percent) && r.percent >= 0 && r.percent <= 100));
  }));
});
