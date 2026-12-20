'use strict';

// Teksty przebiegu (tytuł, metadane, notatka) — czyste funkcje, wspólne dla Historii
// i panelu dnia w Harmonogramie.

const { describeStatus } = require('./run-status');
const { formatShortDate, formatDuration, parsePulsDate } = require('./format');

const TITLE_BY_STATUS = {
  running: 'Pracuje…',
  queued: 'Czeka w kolejce',
  killed: 'Zatrzymany ręcznie',
  timeout: 'Przekroczony czas',
};

function runTitle(run) {
  if (run.result_note) return run.result_note;
  // Kolejka z powodem (krok 5: „Czeka na limit konta do 15:00”) mówi więcej niż „Czeka w kolejce”.
  if (run.status === 'queued' && run.error_msg) return run.error_msg;
  if (TITLE_BY_STATUS[run.status]) return TITLE_BY_STATUS[run.status];
  if (run.error_msg) return run.error_msg;
  return describeStatus(run.status).label;
}

function runDuration(run, now = new Date()) {
  const started = parsePulsDate(run.started_at);
  if (!started) return null;
  const finished = parsePulsDate(run.finished_at) || (run.status === 'running' ? now : null);
  return finished ? finished - started : null;
}

function runMeta(run, jobName) {
  const parts = [];
  if (jobName) parts.push(jobName);
  parts.push(formatShortDate(run.started_at || run.queued_at));
  const ms = run.status === 'running' ? null : runDuration(run);
  if (ms !== null) parts.push(formatDuration(ms));
  return parts.join(' · ');
}

function noteFor(run) {
  if (run.status === 'running' || run.status === 'queued') return 'Pojawi się, gdy przebieg się skończy.';
  if (run.status === 'killed') return 'Przebieg zatrzymany przyciskiem „Przerwij”.';
  return run.result_note || run.error_msg || 'Brak notatki — zajrzyj do pełnego wyniku.';
}

module.exports = { runTitle, runMeta, runDuration, noteFor };
