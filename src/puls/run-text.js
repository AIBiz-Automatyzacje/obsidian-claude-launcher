'use strict';

// Teksty przebiegu (tytuł, metadane, notatka) — czyste funkcje, wspólne dla Historii
// i panelu dnia w Harmonogramie.

const { describeStatus } = require('./run-status');
const { formatShortDate, formatDuration, formatTokens, modelLabel, runTokens, parsePulsDate } = require('./format');
const { dayKey, longDayLabel } = require('./calendar');

const TITLE_BY_STATUS = {
  running: 'Pracuje…',
  queued: 'Czeka w kolejce',
  killed: 'Zatrzymany ręcznie',
  timeout: 'Przekroczony czas',
  // Cichy przebieg = rutyna odpowiedziała [[no-update]].
  quiet: 'Nic nowego',
};

// Komunikaty Pulsa po angielsku (kontrakt API i logów) → tekst dla człowieka.
function errorText(message) {
  if (!message) return '';
  const idle = /^Idle timeout — no output for ([\d.]+)s$/.exec(message);
  if (idle) return `Przerwany po ${formatDuration(Number(idle[1]) * 1000).replace(/ min 0 s$/, ' min')} bez odpowiedzi`;
  return { 'Timeout exceeded': 'Przekroczony czas', 'Killed by user': 'Zatrzymany ręcznie', 'Job not found': 'Rutyna już nie istnieje' }[message] || message;
}

function runTitle(run) {
  if (run.result_note) return run.result_note;
  // Kolejka z powodem (krok 5: „Czeka na limit konta do 15:00”) mówi więcej niż „Czeka w kolejce”.
  if (run.status === 'queued' && run.error_msg) return run.error_msg;
  // „Przerwany — restart serwera” i „Anulowany przed startem” to nie „Zatrzymany ręcznie”.
  if ((run.status === 'killed' || run.status === 'timeout') && run.error_msg) return errorText(run.error_msg);
  if (TITLE_BY_STATUS[run.status]) return TITLE_BY_STATUS[run.status];
  if (run.error_msg) return errorText(run.error_msg);
  return describeStatus(run.status).label;
}

function runDuration(run, now = new Date()) {
  const started = parsePulsDate(run.started_at);
  if (!started) return null;
  const finished = parsePulsDate(run.finished_at) || (run.status === 'running' ? now : null);
  return finished ? finished - started : null;
}

// Koniec okna: sama godzina w tym samym dniu, inaczej pełna data (wyłączenie przez noc).
function windowEnd(from, to) {
  const a = parsePulsDate(from);
  const b = parsePulsDate(to);
  if (!b) return '';
  if (a && a.toDateString() === b.toDateString()) return `${b.getHours()}:${String(b.getMinutes()).padStart(2, '0')}`;
  return formatShortDate(b);
}

function runMeta(run, jobName) {
  const parts = [];
  if (jobName) parts.push(jobName);
  // Zbiorczy wpis pominięć (#10): okno od pierwszego do ostatniego pominiętego cyklu.
  if (run.status === 'skipped' && run.skip_count > 1 && run.finished_at) {
    parts.push(`${formatShortDate(run.queued_at)} – ${windowEnd(run.queued_at, run.finished_at)}`);
    return parts.join(' · ');
  }
  parts.push(formatShortDate(run.started_at || run.queued_at));
  const ms = run.status === 'running' ? null : runDuration(run);
  if (ms !== null) parts.push(formatDuration(ms));
  return parts.join(' · ');
}

function noteFor(run) {
  if (run.status === 'running' || run.status === 'queued') return 'Pojawi się, gdy przebieg się skończy.';
  if (run.status === 'killed' && run.error_msg && run.error_msg !== 'Killed by user') return run.error_msg;
  if (run.status === 'killed') return 'Przebieg zatrzymany przyciskiem „Przerwij”.';
  return run.result_note || errorText(run.error_msg) || 'Brak notatki — zajrzyj do pełnego wyniku.';
}

// Jedna linia pod notatką: „2 min 5 s, Sonnet, 340K tokenów”. Nieznane wartości pomijamy.
function runFacts(run) {
  const ms = run.status === 'running' ? null : runDuration(run);
  const tokens = runTokens(run);
  return [
    ms === null ? '' : formatDuration(ms),
    run.model ? modelLabel(run.model) : '',
    tokens === null || run.status === 'running' ? '' : `${formatTokens(tokens)} tokenów`,
  ].filter(Boolean).join(', ');
}

// Historia dzieli przebiegi na dni (Figma M7). Grupy w kolejności pierwszego wystąpienia,
// więc lista od najnowszych daje dni od najnowszego.
function groupByDay(runs, now = new Date()) {
  const yesterday = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const groups = new Map();
  for (const run of runs) {
    const at = parsePulsDate(run.started_at || run.queued_at);
    const key = at ? dayKey(at) : '';
    if (!groups.has(key)) {
      const label = !key ? 'Bez daty' : key === dayKey(now) ? 'Dziś' : key === yesterday ? 'Wczoraj' : longDayLabel(key);
      groups.set(key, { label, runs: [] });
    }
    groups.get(key).runs.push(run);
  }
  return [...groups.values()];
}

module.exports = { groupByDay, errorText, runTitle, runMeta, runDuration, runFacts, noteFor };
