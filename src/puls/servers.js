'use strict';

// Lista instancji Pulsa w przełączniku: zawsze „Lokalny” (adres z pliku instancji) plus
// serwery dodane przez użytkownika (adres Tailscale). Wpisy z ustawień walidujemy przy
// każdym odczycie — ręcznie edytowany data.json nie może wywrócić karty.

const LOCAL_ID = 'local';

function normalizeServerUrl(raw) {
  let url;
  try {
    url = new URL(String(raw || '').trim());
  } catch {
    return null;
  }
  // Klient mówi zwykłym HTTP (Tailscale szyfruje ruch); https wymagałby innego modułu.
  if (url.protocol !== 'http:' || !url.hostname) return null;
  return url.origin;
}

function defaultPulsSettings() {
  return { servers: [], active: LOCAL_ID };
}

function readPulsSettings(raw) {
  const base = defaultPulsSettings();
  if (!raw || typeof raw !== 'object') return base;
  const servers = Array.isArray(raw.servers) ? raw.servers
    .map((s) => ({
      id: typeof s.id === 'string' && s.id ? s.id : null,
      name: typeof s.name === 'string' && s.name.trim() ? s.name.trim() : 'Serwer',
      url: normalizeServerUrl(s.url),
      token: typeof s.token === 'string' && s.token ? s.token : null,
    }))
    .filter((s) => s.id && s.id !== LOCAL_ID && s.url) : [];
  const active = servers.some((s) => s.id === raw.active) ? raw.active : LOCAL_ID;
  return { servers, active };
}

function buildServerList(pulsSettings, localInstance) {
  return [
    { id: LOCAL_ID, kind: 'local', name: 'Lokalny', baseUrl: localInstance.baseUrl, token: null, installDir: localInstance.installDir },
    ...pulsSettings.servers.map((s) => ({ id: s.id, kind: 'remote', name: s.name, baseUrl: s.url, token: s.token })),
  ];
}

function addServer(pulsSettings, { name, url, token }, makeId = () => `srv-${Date.now().toString(36)}`) {
  const normalized = normalizeServerUrl(url);
  if (!normalized) return { ok: false, error: 'Adres musi zaczynać się od http:// (np. http://100.64.0.5:7777).' };
  const server = { id: makeId(), name: (name || '').trim() || 'Serwer', url: normalized, token: (token || '').trim() || null };
  return { ok: true, server, settings: { ...pulsSettings, servers: [...pulsSettings.servers, server], active: server.id } };
}

function removeServer(pulsSettings, id) {
  const servers = pulsSettings.servers.filter((s) => s.id !== id);
  return { servers, active: pulsSettings.active === id ? LOCAL_ID : pulsSettings.active };
}

module.exports = { LOCAL_ID, normalizeServerUrl, defaultPulsSettings, readPulsSettings, buildServerList, addServer, removeServer };
