'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fc = require('fast-check');
const { niceMax, dayLabels, rangeLabel } = require('./usage-model');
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
