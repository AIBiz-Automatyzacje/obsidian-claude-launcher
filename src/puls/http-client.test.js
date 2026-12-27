'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createPulsClient } = require('./http-client');

let server;
let base;
const seen = [];

before(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body });
      if (req.url === '/forbidden') { res.writeHead(403, { 'Content-Type': 'application/json' }); return res.end('{"error":"Dashboard only accessible via Tailscale"}'); }
      if (req.url === '/conflict') { res.writeHead(409, { 'Content-Type': 'application/json' }); return res.end('{"started":false,"message":"Masz najnowszą wersję."}'); }
      if (req.url === '/slow') return; // nigdy nie odpowiada
      if (req.url === '/text') { res.writeHead(500); return res.end('awaria'); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ echo: body ? JSON.parse(body) : null }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.closeAllConnections();
  server.close();
});

// Zagrożenie #14: guard cross-origin Pulsa odrzuca zapisy z obcym Origin. Klient nie
// może go wysyłać — inaczej każdy zapis z Launchera dostaje 403.
test('zapis bez nagłówka Origin, z JSON-em i tokenem w Authorization', async () => {
  const client = createPulsClient({ baseUrl: base, token: 'sekret' });
  const res = await client.put('/api/settings/power', { keep_awake: 'off' });
  assert.deepEqual(res, { ok: true, status: 200, data: { echo: { keep_awake: 'off' } } });
  const last = seen.at(-1);
  assert.equal(last.method, 'PUT');
  assert.equal(last.headers.origin, undefined);
  assert.equal(last.headers.authorization, 'Bearer sekret');
  assert.equal(last.headers['content-type'], 'application/json');
});

test('bez tokenu nie ma nagłówka Authorization', async () => {
  await createPulsClient({ baseUrl: base }).get('/api/status');
  assert.equal(seen.at(-1).headers.authorization, undefined);
});

test('403 → kind forbidden z komunikatem serwera', async () => {
  const res = await createPulsClient({ baseUrl: base }).get('/forbidden');
  assert.equal(res.ok, false);
  assert.equal(res.kind, 'forbidden');
  assert.equal(res.message, 'Dashboard only accessible via Tailscale');
});

test('odmowa z samym polem message → powód zamiast „HTTP 409”', async () => {
  const res = await createPulsClient({ baseUrl: base }).post('/conflict');
  assert.deepEqual([res.ok, res.kind, res.status, res.message], [false, 'http', 409, 'Masz najnowszą wersję.']);
});

test('odpowiedź nie-JSON z błędem → kind http, treść zachowana', async () => {
  const res = await createPulsClient({ baseUrl: base }).get('/text');
  assert.deepEqual([res.ok, res.kind, res.status, res.data], [false, 'http', 500, 'awaria']);
});

test('nic nie słucha → kind offline (bez wyjątku)', async () => {
  const probe = http.createServer();
  await new Promise((r) => probe.listen(0, '127.0.0.1', r));
  const port = probe.address().port;
  await new Promise((r) => probe.close(r));
  const res = await createPulsClient({ baseUrl: `http://127.0.0.1:${port}` }).get('/api/status');
  assert.equal(res.ok, false);
  assert.equal(res.kind, 'offline');
});

test('brak odpowiedzi w czasie → kind timeout', async () => {
  const res = await createPulsClient({ baseUrl: base, timeoutMs: 150 }).get('/slow');
  assert.equal(res.kind, 'timeout');
});
