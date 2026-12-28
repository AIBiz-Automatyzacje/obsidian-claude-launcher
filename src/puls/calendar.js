'use strict';

// Siatka miesiąca dla ekranu Harmonogram (Figma 2a): tygodnie od poniedziałku, dni
// sąsiednich miesięcy dopełniają pierwszy i ostatni tydzień. Czas lokalny.

const MONTHS = ['Styczeń', 'Luty', 'Marzec', 'Kwiecień', 'Maj', 'Czerwiec', 'Lipiec', 'Sierpień', 'Wrzesień', 'Październik', 'Listopad', 'Grudzień'];
const MONTHS_GENITIVE = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];
const WEEKDAYS_LONG = ['Niedziela', 'Poniedziałek', 'Wtorek', 'Środa', 'Czwartek', 'Piątek', 'Sobota'];
const WEEK_HEADER = ['Pon', 'Wt', 'Śr', 'Czw', 'Pt', 'Sob', 'Nd'];

function dayKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function parseDayKey(key) {
  const [y, m, d] = String(key).split('-').map(Number);
  return new Date(y, m - 1, d);
}

// Zwraca { weeks: [[{ key, day, inMonth }×7]…], from, to } — od 4 do 6 tygodni.
function monthGrid(year, month) {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7; // poniedziałek = 0
  const start = new Date(year, month, 1 - offset);
  const last = new Date(year, month + 1, 0);
  const weeks = [];
  for (let cursor = start; cursor <= last || weeks.length === 0 || weeks[weeks.length - 1].length < 7;) {
    if (!weeks.length || weeks[weeks.length - 1].length === 7) weeks.push([]);
    weeks[weeks.length - 1].push({ key: dayKey(cursor), day: cursor.getDate(), inMonth: cursor.getMonth() === month });
    cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 1);
  }
  const flat = weeks.flat();
  return { weeks, from: flat[0].key, to: flat[flat.length - 1].key };
}

function monthLabel(year, month) {
  return `${MONTHS[month]} ${year}`;
}

// „Czwartek, 10 grudnia” — nagłówek panelu dnia (Figma 2b).
function longDayLabel(key) {
  const d = parseDayKey(key);
  return `${WEEKDAYS_LONG[d.getDay()]}, ${d.getDate()} ${MONTHS_GENITIVE[d.getMonth()]}`;
}

// Odmiana „przebieg” po liczbie: 1 przebieg, 2–4 przebiegi, 5+ przebiegów (12–14 też).
function plural(n, one, few, many) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (n === 1) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

// Plan dnia po rutynach: rutyna co 15 minut to jeden wiersz „od 8:30”, a nie kilkadziesiąt.
// Wejście posortowane po czasie, więc `at` grupy to jej pierwszy termin.
function groupPlanned(planned) {
  const byJob = new Map();
  for (const item of planned) {
    const known = byJob.get(item.job_id);
    if (known) known.count += 1;
    else byJob.set(item.job_id, { ...item, count: 1 });
  }
  return [...byJob.values()];
}

module.exports = { groupPlanned, monthGrid, monthLabel, longDayLabel, dayKey, parseDayKey, plural, WEEK_HEADER, MONTHS_GENITIVE };
