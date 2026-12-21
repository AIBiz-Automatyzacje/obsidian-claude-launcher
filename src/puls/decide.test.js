'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { decisionsFor, decisionTitle, latestByJob } = require('./decide');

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
