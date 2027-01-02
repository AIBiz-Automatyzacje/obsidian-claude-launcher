'use strict';

// Statusy przebiegów Pulsa → wygląd z makiet v3. „Spokojne” statusy to ikona + tekst bez
// tła; tylko Nieudany i Wymaga uwagi dostają pigułkę, żeby wzrok trafiał w problemy.

const STATUS = {
  success: { label: 'Udany', icon: 'ok', tone: 'calm' },
  failed: { label: 'Nieudany', icon: 'error', tone: 'danger' },
  timeout: { label: 'Nieudany', icon: 'error', tone: 'danger', detail: 'przekroczony czas' },
  killed: { label: 'Przerwany', icon: 'resumed', tone: 'calm' },
  running: { label: 'Pracuje', icon: 'puls', tone: 'calm' },
  queued: { label: 'Czeka', icon: 'clock', tone: 'calm' },
  // Statusy z kroku 5 (ciche rutyny, pominięcia, uwaga) — starszy Puls ich nie wysyła.
  quiet: { label: 'Cichy', icon: 'quiet', tone: 'calm' },
  skipped: { label: 'Pominięty', icon: 'skipped', tone: 'calm' },
  attention: { label: 'Wymaga uwagi', icon: 'attention', tone: 'attention' },
};

function describeStatus(status) {
  return STATUS[status] || { label: String(status || 'nieznany'), icon: 'clock', tone: 'calm' };
}

// Znak stanu dostaje tylko przebieg, który się nie udał, trwa albo czeka. Przy każdym
// udanym byłby szumem.
function hasStatusIcon(run) {
  return run.status === 'running' || run.status === 'queued' || describeStatus(run.status).tone !== 'calm';
}

module.exports = { STATUS, describeStatus, hasStatusIcon };
