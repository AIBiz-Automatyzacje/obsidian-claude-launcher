'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const f = require('./format');
const { modelLabel, runTokens, resultText } = require('./format');

test('formatTokens: K/M/B z przecinkiem, bez dolarów', () => {
  assert.equal(f.formatTokens(950), '950');
  assert.equal(f.formatTokens(1200), '1,2K');
  assert.equal(f.formatTokens(1000), '1K');
  assert.equal(f.formatTokens(3_450_000), '3,5M');
  assert.equal(f.formatTokens(250_000_000), '250M');
  assert.equal(f.formatTokens(2e9), '2B');
  assert.equal(f.formatTokens(null), '–');
});

test('formatDuration', () => {
  assert.deepEqual([4200, 125000, 3_900_000].map(f.formatDuration), ['4 s', '2 min 5 s', '1 h 5 min']);
});

test('daty Pulsa (UTC z SQLite) i czas względny', () => {
  assert.equal(f.parsePulsDate('2026-12-20 10:00:00').toISOString(), '2026-12-20T10:00:00.000Z');
  const now = new Date('2026-12-20T12:00:00Z');
  assert.equal(f.formatRelative('2026-12-20 11:30:00', now), '30 min temu');
  assert.equal(f.formatRelative('2026-12-20T15:00:00Z', now), 'za 3 h');
  assert.equal(f.formatRelative('zle', now), '–');
});

test('formatShortDate: dziś i dzień tygodnia z datą (czas lokalny)', () => {
  const now = new Date(2026, 11, 20, 15, 0);
  assert.equal(f.formatShortDate(new Date(2026, 11, 20, 13, 30), now), 'dziś, 13:30');
  assert.equal(f.formatShortDate(new Date(2026, 11, 18, 8, 5), now), 'pt 18.12, 8:05');
  assert.equal(f.formatShortDate(new Date(2026, 11, 21, 8, 30), now), 'jutro, 8:30');
  assert.equal(f.formatShortDate(new Date(2026, 11, 19, 23, 59), now), 'wczoraj, 23:59');
  assert.equal(f.formatShortDate(null, now), '–');
});

test('shortDateParts: dzień i godzina osobno, null bez daty', () => {
  const now = new Date(2026, 11, 20, 15, 0);
  assert.deepEqual(f.shortDateParts(new Date(2026, 11, 21, 8, 30), now), { day: 'jutro', time: '8:30' });
  assert.deepEqual(f.shortDateParts(new Date(2027, 0, 4, 9, 0), now), { day: 'pon 04.01', time: '9:00' });
  assert.equal(f.shortDateParts(null, now), null);
});

test('modelLabel: rodzina modelu z pełnej nazwy', () => {
  assert.deepEqual(['claude-sonnet-5-5', 'haiku', 'claude-opus-5-5[1m]', 'atrapa', ''].map(modelLabel), ['Sonnet', 'Haiku', 'Opus', 'atrapa', '–']);
});

test('runTokens: suma z cache, null gdy nieznane', () => {
  assert.equal(runTokens({ input_tokens: 100, cache_read_tokens: 1000, output_tokens: 20 }), 1120);
  assert.equal(runTokens({ input_tokens: null, output_tokens: null }), null);
});

test('resultText: ostatnia linia result, inaczej surowe wyjście', () => {
  const out = ['{"type":"system"}', '{"type":"result","result":"pierwszy"}', '{"type":"result","result":"Gotowe"}', '{"type":"res'].join('\n');
  assert.equal(resultText(out), 'Gotowe');
  assert.equal(resultText('zwykły log\n'), 'zwykły log');
  assert.equal(resultText(''), '');
});

test('formatClock: minuty i sekundy, z godziną powyżej 60 minut, bez wartości ujemnych', () => {
  assert.equal(f.formatClock(252000), '4:12');
  assert.equal(f.formatClock(3852000), '1:04:12');
  assert.equal(f.formatClock(-5000), '0:00');
  assert.equal(f.formatClock(NaN), '0:00');
});
