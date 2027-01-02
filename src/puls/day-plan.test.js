'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fc = require('fast-check');

const { dayGroups, dayPreview, dayCounts, dayMark, shiftDay, weekDays, weekLabel, weekRows, nextPlanned, whenLabel } = require('./day-plan');

const run = (status, job_id = 1, id = 1) => ({ id, status, job_id, queued_at: '2027-01-02T08:00:00Z' });
const plan = (job_id, at = '2027-01-02T20:00:00Z') => ({ job_id, name: `R${job_id}`, at });

test('dayGroups: porażka, trwające, zrobione i pominięte osobno', () => {
  const g = dayGroups({ runs: [run('failed'), run('timeout'), run('running'), run('queued'), run('success'), run('quiet'), run('skipped')], planned: [plan(1)] });
  assert.deepEqual([g.failed, g.busy, g.done, g.skipped, g.planned].map((x) => x.length), [2, 2, 2, 1, 1]);
});

test('dayPreview: najpierw problemy, potem trwające i plan, najwyżej trzy wiersze', () => {
  const rows = dayPreview({ runs: [run('success'), run('running'), run('failed')], planned: [plan(2), plan(3)] });
  assert.deepEqual(rows.map((r) => (r.run ? r.run.status : `plan ${r.plan.job_id}`)), ['failed', 'running', 'plan 2']);
});

test('dayPreview: spokojny miniony dzień pokazuje najnowsze zrobione', () => {
  const rows = dayPreview({ runs: [1, 2, 3, 4].map((id) => run('success', 1, id)), planned: [] });
  assert.deepEqual(rows.map((r) => r.run.id), [4, 3, 2]);
});

test('dayCounts: pominięte i czekające to nie przebiegi', () => {
  assert.deepEqual(dayCounts({ runs: [run('failed'), run('success'), run('queued'), run('skipped')], planned: [plan(1)] }), { done: 2, failed: 1, planned: 1 });
});

test('dayMark: porażka wygrywa z sukcesem, trwający to jeszcze plan', () => {
  assert.equal(dayMark([run('failed'), run('success')], []), 'failed');
  assert.equal(dayMark([run('success')], [plan(1)]), 'done');
  assert.equal(dayMark([run('running')], []), 'plan');
  assert.equal(dayMark([run('skipped')], []), '');
  assert.equal(dayMark([], []), '');
});

test('weekLabel: w jednym miesiącu i na przełomie roku', () => {
  assert.equal(weekLabel(weekDays('2026-12-16')), '14–20 grudnia');
  assert.equal(weekLabel(weekDays('2027-01-02')), '28 grudnia – 3 stycznia');
});

test('weekRows: tylko rutyny, które działały albo mają działać', () => {
  const rows = weekRows([{ date: 'a', runs: [run('success', 1)], planned: [] }, { date: 'b', runs: [], planned: [plan(2)] }], [{ id: 1 }, { id: 2 }, { id: 3 }]);
  assert.deepEqual(rows, [{ job: { id: 1 }, marks: ['done', ''] }, { job: { id: 2 }, marks: ['', 'plan'] }]);
});

test('nextPlanned: częsta rutyna zajmuje jeden wiersz dziennie', () => {
  const day = { planned: [plan(7, '2027-01-02T10:00:00Z'), plan(7, '2027-01-02T10:15:00Z'), plan(1)] };
  assert.deepEqual(nextPlanned([day]).map((p) => p.job_id), [7, 1]);
});

test('whenLabel: godzina, odstęp, sygnał', () => {
  assert.equal(whenLabel({ cron_expr: '30 8 * * 1-5' }), '8:30');
  assert.equal(whenLabel({ cron_expr: '*/15 * * * *' }), 'co 15 min');
  assert.equal(whenLabel({ cron_expr: '', webhook_token: 'x' }), 'na sygnał');
  assert.equal(whenLabel({ cron_expr: '' }), 'ręcznie');
});

const key = fc.date({ min: new Date(2020, 0, 1), max: new Date(2035, 0, 1), noInvalidDate: true })
  .map((d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);

test('[Własność] tydzień ma 7 kolejnych dni od poniedziałku i zawiera wybrany dzień', async () => {
  await fc.assert(fc.property(key, (k) => {
    const days = weekDays(k);
    assert.equal(new Set(days).size, 7);
    assert.ok(days.includes(k));
    assert.equal(new Date(`${days[0]}T12:00:00`).getDay(), 1);
    for (const d of days) assert.deepEqual(weekDays(d), days);
  }));
});

test('[Własność] przesunięcie dnia tam i z powrotem wraca do tego samego dnia', async () => {
  await fc.assert(fc.property(key, fc.integer({ min: -400, max: 400 }), (k, n) => {
    assert.equal(shiftDay(shiftDay(k, n), -n), k);
  }));
});

test('[Własność] każdy przebieg dnia jest w dokładnie jednej grupie', async () => {
  const status = fc.constantFrom('success', 'failed', 'timeout', 'killed', 'running', 'queued', 'skipped', 'quiet', 'nieznany');
  await fc.assert(fc.property(fc.array(status), (statuses) => {
    const runs = statuses.map((s, id) => run(s, 1, id));
    const g = dayGroups({ runs, planned: [] });
    const ids = [...g.failed, ...g.attention, ...g.busy, ...g.done, ...g.skipped].map((r) => r.id).sort((a, b) => a - b);
    assert.deepEqual(ids, runs.map((r) => r.id));
  }));
});
