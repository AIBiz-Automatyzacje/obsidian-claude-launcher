'use strict';

// Podmiana treści ekranu bez mrugania: nowa treść rysuje się poza dokumentem, a potem
// zastępuje starą z zachowaniem przewinięcia i fokusu. Wcześniej każde kliknięcie chipa
// czyściło kartę i skakało na górę, a klawiatura gubiła miejsce.

const FOCUSABLE = 'button, input, select, textarea, a, [tabindex]';
// Przewijane elementy wewnątrz ekranu (poza samym ekranem).
const SCROLLERS = '.puls-day-panel, .puls-full-text';

const label = (el) => `${el.tagName}|${el.getAttribute('aria-label') || ''}|${el.tagName === 'BUTTON' ? el.textContent : ''}`;

function captureFocus(body) {
  const active = body.ownerDocument.activeElement;
  if (!active || !body.contains(active)) return null;
  const all = [...body.querySelectorAll(FOCUSABLE)];
  const same = all.filter((el) => label(el) === label(active));
  return {
    index: all.indexOf(active),
    label: label(active),
    nth: same.indexOf(active),
    selection: typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd] : null,
  };
}

function restoreFocus(body, saved) {
  if (!saved) return;
  const all = [...body.querySelectorAll(FOCUSABLE)];
  // Najpierw element o tej samej nazwie (po dodaniu wierszy pozycja się przesuwa), potem
  // ta sama pozycja, o ile to ten sam rodzaj elementu.
  const byLabel = all.filter((el) => label(el) === saved.label)[saved.nth];
  const byIndex = all[saved.index];
  const target = byLabel || (byIndex && byIndex.tagName === saved.label.split('|')[0] ? byIndex : null);
  if (!target) return;
  target.focus({ preventScroll: true });
  if (saved.selection && typeof target.setSelectionRange === 'function') target.setSelectionRange(...saved.selection);
}

// keepPosition: ten sam ekran i ta sama rutyna — inaczej zaczynamy od góry.
function swapBody(current, next, { keepPosition }) {
  const focus = keepPosition ? captureFocus(current) : null;
  const top = keepPosition ? current.scrollTop : 0;
  const inner = keepPosition ? [...current.querySelectorAll(SCROLLERS)].map((el) => el.scrollTop) : [];
  current.replaceWith(next);
  next.scrollTop = top;
  [...next.querySelectorAll(SCROLLERS)].forEach((el, i) => { if (inner[i]) el.scrollTop = inner[i]; });
  restoreFocus(next, focus);
}

// Czy użytkownik właśnie pisze albo wybiera z listy — odświeżenie na żywo wtedy czeka.
function isEditing(body) {
  const active = body.ownerDocument.activeElement;
  return Boolean(active && body.contains(active) && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName));
}

module.exports = { swapBody, isEditing };
