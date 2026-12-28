'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const f = require('./routine-form');

const job = {
  id: 3, name: 'Skrzynka', enabled: 1, job_type: 'claude', skill_name: 'inbox', arguments: 'sprawdź',
  command: null, cron_expr: '30 8 * * 1-5', run_on_wake: 1, max_retries: 2, discord_notify: 0, telegram_notify: 1,
};

test('rutyna z API → formularz → to samo ciało (bez zmian przy zapisie bez edycji)', () => {
  const out = f.formToPayload(f.jobToForm({ ...job, look: 'mail:teal' }));
  assert.equal(out.ok, true);
  assert.deepEqual(out.payload, {
    name: 'Skrzynka', enabled: 1, job_type: 'claude', cron_expr: '30 8 * * 1-5', run_on_wake: 1,
    max_retries: 2, discord_notify: 0, telegram_notify: 1, skill_name: 'inbox', arguments: 'sprawdź',
    notify_mode: 'always', model: '', limit_policy: 'wait', check_script: '', allowed_tools: '', look: 'mail:teal',
  });
});

test('krok 5: model, tryb powiadomień i polityka limitu w obie strony; domyślne dla skryptu', () => {
  const full = f.formToPayload(f.jobToForm({ ...job, model: 'haiku', notify_mode: 'never', limit_policy: 'skip' }));
  assert.deepEqual([full.payload.model, full.payload.notify_mode, full.payload.limit_policy], ['haiku', 'never', 'skip']);
  const script = f.formToPayload({ ...f.emptyForm(), name: 'Kopia', type: 'script', command: 'backup.mjs' });
  assert.equal(script.payload.notify_mode, 'failure');
  assert.equal(script.payload.model, undefined);
  const fresh = f.formToPayload({ ...f.emptyForm(), name: 'x', instructions: 'y' });
  assert.equal(fresh.payload.notify_mode, 'always');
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

test('komunikaty z makiet: nazwa, skill albo instrukcja, niepełny własny cron', () => {
  const out = f.formToPayload({ ...f.emptyForm(), schedule: { kind: 'custom', cron: '30 8 * *' } });
  assert.deepEqual(out.errors, {
    name: 'Wpisz nazwę rutyny.',
    schedule: 'Ten zapis jest niepełny albo błędny. Wpisz 5 pól, np. `30 8 * * 1-5`.',
    instructions: 'Wybierz skill albo wpisz instrukcję.',
  });
  const ok = f.formToPayload({ ...f.emptyForm(), name: 'x', skill: 'raport', schedule: { kind: 'custom', cron: ' 0 9 1 * MON ' } });
  assert.equal(ok.payload.cron_expr, '0 9 1 * MON');
  const weird = f.formToPayload({ ...f.emptyForm(), name: 'x', skill: 'raport', schedule: { kind: 'custom', cron: '0 9 1 * ;rm' } });
  assert.equal(weird.ok, false);
  const interval = f.formToPayload({ ...f.emptyForm(), name: 'x', skill: 'raport', schedule: { kind: 'interval', minutes: 7 } });
  assert.equal(interval.errors.schedule, 'Wybierz, co ile minut.');
});

test('skrypt sprawdzający (#16): roundtrip, tylko dla skilli, zła ścieżka → błąd przy polu', () => {
  const form = { ...f.jobToForm({ name: 'Skrzynka', job_type: 'claude', arguments: 'sprawdź', cron_expr: '*/15 * * * *', check_script: 'scripts/sprawdz.mjs' }) };
  assert.equal(form.checkScript, 'scripts/sprawdz.mjs');
  assert.equal(f.formToPayload(form).payload.check_script, 'scripts/sprawdz.mjs');
  assert.equal(f.formToPayload({ ...form, checkScript: '  ' }).payload.check_script, '');
  assert.equal(f.formToPayload({ ...form, checkScript: '-e x' }).errors.checkScript, f.MESSAGES.checkScript);
  const script = f.formToPayload({ ...form, type: 'script', command: 'a.mjs', checkScript: '-e' });
  assert.equal(script.ok, true);
  assert.equal('check_script' in script.payload, false);
});

test('„Na sygnał”: zapis bez crona, a błąd niewidocznego harmonogramu nie blokuje „Zapisz”', () => {
  const form = { ...f.emptyForm(), name: 'x', instructions: 'y', schedule: { kind: 'custom', cron: 'zle' } };
  assert.equal(f.formToPayload(form).ok, false);
  const out = f.formToPayload(form, { onSignal: true });
  assert.equal(out.ok, true);
  assert.equal(out.payload.cron_expr, '');
});

test('modelOptions: model spoza listy zostaje widoczny i wybrany', () => {
  assert.deepEqual(f.modelOptions('opus').map((o) => o.value), ['', 'sonnet', 'opus', 'haiku']);
  assert.deepEqual(f.modelOptions('claude-opus-5-6').at(-1), { value: 'claude-opus-5-6', label: 'claude-opus-5-6' });
});

test('dozwolone narzędzia: roundtrip, „Wszystkie” czyści listę, pusta lista to błąd, skrypt bez pola', () => {
  const form = f.jobToForm({ ...job, allowed_tools: 'Read, Bash(git log, *), mcp__asana__*' });
  assert.equal(f.formToPayload(form).payload.allowed_tools, 'Read, Bash(git log, *), mcp__asana__*');
  assert.equal(f.formToPayload({ ...form, allowedTools: null }).payload.allowed_tools, '');
  for (const bad of ['', ' , ', 'read', 'Bash(', '*']) {
    assert.equal(f.formToPayload({ ...form, allowedTools: bad }).errors.allowedTools, f.MESSAGES.allowedTools, bad);
  }
  const script = f.formToPayload({ ...form, type: 'script', command: 'a.mjs', allowedTools: '' });
  assert.equal('allowed_tools' in script.payload, false);
});
