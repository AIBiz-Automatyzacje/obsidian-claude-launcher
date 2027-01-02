'use strict';

// Teksty sekcji Aktualizacje (#11 w Pulsie: aktualizacja w przerwie + „Zrestartuj teraz”).
// Czyste funkcje — ekran Ustawień tylko je rysuje.

const { formatShortDate } = require('./format');
const { plural } = require('./calendar');

const PHASE_NOTE = {
  waiting: (auto) => `Czekam na przerwę między przebiegami${auto.since ? ` (od ${formatShortDate(auto.since)})` : ''}. Rutyny działają normalnie.`,
  gave_up: () => 'Rutyny pracowały bez przerwy przez 10 minut. Spróbuję przy następnym sprawdzeniu.',
  restarting: () => 'Restartuję Pulsa z nową wersją…',
};

// Puls na Linuksie odrzuca aktualizację z panelu, choć w
// /api/update zgłasza `can_update`. System instancji podaje `autostart.platform` ze /api/status.
function canUpdateFromPanel(status) {
  return !(status && status.autostart && status.autostart.platform === 'linux');
}

// Pusty ekran starszego Pulsa. Do Ustawień odsyłamy tylko tam, gdzie przycisk zadziała.
function missingScreenText(what, status) {
  const start = `Na tym Pulsie działa starsza wersja, która ${what}.`;
  return canUpdateFromPanel(status)
    ? `${start} Zaktualizuj go w Ustawieniach.`
    : `${start} Same rutyny działają normalnie. Ekran wypełni się, gdy serwer dostanie Pulsa 2.0.`;
}

// update = odpowiedź GET /api/update; running = liczba trwających przebiegów.
// Zwraca { desc, notes[], button: { label } | null }.
function updateView(update, running, { fromPanel = true } = {}) {
  // Instancja testowa Pulsa: nic się nie zainstaluje, więc nie obiecujemy przycisku ani restartu.
  if (update && update.status === 'disabled') return { desc: '', notes: [], button: null };
  if (update && !fromPanel) {
    return { desc: '', notes: update.can_update ? ['Serwera na Linuksie nie da się zaktualizować z tego ekranu. Robi się to na samym serwerze.'] : [], button: null };
  }
  const auto = update && update.auto && update.auto.enabled ? update.auto : null;
  const desc = auto
    ? 'Nowa wersja instaluje się sama w przerwie między przebiegami. Możesz też zrestartować od razu.'
    : 'Nowa wersja Pulsa wchodzi po kliknięciu „Aktualizuj”. Puls zrestartuje się sam.';
  if (!update) return { desc, notes: [], button: null };
  const notes = [];
  const phaseNote = auto && PHASE_NOTE[auto.phase];
  if (update.can_update && phaseNote) notes.push(phaseNote(auto));
  if (auto && auto.last_error) notes.push(`Ostatnia próba: ${auto.last_error}`);
  // `relation` podaje Puls po audycie 21.12: sam instaluje tylko wersję na pewno nowszą.
  if (auto && update.can_update && 'relation' in update && update.relation !== 'ahead') {
    notes.push('Nie wiem na pewno, czy ta wersja jest nowsza od Twojej, więc sam jej nie zainstaluję.');
  }
  const restarting = auto && auto.phase === 'restarting';
  if (update.can_update && running && !restarting) {
    notes.push(`Restart teraz przerwie ${running} ${plural(running, 'trwający przebieg', 'trwające przebiegi', 'trwających przebiegów')}. Rutyny z opcją „Uruchom po starcie” dokończę po restarcie.`);
  }
  if (!update.can_update || restarting) return { desc, notes, button: null };
  return { desc, notes, button: auto ? { label: 'Zrestartuj teraz' } : { label: 'Aktualizuj teraz' } };
}

// Nagłówek Ustawień, gdy jest co powiedzieć: nowa wersja, restart albo sprawdzenie, które
// się nie udało (to nie to samo co „najnowsza wersja”). null = wszystko aktualne.
function updateHeadline(update, view) {
  if (!update.can_update) return update.status === 'current' ? null : { title: 'Nie wiem, czy jest nowa wersja', sub: [update.message, ...view.notes].filter(Boolean).join(' ') };
  const auto = update.auto && update.auto.enabled ? update.auto : null;
  if (auto && auto.phase === 'restarting') return { title: 'Wgrywam nową wersję', sub: view.notes.join(' ') };
  const calm = auto ? 'Wgra się sama, gdy żadna rutyna nie będzie pracować.' : view.desc;
  return { title: view.button ? 'Nowa wersja jest gotowa' : 'Jest nowa wersja', sub: view.notes.length ? view.notes.join(' ') : calm };
}

// Telegram działa dopiero z tokenem i czatem, więc samo jedno to jeszcze nie „ustawiony”.
function telegramState({ masked_token: token, chat_id: chat }) {
  if (token && chat) return 'ustawiony';
  if (token) return 'brakuje czatu';
  return chat ? 'brakuje tokenu' : 'nie ustawiono';
}

module.exports = { updateView, updateHeadline, telegramState, canUpdateFromPanel, missingScreenText };
