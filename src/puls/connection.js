'use strict';

// Stan połączenia z jedną instancją, bez DOM-u (testowalny w node:test). Widok pyta
// `check()` przy otwarciu, po przełączeniu serwera i co POLL_MS; dostaje gotową fazę:
//   online    — /api/status odpowiedział,
//   offline   — nic nie słucha albo przekroczony czas (ekran „Brak połączenia”),
//   forbidden — Puls odmówił (np. ruch przez Funnel albo brak tokenu),
//   error     — inna odpowiedź; komunikat idzie do ekranu wprost.

const POLL_MS = 10_000;

async function checkServer({ server, client, capabilityCache, now = () => new Date() }) {
  const res = await client.get('/api/status');
  const checkedAt = now().toISOString();
  if (res.ok && res.data && typeof res.data === 'object') {
    return {
      phase: 'online',
      serverId: server.id,
      status: res.data,
      capabilities: capabilityCache.update(server.id, res.data),
      checkedAt,
    };
  }
  const phase = res.kind === 'offline' || res.kind === 'timeout' ? 'offline'
    : res.kind === 'forbidden' ? 'forbidden' : 'error';
  // Nieudane sprawdzenie nie czyści listy możliwości (patrz capabilities.js).
  return { phase, serverId: server.id, message: res.message, capabilities: capabilityCache.get(server.id), checkedAt };
}

module.exports = { POLL_MS, checkServer };
