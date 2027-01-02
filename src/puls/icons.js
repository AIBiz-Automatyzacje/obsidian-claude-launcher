'use strict';

// Ikony Hugeicons (MIT, © 2025 Hugeicons, @hugeicons/core-free-icons) — licencja w
// THIRD_PARTY_LICENSES.md i w nagłówku main.js.
// Pakiet trzyma ikonę jako listę [tag, atrybuty]; składamy z tego SVG 24×24.

// Mapowanie z makiet v3 (Figma, nazwa ikony → komponent pakietu). Import po jednej
// ikonie: indeks pakietu w CJS ciągnie wszystkie ikony (7 MB w main.js).
const icon = (m) => m.default || m;
const ICONS = {
  puls: icon(require('@hugeicons/core-free-icons/Pulse01Icon')),
  routines: icon(require('@hugeicons/core-free-icons/RepeatIcon')),
  schedule: icon(require('@hugeicons/core-free-icons/Calendar03Icon')),
  usage: icon(require('@hugeicons/core-free-icons/ChartHistogramIcon')),
  history: icon(require('@hugeicons/core-free-icons/TransactionHistoryIcon')),
  inbox: icon(require('@hugeicons/core-free-icons/InboxIcon')),
  attachment: icon(require('@hugeicons/core-free-icons/Attachment01Icon')),
  open: icon(require('@hugeicons/core-free-icons/ArrowUpRight01Icon')),
  download: icon(require('@hugeicons/core-free-icons/Download01Icon')),
  bot: icon(require('@hugeicons/core-free-icons/BotIcon')),
  settings: icon(require('@hugeicons/core-free-icons/SlidersHorizontalIcon')),
  ok: icon(require('@hugeicons/core-free-icons/CheckmarkCircle02Icon')),
  error: icon(require('@hugeicons/core-free-icons/CancelCircleIcon')),
  attention: icon(require('@hugeicons/core-free-icons/Alert02Icon')),
  quiet: icon(require('@hugeicons/core-free-icons/CircleMinusIcon')),
  clock: icon(require('@hugeicons/core-free-icons/Clock01Icon')),
  skipped: icon(require('@hugeicons/core-free-icons/NextIcon')),
  resumed: icon(require('@hugeicons/core-free-icons/ArrowReloadHorizontalIcon')),
  arrowDown: icon(require('@hugeicons/core-free-icons/ArrowDown01Icon')),
  arrowLeft: icon(require('@hugeicons/core-free-icons/ArrowLeft01Icon')),
  arrowRight: icon(require('@hugeicons/core-free-icons/ArrowRight01Icon')),
  plus: icon(require('@hugeicons/core-free-icons/PlusSignIcon')),
  play: icon(require('@hugeicons/core-free-icons/PlayIcon')),
  copy: icon(require('@hugeicons/core-free-icons/Copy01Icon')),
  webhook: icon(require('@hugeicons/core-free-icons/WebhookIcon')),
  close: icon(require('@hugeicons/core-free-icons/Cancel01Icon')),
  delete: icon(require('@hugeicons/core-free-icons/Delete02Icon')),
  more: icon(require('@hugeicons/core-free-icons/MoreHorizontalIcon')),
  tick: icon(require('@hugeicons/core-free-icons/Tick02Icon')),
  offline: icon(require('@hugeicons/core-free-icons/WifiDisconnected01Icon')),
  local: icon(require('@hugeicons/core-free-icons/ComputerIcon')),
  server: icon(require('@hugeicons/core-free-icons/ServerStack01Icon')),
  // Ikony rutyn; nazwy po „look-” zna routine-look.js.
  'look-mail': icon(require('@hugeicons/core-free-icons/Mail01Icon')),
  'look-backup': icon(require('@hugeicons/core-free-icons/ServerStack01Icon')),
  'look-chart': icon(require('@hugeicons/core-free-icons/ChartHistogramIcon')),
  'look-memory': icon(require('@hugeicons/core-free-icons/AiBrain01Icon')),
  'look-idea': icon(require('@hugeicons/core-free-icons/Idea01Icon')),
  'look-search': icon(require('@hugeicons/core-free-icons/Telescope01Icon')),
  'look-money': icon(require('@hugeicons/core-free-icons/Invoice01Icon')),
  'look-calendar': icon(require('@hugeicons/core-free-icons/Calendar03Icon')),
  'look-tasks': icon(require('@hugeicons/core-free-icons/CheckListIcon')),
  'look-news': icon(require('@hugeicons/core-free-icons/News01Icon')),
  'look-chat': icon(require('@hugeicons/core-free-icons/BubbleChatIcon')),
  'look-video': icon(require('@hugeicons/core-free-icons/Video01Icon')),
  'look-people': icon(require('@hugeicons/core-free-icons/UserGroupIcon')),
  'look-web': icon(require('@hugeicons/core-free-icons/Globe02Icon')),
  'look-note': icon(require('@hugeicons/core-free-icons/Note01Icon')),
  'look-code': icon(require('@hugeicons/core-free-icons/SourceCodeIcon')),
  'look-spark': icon(require('@hugeicons/core-free-icons/SparklesIcon')),
};

const escapeAttr = (v) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const kebab = (k) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

// Grubość kreski z makiet: max(1.2, 1.5 × rozmiar/24) — cienkie ikony nie giną w małych
// rozmiarach, duże nie robią się grube. W viewBox 24 to wartość przeliczona z powrotem.
function strokeFor(size) {
  const px = Math.max(1.2, (1.5 * size) / 24);
  return Math.round(((px * 24) / size) * 100) / 100;
}

function iconBody(name, size = 24) {
  const icon = ICONS[name];
  if (!icon) throw new Error(`Nieznana ikona: ${name}`);
  const stroke = strokeFor(size);
  return icon.map(([tag, attrs]) => {
    const parts = Object.entries(attrs)
      .filter(([k]) => k !== 'key')
      .map(([k, v]) => `${kebab(k)}="${escapeAttr(k === 'strokeWidth' ? stroke : v)}"`);
    return `<${tag} ${parts.join(' ')}/>`;
  }).join('');
}

function iconSvg(name, size = 18) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none">${iconBody(name, size)}</svg>`;
}

// addIcon w Obsidianie oczekuje treści w viewBox 0 0 100 100 — skalujemy 24 → 100.
function ribbonIconBody(name) {
  return `<g transform="scale(4.1667)" fill="none">${iconBody(name)}</g>`;
}

module.exports = { ICONS, iconSvg, iconBody, ribbonIconBody, strokeFor };
