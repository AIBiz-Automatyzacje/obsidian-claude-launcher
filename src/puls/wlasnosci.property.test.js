'use strict';

// [Własność] Harmonogram, formularz rutyny i liczby tokenów na losowych danych.
// fast-check 5: fc.assert zwraca Promise — bez await porażka wypada po końcu testu.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fc = require('fast-check');

const { buildCron, parseCron, describeCron, INTERVAL_MINUTES } = require('./schedule');
const { jobToForm, formToPayload } = require('./routine-form');
const { formatTokens } = require('./format');

const time = fc.record({ h: fc.integer({ min: 0, max: 23 }), m: fc.integer({ min: 0, max: 59 }) });
const spec = fc.oneof(
  fc.constant({ kind: 'manual' }),
  time.map(({ h, m }) => ({ kind: 'daily', time: `${h}:${String(m).padStart(2, '0')}` })),
  time.map(({ h, m }) => ({ kind: 'weekdays', time: `${h}:${String(m).padStart(2, '0')}` })),
  fc.tuple(time, fc.uniqueArray(fc.integer({ min: 0, max: 6 }), { minLength: 1, maxLength: 7 })).map(([{ h, m }, days]) => ({
    kind: 'weekly',
    days,
    time: `${h}:${String(m).padStart(2, '0')}`,
  })),
  fc.constantFrom(...INTERVAL_MINUTES).map((minutes) => ({ kind: 'interval', minutes })),
  fc.integer({ min: 0, max: 59 }).map((minute) => ({ kind: 'hourly', minute })),
);

// Dowolny tekst z „cronowych” kawałków — częściej trafia w gałęzie parsera niż losowy napis.
const field = fc.oneof(
  fc.constantFrom('*', '*/5', '*/7', '1-5', '0,6', '1,3,5', '7', '60', 'x'),
  fc.integer({ min: 0, max: 61 }).map(String),
);
const cronLike = fc.oneof(
  fc.array(field, { minLength: 0, maxLength: 6 }).map((f) => f.join(' ')),
  fc.string({ maxLength: 20 }),
);

test('[Własność] wybór klikami → cron → wybór klikami daje to samo', async () => {
  await fc.assert(
    fc.property(spec, (s) => {
      const cron = buildCron(s);
      assert.notEqual(cron, null);
      const back = parseCron(cron);
      if (s.kind === 'weekly') {
        assert.equal(back.kind, 'weekly');
        assert.deepEqual([...back.days].sort(), [...s.days].sort());
        assert.equal(back.time, s.time);
      } else {
        assert.deepEqual(back, s);
      }
    }),
  );
});

test('[Własność] parseCron nigdy nie przepisuje crona: odbudowa daje równoważny zapis', async () => {
  await fc.assert(
    fc.property(cronLike, (text) => {
      const parsed = parseCron(text);
      const rebuilt = buildCron(parsed);
      if (parsed.kind === 'custom') {
        assert.equal(rebuilt, text.trim());
        return;
      }
      if (parsed.kind === 'manual') {
        assert.equal(text.trim(), '');
        return;
      }
      // Rozpoznany: te same pola liczbowo (np. „08” → „8”, „0,6” w innej kolejności).
      const norm = (c) => c.trim().split(/\s+/).map((f) => f.split(',').map((x) => (/^\d+$/.test(x) ? String(Number(x) % (f.includes(',') ? 7 : 100)) : x)).sort().join(','));
      assert.deepEqual(norm(rebuilt), norm(text));
      assert.deepEqual(parseCron(rebuilt), parsed);
    }),
  );
});

test('[Własność] describeCron zawsze daje zdanie i nie gubi własnego crona', async () => {
  await fc.assert(
    fc.property(cronLike, (text) => {
      const sentence = describeCron(text);
      assert.ok(sentence.length > 0);
      if (parseCron(text).kind === 'custom') assert.ok(sentence.endsWith(text.trim()));
    }),
  );
});

const job = fc.record({
  name: fc.string({ minLength: 1, maxLength: 20 }).filter((n) => n.trim() === n && n !== ''),
  enabled: fc.constantFrom(0, 1),
  job_type: fc.constantFrom('claude', 'script'),
  skill_name: fc.constantFrom('raport', 'inbox'),
  arguments: fc.string({ maxLength: 20 }),
  command: fc.constantFrom('scripts/a.mjs', 'b.js'),
  cron_expr: spec.map(buildCron),
  run_on_wake: fc.constantFrom(0, 1),
  max_retries: fc.integer({ min: 0, max: 5 }),
  discord_notify: fc.constantFrom(0, 1),
  telegram_notify: fc.constantFrom(0, 1),
});

test('[Własność] rutyna z API → formularz → ciało zapisu nie zmienia żadnego pola', async () => {
  await fc.assert(
    fc.property(job, (j) => {
      const result = formToPayload(jobToForm(j));
      assert.equal(result.ok, true, JSON.stringify(result.errors));
      const p = result.payload;
      for (const key of ['name', 'enabled', 'job_type', 'run_on_wake', 'max_retries', 'discord_notify', 'telegram_notify']) {
        assert.equal(p[key], j[key], key);
      }
      assert.deepEqual(parseCron(p.cron_expr), parseCron(j.cron_expr));
      if (j.job_type === 'script') assert.equal(p.command, j.command);
      else assert.deepEqual([p.skill_name, p.arguments], [j.skill_name, j.arguments]);
    }),
  );
});

test('[Własność] formatTokens: krótki zapis, wartość w granicy zaokrąglenia i rosnąca kolejność', async () => {
  const MULT = { K: 1e3, M: 1e6, B: 1e9 };
  const readBack = (s) => {
    const m = /^(\d+(?:,\d)?)([KMB]?)$/.exec(s);
    assert.ok(m, `nieczytelne „${s}”`);
    return Number(m[1].replace(',', '.')) * (MULT[m[2]] || 1);
  };
  await fc.assert(
    fc.property(fc.double({ min: 0, max: 5e12, noNaN: true }), fc.double({ min: 0, max: 5e12, noNaN: true }), (a, b) => {
      const sa = formatTokens(a);
      assert.ok(/^\d{1,3}(,\d)?[KMB]?$/.test(sa) || /B$/.test(sa), sa);
      const back = readBack(sa);
      assert.ok(Math.abs(back - a) <= Math.max(0.5, a * 0.05), `${a} → ${sa}`);
      const [lo, hi] = a <= b ? [a, b] : [b, a];
      assert.ok(readBack(formatTokens(lo)) <= readBack(formatTokens(hi)), `${lo} vs ${hi}`);
    }),
  );
});
