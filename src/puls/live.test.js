'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { statusSignature, shouldPoll } = require('./live');

const base = { uptime: 10, current_runs: [], queue_length: 0, today_success: 3, today_failed: 0, total_jobs: 2, enabled_jobs: 2 };

test('statusSignature: sam upływ czasu nic nie zmienia, start i koniec przebiegu tak', () => {
  assert.equal(statusSignature({ ...base, uptime: 99 }), statusSignature(base));
  assert.notEqual(statusSignature({ ...base, current_runs: [{ id: 7 }] }), statusSignature(base));
  assert.notEqual(statusSignature({ ...base, today_failed: 1 }), statusSignature(base));
  assert.equal(statusSignature(null), '');
});

test('shouldPoll: co 10 s w spoczynku, co 3 s w trakcie pracy, nigdy przy schowanej karcie', () => {
  const busy = { ...base, queue_length: 1 };
  assert.equal(shouldPoll({ status: base, sinceLastMs: 3000, isVisible: true }), false);
  assert.equal(shouldPoll({ status: base, sinceLastMs: 10_000, isVisible: true }), true);
  assert.equal(shouldPoll({ status: busy, sinceLastMs: 3000, isVisible: true }), true);
  assert.equal(shouldPoll({ status: busy, sinceLastMs: 60_000, isVisible: false }), false);
});
