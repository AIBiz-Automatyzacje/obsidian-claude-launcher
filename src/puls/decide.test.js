'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { decisionsFor, decisionTitle } = require('./decide');

test('decisionsFor: tylko rutyny z niespokojnym ostatnim przebiegiem', () => {
  const jobs = [{ id: 1, name: 'A' }, { id: 2, name: 'B' }, { id: 3, name: 'C' }];
  const runs = [{ job_id: 1, status: 'failed' }, { job_id: 2, status: 'success' }];
  assert.deepEqual(decisionsFor(jobs, runs).map((d) => d.job.name), ['A']);
  assert.deepEqual(decisionsFor([], runs), []);
});

test('decisionTitle: notatka, potem błąd, potem opis statusu', () => {
  assert.equal(decisionTitle({ status: 'failed', result_note: 'Brak miejsca na dysku' }), 'Brak miejsca na dysku');
  assert.equal(decisionTitle({ status: 'timeout', error_msg: 'Timeout exceeded' }), 'Timeout exceeded');
  assert.equal(decisionTitle({ status: 'failed' }), 'Ostatni przebieg nieudany');
  assert.equal(decisionTitle({ status: 'attention' }), 'Wymaga uwagi');
});
