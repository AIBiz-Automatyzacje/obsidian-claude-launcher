'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fc = require('fast-check');
const { dayLabels, limitRows, limitTone, limitHeadline, tokenCoverage } = require('./usage-model');

test('dayLabels: 14 dni podpisane wszystkie, 30 co piąty i dziś', () => {
  const days = (n) => Array.from({ length: n }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}` }));
  assert.deepEqual(dayLabels(days(3)), ['1', '2', '3']);
  const thirty = dayLabels(days(30));
  assert.deepEqual(thirty.filter(Boolean), ['1', '6', '11', '16', '21', '26', '30']);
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

test('limitTone: czerwony przy zatrzymanym koncie, bursztynowy od 75%', () => {
  assert.equal(limitTone({ percent: 40, full: true }), 'danger');
  assert.equal(limitTone({ percent: 75, full: false }), 'attention');
  assert.equal(limitTone({ percent: 74, full: false }), 'calm');
  assert.equal(limitTone({ percent: null, full: false }), 'calm');
});

test('tokenCoverage: zero ze skryptów jest prawdziwe, zero z nieznanych tokenów nie', () => {
  const script = { job_type: 'script', runs: 9, has_tokens: false };
  const unknown = { job_type: 'claude', runs: 2, has_tokens: false };
  assert.equal(tokenCoverage({ jobs: [script] }).known, true);
  assert.equal(tokenCoverage({ jobs: [script, { ...unknown, has_tokens: true }, unknown] }).known, true);
  const none = tokenCoverage({ jobs: [script, unknown] });
  assert.equal(none.known, false);
  assert.match(none.note, /nie mają zapisanych tokenów/);
});

test('limitHeadline: tylko gdy konto stoi, z porą odnowienia i liczbą czekających', () => {
  const now = new Date(2027, 0, 2, 10, 0);
  const at = (d, h) => new Date(2027, 0, d, h).toISOString();
  const five = { type: 'five_hour', percent: 100, resets_at: at(2, 15) };
  const week = { type: 'seven_day', percent: 61, resets_at: at(4, 8) };
  assert.equal(limitHeadline({ windows: [{ ...five, percent: 40 }, week] }, null, 2, now), null);
  assert.equal(limitHeadline(null, null, 0, now), null);
  assert.deepEqual(limitHeadline({ windows: [five, week] }, { until: at(2, 15) }, 2, now), {
    title: 'Limit 5 godzin jest wyczerpany', sub: 'Odnowi się dziś o 15:00. Do tego czasu 2 rutyny czekają.',
  });
  // Oba okna pełne: konto ruszy dopiero po tym późniejszym.
  assert.deepEqual(limitHeadline({ windows: [five, { ...week, percent: 100 }] }, null, 2, now), {
    title: 'Limit tygodniowy jest wyczerpany', sub: 'Odnowi się pon 04.01 o 8:00.',
  });
  assert.equal(limitHeadline(null, { until: at(2, 15) }, 0, now).title, 'Limit konta jest wyczerpany');
});
