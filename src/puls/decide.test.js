'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fc = require('fast-check');
const { decisionsFor, decisionTitle, latestByJob, groupRoutines } = require('./decide');

test('decisionsFor: tylko rutyny z niespokojnym ostatnim przebiegiem', () => {
  const jobs = [{ id: 1, name: 'A' }, { id: 2, name: 'B' }, { id: 3, name: 'C' }];
  const runs = [{ job_id: 1, status: 'failed' }, { job_id: 2, status: 'success' }];
  assert.deepEqual(decisionsFor(jobs, runs).map((d) => d.job.name), ['A']);
  assert.deepEqual(decisionsFor([], runs), []);
});

test('decisionsFor: pominięcie, kolejka i trwające ponowienie nie chowają porażki, sukces tak', () => {
  const jobs = [{ id: 1, name: 'A' }, { id: 2, name: 'B' }];
  const runs = [
    { id: 9, job_id: 1, status: 'running' }, { id: 8, job_id: 1, status: 'skipped' }, { id: 7, job_id: 1, status: 'failed' },
    { id: 6, job_id: 2, status: 'success' }, { id: 5, job_id: 2, status: 'failed' },
  ];
  assert.deepEqual(decisionsFor(jobs, runs).map((d) => [d.job.name, d.run.id]), [['A', 7]]);
  assert.equal(latestByJob(runs).get(1).id, 9);
});

test('decisionTitle: notatka, potem błąd, potem opis statusu', () => {
  assert.equal(decisionTitle({ status: 'failed', result_note: 'Brak miejsca na dysku' }), 'Brak miejsca na dysku');
  assert.equal(decisionTitle({ status: 'timeout', error_msg: 'Timeout exceeded' }), 'Przekroczony czas');
  assert.equal(decisionTitle({ status: 'failed' }), 'Ostatni przebieg nieudany');
  assert.equal(decisionTitle({ status: 'attention' }), 'Wymaga uwagi');
});

test('groupRoutines: ponawiana porażka czeka nadal, wyłączona rutyna nie czeka', () => {
  const jobs = [{ id: 1, enabled: 1 }, { id: 2, enabled: 0 }, { id: 3, enabled: 1 }, { id: 4, enabled: 1 }];
  const runs = [
    { id: 9, job_id: 1, status: 'running' }, { id: 8, job_id: 1, status: 'failed' },
    { id: 7, job_id: 2, status: 'failed' }, { id: 6, job_id: 3, status: 'running' },
  ];
  const g = groupRoutines(jobs, runs);
  assert.deepEqual([g.needs, g.running, g.active, g.off].map((x) => x.map((r) => r.job.id)), [[1], [3], [4], [2]]);
  assert.equal(g.needs[0].run.id, 9);
});

test('[Własność] każda rutyna jest w dokładnie jednej grupie', async () => {
  const job = fc.record({ id: fc.integer({ min: 1, max: 8 }), enabled: fc.constantFrom(0, 1) });
  const run = fc.record({ job_id: fc.integer({ min: 1, max: 9 }), status: fc.constantFrom('success', 'failed', 'timeout', 'killed', 'running', 'queued', 'skipped', 'quiet') });
  await fc.assert(fc.property(fc.uniqueArray(job, { selector: (j) => j.id }), fc.array(run), (jobs, runs) => {
    const g = groupRoutines(jobs, runs.map((r, i) => ({ ...r, id: runs.length - i })));
    const ids = [...g.needs, ...g.running, ...g.active, ...g.off].map((r) => r.job.id);
    assert.deepEqual(ids.sort(), jobs.map((j) => j.id).sort());
    assert.ok(g.needs.every((r) => r.job.enabled));
  }));
});
