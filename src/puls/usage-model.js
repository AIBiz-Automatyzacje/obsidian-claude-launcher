'use strict';

// Liczby ekranu Użycie (Figma 3): skala osi wykresu, etykiety dni i limity konta. Czyste funkcje.

const { parsePulsDate, formatShortDate } = require('./format');

// Najmniejsza „okrągła” wartość ≥ max (1, 2, 5 × 10^n), żeby oś miała czytelne podziałki
// (2 M, 1 M, 0 jak w makiecie). Pusty wykres dostaje skalę 1, nie 0 (dzielenie przez 0).
function niceMax(max) {
  const v = Number(max);
  if (!Number.isFinite(v) || v <= 0) return 1;
  const exp = 10 ** Math.floor(Math.log10(v));
  for (const step of [1, 2, 5, 10]) {
    if (step * exp >= v) return step * exp;
  }
  return 10 * exp;
}

// Co który dzień podpisać: przy 30 słupkach podpis pod każdym się nie mieści.
function labelEvery(count) {
  if (count <= 14) return 1;
  if (count <= 31) return 5;
  return 10;
}

function dayLabels(daily) {
  const every = labelEvery(daily.length);
  return daily.map((d, i) => {
    const day = Number(String(d.date).slice(8, 10));
    // Ostatni (dziś) podpisany zawsze — tam patrzy się najpierw.
    return i % every === 0 || i === daily.length - 1 ? String(day) : '';
  });
}

// „7–20 grudnia”, „25 listopada – 8 grudnia” — podpis wykresu.
function rangeLabel(from, to, monthsGenitive) {
  const [, fm, fd] = from.split('-').map(Number);
  const [, tm, td] = to.split('-').map(Number);
  if (fm === tm) return `${fd}–${td} ${monthsGenitive[tm - 1]}`;
  return `${fd} ${monthsGenitive[fm - 1]} – ${td} ${monthsGenitive[tm - 1]}`;
}

// Okna limitu konta z Pulsa (rate_limit_event CLI). Nieznany typ zostaje nazwą techniczną,
// żeby nowe okno od Anthropic było widać od razu, a nie znikało.
const WINDOW_LABELS = {
  five_hour: 'Okno 5 godzin',
  seven_day: 'Tydzień',
  seven_day_opus: 'Tydzień, Opus',
  seven_day_sonnet: 'Tydzień, Sonnet',
};
const WINDOW_ORDER = Object.keys(WINDOW_LABELS);

function windowLabel(type) {
  return WINDOW_LABELS[type] || String(type);
}

function resetNote(resetsAt, now) {
  const d = parsePulsDate(resetsAt);
  if (!d) return '';
  return `Reset ${formatShortDate(d, now)}`;
}

// { read_at, windows:[{type,status,percent,resets_at}] } + wstrzymanie → wiersze karty.
// Procent nieznany = null (pasek bez wypełnienia, „–”), nie 0: 0 % kłamałoby, że okno puste.
function limitRows(limits, hold, now = new Date()) {
  const windows = limits && Array.isArray(limits.windows) ? limits.windows : [];
  const rank = (t) => { const i = WINDOW_ORDER.indexOf(t); return i === -1 ? WINDOW_ORDER.length : i; };
  const rows = [...windows]
    .sort((a, b) => rank(a.type) - rank(b.type) || String(a.type).localeCompare(String(b.type)))
    .map((w) => {
      // Odczyt pochodzi z ostatniego przebiegu. Po resecie stary procent (i czerwony pasek)
      // kłamałby, że konto wciąż stoi — pokazujemy brak danych do następnego przebiegu.
      const reset = parsePulsDate(w.resets_at);
      if (reset && reset <= now) return { type: w.type, label: windowLabel(w.type), percent: null, full: false, note: 'Zresetowany. Nowy odczyt po następnym przebiegu.' };
      const n = Number(w.percent);
      const percent = w.percent === null || w.percent === undefined || !Number.isFinite(n) ? null : Math.max(0, Math.min(100, Math.round(n)));
      return { type: w.type, label: windowLabel(w.type), percent, full: w.status === 'rejected' || percent === 100, note: resetNote(w.resets_at, now) };
    });
  const until = hold ? parsePulsDate(hold.until) : null;
  const holdUntil = until && until > now ? until : null;
  return {
    rows,
    readAt: limits && limits.read_at ? `odczyt ${formatShortDate(limits.read_at, now)}` : '',
    hold: holdUntil ? `Rutyny czekają na reset limitu do ${formatShortDate(holdUntil, now)}` : '',
  };
}

module.exports = { niceMax, labelEvery, dayLabels, rangeLabel, windowLabel, limitRows };
