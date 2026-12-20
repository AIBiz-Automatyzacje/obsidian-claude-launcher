'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { checkServer } = require('./connection');
const { createCapabilityCache } = require('./capabilities');

const now = () => new Date('2026-12-20T12:00:00Z');
const server = { id: 'local' };
const client = (res) => ({ get: async () => res });

test('online: status i możliwości', async () => {
  const cache = createCapabilityCache();
  const out = await checkServer({ server, now, capabilityCache: cache, client: client({ ok: true, data: { api_version: 2, capabilities: ['jobs'] } }) });
  assert.equal(out.phase, 'online');
  assert.deepEqual(out.capabilities, { apiVersion: 2, list: ['jobs'] });
});

test('offline/timeout/forbidden/inne → fazy, możliwości z poprzedniego razu zostają', async () => {
  const cache = createCapabilityCache();
  cache.update('local', { api_version: 2, capabilities: ['jobs'] });
  const phases = [];
  for (const kind of ['offline', 'timeout', 'forbidden', 'http']) {
    const out = await checkServer({ server, now, capabilityCache: cache, client: client({ ok: false, kind, message: 'x' }) });
    phases.push(out.phase);
    assert.deepEqual(out.capabilities, { apiVersion: 2, list: ['jobs'] });
  }
  assert.deepEqual(phases, ['offline', 'offline', 'forbidden', 'error']);
});
