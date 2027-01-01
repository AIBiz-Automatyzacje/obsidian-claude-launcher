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

const settle = () => new Promise((resolve) => setImmediate(resolve));

test('lista po nawigacji: od razu stara odpowiedź, a świeża przerysowuje ekran tylko po zmianie', async () => {
  let fresh = 0;
  const values = ['a', 'a', 'b'];
  const cache = createResponseCache(Date.now, { onFresh: () => { fresh++; } });
  const client = cache.wrap(fakeClient((n) => ({ ok: true, data: values[n - 1] })));
  await client.get('/api/jobs');
  cache.markStale();
  assert.equal((await client.get('/api/jobs')).data, 'a');
  await settle();
  assert.equal(fresh, 0);
  cache.markStale();
  assert.equal((await client.get('/api/jobs')).data, 'a');
  await settle();
  assert.equal(fresh, 1);
  assert.equal((await client.get('/api/jobs')).data, 'b');
});

test('pojedyncza rutyna i ustawienia po nawigacji czekają na świeże dane', async () => {
  const cache = createResponseCache();
  const client = cache.wrap(fakeClient());
  await client.get('/api/jobs/5');
  await client.get('/api/settings/power');
  cache.markStale();
  assert.equal((await client.get('/api/jobs/5')).data, 3);
  assert.equal((await client.get('/api/settings/power')).data, 4);
});

test('po zapisie odpowiedź z tła sprzed zapisu nie wraca do pamięci; błąd z tła odświeża ekran', async () => {
  let release;
  let fresh = 0;
  let calls = 0;
  const cache = createResponseCache(Date.now, { onFresh: () => { fresh++; } });
  const client = cache.wrap({ ...fakeClient(), get: () => (++calls === 2 ? new Promise((r) => { release = r; }) : Promise.resolve({ ok: calls !== 5, data: calls })) });
  await client.get('/api/jobs');
  cache.markStale();
  await client.get('/api/jobs');
  await client.post('/x');
  assert.equal((await client.get('/api/jobs')).data, 3);
  release({ ok: true, data: 'sprzed zapisu' });
  await settle();
  assert.equal((await client.get('/api/jobs')).data, 3);
  assert.equal(fresh, 0);
  calls = 4;
  cache.markStale();
  await client.get('/api/jobs');
  await settle();
  assert.equal(fresh, 1);
});
