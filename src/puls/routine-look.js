'use strict';

// Ikona i kolor rutyny (Figma v4, M1 i M9). Puls trzyma wybór użytkownika w polu `look`
// („mail:blue”); puste pole = dobór po nazwie, skillu i komendzie. Dobór liczymy przy
// każdym rysowaniu, a nie zapisujemy: zmiana nazwy rutyny ma od razu zmienić ikonę.

const COLORS = ['blue', 'violet', 'teal', 'pink', 'olive', 'gray'];
const COLOR_LABEL = { blue: 'Niebieski', violet: 'Fioletowy', teal: 'Morski', pink: 'Różowy', olive: 'Oliwkowy', gray: 'Szary' };

// Kolejność = pierwszeństwo: „Raport z Asany” to raport, a „Kopia notatek” to kopia.
// `stems` porównujemy z początkami słów, bez polskich znaków.
const KINDS = [
  { icon: 'mail', label: 'Poczta', color: 'blue', stems: ['mail', 'email', 'gmail', 'outlook', 'skrzynk', 'inbox', 'poczt', 'newsletter'] },
  { icon: 'backup', label: 'Kopia', color: 'teal', stems: ['kopia', 'kopii', 'backup', 'sync', 'archiw'] },
  { icon: 'chart', label: 'Raport', color: 'pink', stems: ['raport', 'report', 'statyst', 'analiz', 'analit', 'analyt', 'kpi', 'sprzedaz'] },
  { icon: 'memory', label: 'Pamięć', color: 'violet', stems: ['memory', 'pamiec', 'wiedz', 'knowledge'] },
  { icon: 'idea', label: 'Pomysł', color: 'olive', stems: ['reflect', 'refleks', 'pomysl', 'idea', 'inspir', 'brainstorm'] },
  { icon: 'search', label: 'Szukanie', color: 'gray', stems: ['scout', 'szuka', 'search', 'research', 'monitor', 'skan', 'scan'] },
  { icon: 'money', label: 'Finanse', color: 'teal', stems: ['faktur', 'invoice', 'koszt', 'platnos', 'budzet', 'finans'] },
  { icon: 'calendar', label: 'Kalendarz', color: 'blue', stems: ['kalendarz', 'calendar', 'spotka', 'meeting', 'agenda', 'plan'] },
  { icon: 'tasks', label: 'Zadania', color: 'pink', stems: ['zadan', 'task', 'todo', 'asan', 'clickup', 'jira', 'linear'] },
  { icon: 'news', label: 'Wiadomości', color: 'olive', stems: ['news', 'wiadomosc', 'pras', 'rss', 'artykul'] },
  { icon: 'chat', label: 'Rozmowa', color: 'violet', stems: ['slack', 'discord', 'telegram', 'czat', 'chat', 'komentarz', 'linkedin', 'post'] },
  { icon: 'video', label: 'Wideo', color: 'pink', stems: ['video', 'wideo', 'youtube', 'film', 'nagran'] },
  { icon: 'people', label: 'Ludzie', color: 'violet', stems: ['zespol', 'team', 'klient', 'crm'] },
  { icon: 'web', label: 'Strona', color: 'blue', stems: ['stron', 'web', 'seo', 'www'] },
  { icon: 'note', label: 'Notatka', color: 'olive', stems: ['notat', 'note', 'dziennik', 'journal', 'dokument', 'vault', 'obsidian'] },
  { icon: 'code', label: 'Kod', color: 'gray', stems: ['kod', 'code', 'deploy', 'build', 'github', 'git'] },
  // Bez dopasowania; kolor bierze się wtedy z nazwy, żeby lista nie była jednolita.
  { icon: 'spark', label: 'Inne', color: 'blue', stems: [] },
];
const ICON_NAMES = KINDS.map((k) => k.icon);

function words(text) {
  return String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l')
    .split(/[^a-z0-9]+/).filter(Boolean);
}

function hashColor(text) {
  let sum = 0;
  for (const ch of String(text || '')) sum = (sum * 31 + ch.codePointAt(0)) % 9973;
  // Szary zostaje dla rutyn technicznych.
  return COLORS[sum % (COLORS.length - 1)];
}

function autoLook(job) {
  // Nazwa jest ważniejsza niż skill: skill bywa wspólny dla kilku rutyn.
  for (const source of [job.name, job.skill_name, job.command]) {
    const list = words(source);
    const kind = KINDS.find((k) => k.stems.some((s) => list.some((w) => w.startsWith(s))));
    if (kind) return { icon: kind.icon, color: kind.color };
  }
  if (job.job_type === 'script') return { icon: 'code', color: 'gray' };
  return { icon: 'spark', color: hashColor(job.name) };
}

function parseLook(look) {
  const [icon, color] = String(look || '').split(':');
  return ICON_NAMES.includes(icon) && COLORS.includes(color) ? { icon, color } : null;
}

const formatLook = ({ icon, color }) => `${icon}:${color}`;
const lookFor = (job) => parseLook(job.look) || autoLook(job);

module.exports = { COLORS, COLOR_LABEL, KINDS, ICON_NAMES, autoLook, parseLook, formatLook, lookFor };
