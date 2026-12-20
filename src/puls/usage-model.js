'use strict';

// Liczby ekranu Użycie (Figma 3): skala osi wykresu i etykiety dni. Czyste funkcje.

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

module.exports = { niceMax, labelEvery, dayLabels, rangeLabel };
