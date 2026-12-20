'use strict';

// Układ karty zależny od jej szerokości (Figma, sekcja „Układ kompaktowy 460”, 34:4168).
// Mierzymy samą kartę, nie okno: kursant trzyma Pulsa na pół ekranu obok terminala.
//   < 620 px  — kompaktowy (węższy pasek, pola w jednej kolumnie, krótsze etykiety),
//   620–899   — zwykły (makiety 680 px),
//   ≥ 900 px  — szeroki: lista rutyn 360 px po lewej, szczegóły po prawej.
// Kompaktowy i zwykły różnią się tylko stylem (container queries w styles.css); szeroki
// zmienia strukturę, więc tylko przejście przez 900 px wymaga przerysowania.

const COMPACT_BELOW = 620;
const WIDE_FROM = 900;

function layoutFor(width) {
  if (!Number.isFinite(width) || width <= 0) return 'normal';
  if (width >= WIDE_FROM) return 'wide';
  return width < COMPACT_BELOW ? 'compact' : 'normal';
}

module.exports = { COMPACT_BELOW, WIDE_FROM, layoutFor };
