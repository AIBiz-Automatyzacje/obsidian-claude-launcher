'use strict';

// Liczby ekranu Użycie (Figma v4, M6): etykiety dni i limity konta. Czyste funkcje.

const { parsePulsDate, formatShortDate, shortDateParts } = require('./format');
const { plural } = require('./calendar');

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

// Kolor paska: czerwony, gdy konto stoi, bursztynowy, gdy zbliża się do limitu.
const WARN_PERCENT = 75;

function limitTone({ percent, full }) {
  if (full) return 'danger';
  return percent !== null && percent >= WARN_PERCENT ? 'attention' : 'calm';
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

const HEADLINE = { five_hour: 'Limit 5 godzin jest wyczerpany', seven_day: 'Limit tygodniowy jest wyczerpany' };

// Nagłówek ekranu: tylko gdy konto stoi, czyli okno jest pełne albo Puls wstrzymał kolejkę.
// Przy kilku pełnych oknach liczy się to, które odnowi się najpóźniej.
function limitHeadline(limits, hold, waiting = 0, now = new Date()) {
  const { rows, hold: isHeld } = limitRows(limits, hold, now);
  const windows = limits && Array.isArray(limits.windows) ? limits.windows : [];
  const full = rows
    .filter((row) => row.full)
    .map((row) => ({ row, at: parsePulsDate((windows.find((w) => w.type === row.type) || {}).resets_at) }))
    .sort((a, b) => (b.at || 0) - (a.at || 0))[0];
  if (!full && !isHeld) return null;
  const at = shortDateParts(isHeld ? hold.until : full.at, now);
  return {
    title: (full && HEADLINE[full.row.type]) || (full ? `Limit „${full.row.label}” jest wyczerpany` : 'Limit konta jest wyczerpany'),
    sub: [
      at ? `Odnowi się ${at.day} o ${at.time}.` : '',
      isHeld && waiting ? `Do tego czasu ${waiting} ${plural(waiting, 'rutyna czeka', 'rutyny czekają', 'rutyn czeka')}.` : '',
    ].filter(Boolean).join(' '),
  };
}

// Zero z samych skryptów jest prawdziwe. Zero z rutyn Claude, których tokenów Puls nie zna,
// to brak danych i ekran nie może pokazać go jako wyniku.
function tokenCoverage({ jobs }) {
  const agents = (jobs || []).filter((j) => j.job_type !== 'script' && j.runs > 0);
  const known = !agents.length || agents.some((j) => j.has_tokens);
  return { known, note: known ? '' : 'Przebiegi z tego okresu nie mają zapisanych tokenów.' };
}

module.exports = { labelEvery, dayLabels, windowLabel, limitRows, limitTone, limitHeadline, tokenCoverage };
