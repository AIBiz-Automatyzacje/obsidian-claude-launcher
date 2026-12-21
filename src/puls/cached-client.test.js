'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createResponseCache, TTL_MS } = require('./cached-client');

function fakeClient(respond = (n) => ({ ok: true, data: n })) {
  let calls = 0;
  const get = async () => respond(++calls);
  return { baseUrl: 'http://x', get, post: async () => ({ ok: true }), put: async () => ({ ok: true }), del: async () => ({ ok: true }) };
}

test('ten sam adres pobierany raz; zapis i upływ czasu odświeżają', async () => {
  let clock = 0;
  const cache = createResponseCache(() => clock);
  const client = cache.wrap(fakeClient());
  assert.equal((await client.get('/a')).data, 1);
  assert.equal((await client.get('/a')).data, 1);
  await client.post('/b');
  assert.equal((await client.get('/a')).data, 2);
  clock = TTL_MS;
  assert.equal((await client.get('/a')).data, 3);
  cache.clear();
  assert.equal((await client.get('/a')).data, 4);
});

test('błąd nie zostaje w pamięci', async () => {
  const client = createResponseCache().wrap(fakeClient((n) => ({ ok: n > 1, data: n })));
  assert.equal((await client.get('/a')).ok, false);
  assert.equal((await client.get('/a')).ok, true);
});
