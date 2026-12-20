'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const f = require('./routine-form');

const job = {
  id: 3, name: 'Skrzynka', enabled: 1, job_type: 'claude', skill_name: 'inbox', arguments: 'sprawdź',
  command: null, cron_expr: '30 8 * * 1-5', run_on_wake: 1, max_retries: 2, discord_notify: 0, telegram_notify: 1,
};

test('rutyna z API → formularz → to samo ciało (bez zmian przy zapisie bez edycji)', () => {
  const out = f.formToPayload(f.jobToForm(job));
  assert.equal(out.ok, true);
  assert.deepEqual(out.payload, {
    name: 'Skrzynka', enabled: 1, job_type: 'claude', cron_expr: '30 8 * * 1-5', run_on_wake: 1,
    max_retries: 2, discord_notify: 0, telegram_notify: 1, skill_name: 'inbox', arguments: 'sprawdź',
  });
});

test('własny cron przechodzi nietknięty', () => {
  const out = f.formToPayload(f.jobToForm({ ...job, cron_expr: '0 9 1 * *' }));
  assert.equal(out.payload.cron_expr, '0 9 1 * *');
});

test('walidacja: nazwa, harmonogram, skill/instrukcja, komenda skryptu, ponowienia', () => {
  const bad = f.formToPayload({ ...f.emptyForm(), schedule: { kind: 'daily', time: '99:00' }, maxRetries: 9 });
  assert.deepEqual(Object.keys(bad.errors).sort(), ['instructions', 'maxRetries', 'name', 'schedule']);
  const script = f.formToPayload({ ...f.emptyForm(), name: 'x', type: 'script' });
  assert.deepEqual(Object.keys(script.errors), ['command']);
});

test('nowa rutyna: domyślna polityka zaległych z harmonogramu', () => {
  const often = f.formToPayload({ ...f.emptyForm(), name: 'x', instructions: 'y', schedule: { kind: 'interval', minutes: 15 } });
  assert.equal(often.payload.run_on_wake, 0);
  const daily = f.formToPayload({ ...f.emptyForm(), name: 'x', instructions: 'y' });
  assert.equal(daily.payload.run_on_wake, 1);
  const forced = f.formToPayload({ ...f.emptyForm(), name: 'x', instructions: 'y', schedule: { kind: 'interval', minutes: 15 }, runOnWake: true });
  assert.equal(forced.payload.run_on_wake, 1);
});

test('skrypt: komenda zamiast skilla i instrukcji', () => {
  const out = f.formToPayload({ ...f.emptyForm(), name: 'kopia', type: 'script', command: ' backup.mjs ', skill: 'x' });
  assert.deepEqual([out.payload.job_type, out.payload.command, out.payload.skill_name, out.payload.arguments], ['script', 'backup.mjs', '', '']);
});
