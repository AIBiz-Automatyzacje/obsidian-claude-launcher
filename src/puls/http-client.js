'use strict';

// Klient API Pulsa. Świadomie moduł `http` z Node, nie `fetch` ani `requestUrl`:
// oba wysyłają nagłówek `Origin: app://obsidian.md`, a guard cross-origin Pulsa odrzuca
// każdą zmianę z obcego Originu kodem 403 (zagrożenie #14 z planu 2.0). Node nie dokłada
// Originu, więc zapisy przechodzą tak jak z curla. Plugin jest tylko na desktop.
//
// Błędy wracają jako obiekt `{ ok: false, kind, status?, message }` zamiast wyjątku —
// ekran ma rozróżnić „Puls nie działa” od „Puls odmówił” bez łapania wyjątków wszędzie.

const http = require('http');

const DEFAULT_TIMEOUT_MS = 8000;

function createPulsClient({ baseUrl, token = null, timeoutMs = DEFAULT_TIMEOUT_MS, httpImpl = http }) {
  const base = new URL(baseUrl);

  function request(method, pathname, body) {
    return new Promise((resolve) => {
      const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
      const headers = { Accept: 'application/json' };
      if (payload) {
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = payload.length;
      }
      if (token) headers.Authorization = `Bearer ${token}`;

      let settled = false;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        resolve(result);
      };

      const req = httpImpl.request({
        // URL trzyma IPv6 w nawiasach, a gniazdo chce sam adres.
        hostname: base.hostname.replace(/^\[|\]$/g, ''),
        port: base.port || 80,
        path: pathname,
        method,
        headers,
        timeout: timeoutMs,
      }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf-8');
          let data = null;
          try { data = text ? JSON.parse(text) : null; } catch { data = text; }
          if (res.statusCode >= 200 && res.statusCode < 300) return finish({ ok: true, status: res.statusCode, data });
          // `message` zamiast `error` wysyła np. odmowa aktualizacji (409) ze starszych wersji Pulsa.
          const message = (data && typeof data === 'object' && (data.error || data.message)) || `HTTP ${res.statusCode}`;
          const kind = res.statusCode === 401 || res.statusCode === 403 ? 'forbidden'
            : res.statusCode === 404 ? 'not_found' : 'http';
          finish({ ok: false, kind, status: res.statusCode, message, data });
        });
        res.on('error', (err) => finish({ ok: false, kind: 'offline', message: err.message }));
      });
      req.on('timeout', () => {
        req.destroy();
        finish({ ok: false, kind: 'timeout', message: `Puls nie odpowiedział w ${Math.round(timeoutMs / 1000)} s` });
      });
      req.on('error', (err) => finish({ ok: false, kind: 'offline', message: err.message }));
      if (payload) req.write(payload);
      req.end();
    });
  }

  return {
    baseUrl: base.origin,
    get: (p) => request('GET', p),
    post: (p, body) => request('POST', p, body),
    put: (p, body) => request('PUT', p, body),
    del: (p) => request('DELETE', p),
  };
}

module.exports = { createPulsClient, DEFAULT_TIMEOUT_MS };
