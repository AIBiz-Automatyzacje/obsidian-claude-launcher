'use strict';

// Liczby i czasy w kartach. Tokeny w K/M/B z polskim przecinkiem, bez dolarów
// (decyzja z makiet v3: przy subskrypcji koszt API nie jest rachunkiem kursanta).

function formatTokens(n) {
  if (n === null || n === undefined || n === '') return '–';
  const v = Number(n);
  if (!Number.isFinite(v) || v < 0) return '–';
  if (Math.round(v) < 1000) return String(Math.round(v));
  // Od najmniejszej jednostki w górę: zaokrąglenie może dać 1000 danej jednostki
  // (999 950 → „1000K”), wtedy bierzemy następną.
  const units = [[1e3, 'K'], [1e6, 'M'], [1e9, 'B']];
  for (const [size, unit] of units) {
    const x = v / size;
    const rounded = x >= 100 ? Math.round(x) : Math.round(x * 10) / 10;
    if (rounded < 1000 || unit === 'B') return `${String(rounded).replace('.', ',')}${unit}`;
  }
  return '–';
}

function formatDuration(ms) {
  const v = Number(ms);
  if (!Number.isFinite(v) || v < 0) return '–';
  const s = Math.round(v / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${s % 60} s`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

// Licznik trwającego przebiegu: „4:12”, powyżej godziny „1:04:12”. Zegar serwera może
// lekko wyprzedzać nasz, więc ujemny czas to zero.
function formatClock(ms) {
  const s = Math.max(0, Math.floor(Number(ms) / 1000) || 0);
  const two = (n) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

// Puls zapisuje czasy jako „YYYY-MM-DD HH:MM:SS” w UTC (datetime('now') SQLite) albo ISO.
function parsePulsDate(value) {
  if (!value) return null;
  const text = String(value);
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text) ? `${text.replace(' ', 'T')}Z` : text;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatRelative(value, now = new Date()) {
  const d = parsePulsDate(value);
  if (!d) return '–';
  const diff = d.getTime() - now.getTime();
  const abs = Math.abs(diff);
  const min = Math.round(abs / 60000);
  const text = min < 1 ? 'chwilę' : min < 60 ? `${min} min` : min < 1440 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1440)} dni`;
  if (min < 1) return diff >= 0 ? 'za chwilę' : 'przed chwilą';
  return diff >= 0 ? `za ${text}` : `${text} temu`;
}

const WEEKDAY = ['nd', 'pon', 'wt', 'śr', 'czw', 'pt', 'sob'];

function formatTime(value) {
  const d = value instanceof Date ? value : parsePulsDate(value);
  return d ? `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` : '–';
}

// Dzień i godzina osobno (lista rutyn pokazuje je w dwóch liniach); najbliższe dni słowem.
// Czas lokalny; null, gdy daty nie da się odczytać.
function shortDateParts(value, now = new Date()) {
  const d = value instanceof Date ? value : parsePulsDate(value);
  if (!d) return null;
  const time = formatTime(d);
  const isDay = (shift) => d.toDateString() === new Date(now.getFullYear(), now.getMonth(), now.getDate() + shift).toDateString();
  if (isDay(0)) return { day: 'dziś', time };
  if (isDay(1)) return { day: 'jutro', time };
  if (isDay(-1)) return { day: 'wczoraj', time };
  return { day: `${WEEKDAY[d.getDay()]} ${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`, time };
}

// „pt 18.12, 8:30” jak w makietach, „dziś, 13:30”, „jutro, 8:30”.
function formatShortDate(value, now = new Date()) {
  const parts = shortDateParts(value, now);
  return parts ? `${parts.day}, ${parts.time}` : '–';
}

// „claude-sonnet-5-5” → „Sonnet”, „haiku” → „Haiku”; nieznana nazwa zostaje jak jest.
const MODEL_FAMILIES = ['opus', 'sonnet', 'haiku', 'fable'];

function modelLabel(model) {
  if (!model) return '–';
  const lower = String(model).toLowerCase();
  const family = MODEL_FAMILIES.find((f) => lower.includes(f));
  return family ? family.charAt(0).toUpperCase() + family.slice(1) : String(model);
}

// Tokeny przebiegu: wejście razem z cache + wyjście; null, gdy Puls ich nie zna.
function runTokens(run) {
  const parts = [run.input_tokens, run.cache_read_tokens, run.cache_write_tokens, run.output_tokens];
  if (parts.every((v) => v === null || v === undefined)) return null;
  return parts.reduce((sum, v) => sum + (Number(v) || 0), 0);
}

// Pełny wynik z wyjścia stream-json: tekst ostatniej linii `result`, a bez niej surowe
// wyjście (skrypt, przerwany przebieg).
function resultText(stdout) {
  if (!stdout) return '';
  let result = null;
  for (const line of String(stdout).split('\n')) {
    const t = line.trim();
    if (!t.startsWith('{')) continue;
    try {
      const entry = JSON.parse(t);
      if (entry && entry.type === 'result' && typeof entry.result === 'string') result = entry.result;
    } catch {
      // Linia ucięta przy obcinaniu logu albo ostrzeżenie CLI — szukamy dalej.
    }
  }
  return result !== null ? result : String(stdout).trim();
}

module.exports = { formatTokens, formatDuration, formatClock, formatTime, parsePulsDate, formatRelative, shortDateParts, formatShortDate, modelLabel, runTokens, resultText };
