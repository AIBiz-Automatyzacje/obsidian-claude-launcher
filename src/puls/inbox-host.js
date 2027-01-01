'use strict';

// Czy ze Skrzynki da się teraz odpowiadać i zamykać sprawy. Robi to Puls na tym komputerze,
// bo on ma dostęp do skrzynki zespołu i zapisuje notatkę.

// Trochę dłużej niż limit po stronie Pulsa (lib/inbox-actions.js), żeby dostać jego odpowiedź.
const ACTION_TIMEOUT_MS = 300_000;

function hostFromState(state) {
  if (!state || state.phase === 'checking') return { canAct: false, message: '' };
  if (state.phase !== 'online') return { canAct: false, message: 'Puls na tym komputerze nie odpowiada, więc nie wyślesz stąd odpowiedzi.' };
  const list = (state.capabilities && state.capabilities.list) || [];
  if (!list.includes('inbox.actions')) return { canAct: false, message: 'Zaktualizuj Pulsa na tym komputerze, żeby odpowiadać i zamykać sprawy.' };
  return { canAct: true, message: '' };
}

// Zerwane połączenie nie mówi, czy wiadomość wyszła. Ponowna wysyłka mogłaby ją zdublować.
function actionError(res, action) {
  if (res.kind === 'timeout' || (res.kind === 'offline' && !/ECONNREFUSED/.test(res.message))) {
    return action === 'reply'
      ? 'Połączenie się zerwało i nie wiem, czy odpowiedź wyszła. Poczekaj minutę: jeśli wyszła, sprawa zniknie z listy.'
      : 'Połączenie się zerwało. Spróbuj jeszcze raz.';
  }
  if (res.kind === 'offline') return 'Puls na tym komputerze nie odpowiada.';
  return res.message;
}

module.exports = { ACTION_TIMEOUT_MS, hostFromState, actionError };
