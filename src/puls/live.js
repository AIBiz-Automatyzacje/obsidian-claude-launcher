'use strict';

// Odświeżanie na żywo, część bez DOM-u: kiedy pytać Pulsa i czy coś się zmieniło.
// Lista, Historia, Użycie i Harmonogram mają same pokazać koniec przebiegu — wcześniej
// zmieniała się tylko kropka stanu, a wynik testu wymagał przejścia na inny ekran i z powrotem.

const { POLL_MS } = require('./connection');

// Gdy coś pracuje albo czeka, użytkownik patrzy na wynik — pytamy częściej.
const POLL_ACTIVE_MS = 3000;

// Pure: odcisk stanu, po którego zmianie ekran pobiera dane od nowa.
function statusSignature(status) {
  if (!status) return '';
  const running = (status.current_runs || []).map((r) => r.id);
  return JSON.stringify([running, status.queue_length, status.today_success, status.today_failed, status.total_jobs, status.enabled_jobs]);
}

function isBusy(status) {
  return Boolean(status && ((status.current_runs || []).length || status.queue_length > 0));
}

// Pure: czy pora na kolejne sprawdzenie. Schowana karta nie pyta wcale.
function shouldPoll({ status, sinceLastMs, isVisible }) {
  if (!isVisible) return false;
  return sinceLastMs >= (isBusy(status) ? POLL_ACTIVE_MS : POLL_MS) - 200; // luz na nierówny timer
}

module.exports = { POLL_ACTIVE_MS, statusSignature, isBusy, shouldPoll };
