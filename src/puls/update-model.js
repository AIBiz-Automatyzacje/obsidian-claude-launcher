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

// update = odpowiedź GET /api/update; running = liczba trwających przebiegów.
// Zwraca { desc, notes[], button: { label, shortLabel } | null }.
function updateView(update, running) {
  // Instancja testowa Pulsa: nic się nie zainstaluje, więc nie obiecujemy przycisku ani restartu.
  if (update && update.status === 'disabled') return { desc: '', notes: [], button: null };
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
  return { desc, notes, button: auto ? { label: 'Zrestartuj teraz', shortLabel: 'Restart' } : { label: 'Aktualizuj teraz', shortLabel: 'Aktualizuj' } };
}

module.exports = { updateView };
