'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { capabilitiesFromStatus, createCapabilityCache, BASE_CAPABILITIES } = require('./capabilities');

test('Puls 2.0: lista i wersja z /api/status', () => {
  assert.deepEqual(capabilitiesFromStatus({ api_version: 2, capabilities: ['jobs', 'settings.power', 7] }),
    { apiVersion: 2, list: ['jobs', 'settings.power'] });
});

test('Puls 1.x bez pola: zestaw bazowy, bez ustawień 2.0', () => {
  const caps = capabilitiesFromStatus({ uptime: 1 });
  assert.deepEqual(caps, { apiVersion: 1, list: [...BASE_CAPABILITIES] });
  assert.ok(!caps.list.includes('settings.power'));
});

test('cache trzyma ostatnią listę, gdy sprawdzenie nie przyniosło odpowiedzi', () => {
  const cache = createCapabilityCache();
  cache.update('local', { api_version: 2, capabilities: ['settings.power'] });
  assert.ok(cache.has('local', 'settings.power'));
  cache.update('local', null);
  assert.ok(cache.has('local', 'settings.power'));
  assert.equal(cache.get('srv'), null);
});
