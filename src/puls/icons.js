'use strict';

// Ikony Hugeicons (MIT, @hugeicons/core-free-icons) — wybór z zatwierdzonych makiet v3.
// Pakiet trzyma ikonę jako listę [tag, atrybuty]; składamy z tego SVG 24×24.

// Import po jednej ikonie: indeks pakietu w CJS ciągnie wszystkie ikony (7 MB w main.js).
const icon = (m) => m.default || m;
const PulseRectangle01Icon = icon(require('@hugeicons/core-free-icons/PulseRectangle01Icon'));
const RepeatIcon = icon(require('@hugeicons/core-free-icons/RepeatIcon'));
const Calendar03Icon = icon(require('@hugeicons/core-free-icons/Calendar03Icon'));
const ChartBarLineIcon = icon(require('@hugeicons/core-free-icons/ChartBarLineIcon'));
const WorkHistoryIcon = icon(require('@hugeicons/core-free-icons/WorkHistoryIcon'));
const Settings02Icon = icon(require('@hugeicons/core-free-icons/Settings02Icon'));
const ComputerIcon = icon(require('@hugeicons/core-free-icons/ComputerIcon'));
const ServerStack01Icon = icon(require('@hugeicons/core-free-icons/ServerStack01Icon'));
const WifiDisconnected01Icon = icon(require('@hugeicons/core-free-icons/WifiDisconnected01Icon'));

const ICONS = {
  puls: PulseRectangle01Icon,
  routines: RepeatIcon,
  schedule: Calendar03Icon,
  usage: ChartBarLineIcon,
  history: WorkHistoryIcon,
  settings: Settings02Icon,
  local: ComputerIcon,
  server: ServerStack01Icon,
  offline: WifiDisconnected01Icon,
};

const escapeAttr = (v) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const kebab = (k) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

function iconBody(name) {
  const icon = ICONS[name];
  if (!icon) throw new Error(`Nieznana ikona: ${name}`);
  return icon.map(([tag, attrs]) => {
    const parts = Object.entries(attrs)
      .filter(([k]) => k !== 'key')
      .map(([k, v]) => `${kebab(k)}="${escapeAttr(v)}"`);
    return `<${tag} ${parts.join(' ')}/>`;
  }).join('');
}

function iconSvg(name, size = 18) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none">${iconBody(name)}</svg>`;
}

// addIcon w Obsidianie oczekuje treści w viewBox 0 0 100 100 — skalujemy 24 → 100.
function ribbonIconBody(name) {
  return `<g transform="scale(4.1667)" fill="none">${iconBody(name)}</g>`;
}

module.exports = { ICONS, iconSvg, iconBody, ribbonIconBody };
