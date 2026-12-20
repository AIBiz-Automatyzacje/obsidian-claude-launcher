'use strict';

// Negocjacja możliwości (ustalenie 9 z planu): Puls 2.0 zwraca `capabilities[]` w
// /api/status, Puls 1.x nie zwraca nic i dostaje zestaw bazowy. Przy ponownym
// sprawdzaniu trzymamy ostatnią znaną listę do czasu nowej odpowiedzi — OpenBot czyścił ją
// wcześniej i przy wolnym serwerze pokazywał fałszywe „nieobsługiwane”.

const BASE_CAPABILITIES = Object.freeze([
  'jobs', 'jobs.script', 'runs', 'runs.kill', 'skills',
  'settings.notifications', 'settings.concurrency', 'update', 'inbox.members',
]);

function capabilitiesFromStatus(status) {
  if (status && Array.isArray(status.capabilities)) {
    return { apiVersion: Number(status.api_version) || 1, list: status.capabilities.filter((c) => typeof c === 'string') };
  }
  return { apiVersion: 1, list: [...BASE_CAPABILITIES] };
}

function createCapabilityCache() {
  const known = new Map();
  return {
    // Odpowiedź z /api/status nadpisuje; brak odpowiedzi (null) zostawia ostatnią listę.
    update(serverId, status) {
      if (status) known.set(serverId, capabilitiesFromStatus(status));
      return known.get(serverId) || null;
    },
    get: (serverId) => known.get(serverId) || null,
    has(serverId, name) {
      const entry = known.get(serverId);
      return Boolean(entry && entry.list.includes(name));
    },
  };
}

module.exports = { BASE_CAPABILITIES, capabilitiesFromStatus, createCapabilityCache };
