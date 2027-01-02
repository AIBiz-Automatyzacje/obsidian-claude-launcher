'use strict';

// Komponenty z makiet v4 (Figma, strona „v4 — propozycja”): kafelek rutyny, przycisk,
// filtr, przełącznik, wiersz etykieta–wartość, dymek. Elementy Obsidiana
// (createEl/createDiv) — bez frameworka, karta jest mała.

const { iconSvg } = require('./icons');
const { describeStatus } = require('./run-status');
const { formatClock, parsePulsDate } = require('./format');

function icon(parent, name, size, cls = '') {
  const el = parent.createSpan({ cls: `puls-icon ${cls}`.trim() });
  // Treść SVG wyłącznie ze stałych pakietu ikon, nigdy z odpowiedzi serwera.
  el.innerHTML = iconSvg(name, size);
  return el;
}

// variant: primary | secondary | quiet | danger
function button(parent, { label, iconName, variant = 'secondary', onClick, disabled = false, title }) {
  const el = parent.createEl('button', { cls: `puls-btn is-${variant}` });
  if (iconName) icon(el, iconName, 14);
  if (label) el.createSpan({ text: label });
  if (!label && iconName) el.addClass('has-icon-only');
  if (title) el.setAttr('aria-label', title);
  el.disabled = Boolean(disabled);
  if (onClick) el.addEventListener('click', (evt) => { if (!el.disabled) onClick(evt); });
  return el;
}

function chip(parent, { label, count, active, onClick }) {
  const el = parent.createEl('button', { cls: `puls-chip${active ? ' is-active' : ''}`, text: label });
  if (count !== undefined) el.createSpan({ cls: 'puls-chip-count', text: String(count) });
  el.setAttr('aria-pressed', active ? 'true' : 'false');
  if (onClick) el.addEventListener('click', onClick);
  return el;
}

function chipGroup(parent, { options, value, onChange }) {
  const row = parent.createDiv({ cls: 'puls-chips' });
  for (const opt of options) chip(row, { label: opt.label, active: opt.value === value, onClick: () => onChange(opt.value) });
  return row;
}

function toggle(parent, { on, onChange, label }) {
  const el = parent.createEl('button', { cls: `puls-toggle${on ? ' is-on' : ''}`, attr: { role: 'switch', 'aria-checked': String(Boolean(on)) } });
  if (label) el.setAttr('aria-label', label);
  el.createSpan({ cls: 'puls-toggle-knob' });
  el.addEventListener('click', (evt) => { evt.stopPropagation(); onChange(!on); });
  return el;
}

// Kafelek rutyny: ikona w jej kolorze na przygaszonym tle. size: s (28) | m (36) | l (44).
const TILE_ICON = { s: 16, m: 20, l: 24 };

function tile(parent, look, size = 'm') {
  const el = parent.createDiv({ cls: `puls-tile is-${size} is-${look.color}` });
  icon(el, `look-${look.icon}`, TILE_ICON[size]);
  return el;
}

// Przełącznik segmentowy: kilka wykluczających się widoków obok siebie.
function segmented(parent, { options, value, onChange }) {
  const row = parent.createDiv({ cls: 'puls-seg' });
  for (const opt of options) {
    const el = row.createEl('button', { cls: `puls-seg-btn${opt.value === value ? ' is-active' : ''}` });
    el.setAttr('aria-pressed', String(opt.value === value));
    if (opt.iconName) icon(el, opt.iconName, 14);
    el.createSpan({ text: opt.label });
    el.addEventListener('click', () => onChange(opt.value));
  }
  return row;
}

// Pod polem jedna linia: błąd (czerwony) albo podpowiedź. setFieldError podmienia ją bez
// przerysowania formularza — inaczej wyjście z pola gubiłoby fokus następnego.
const fieldMessages = new WeakMap();

function setFieldError(body, error) {
  const slot = fieldMessages.get(body);
  if (!slot) return;
  const text = error || slot.hint || '';
  slot.el.setText(text);
  slot.el.className = error ? 'puls-field-error' : 'puls-field-hint';
  slot.el.toggleClass('is-empty', !text);
  slot.wrap.toggleClass('has-error', Boolean(error));
}

function field(parent, { label, hint, error, cls = '' }) {
  const wrap = parent.createDiv({ cls: `puls-field ${cls}`.trim() });
  if (label) wrap.createDiv({ cls: 'puls-field-label', text: label });
  const body = wrap.createDiv({ cls: 'puls-field-body' });
  fieldMessages.set(body, { el: wrap.createDiv(), wrap, hint });
  setFieldError(body, error);
  return body;
}

// Nazwa edytowana w tytule. Pole wieloliniowe, bo długa nazwa ma się zawinąć, a nie uciąć;
// Enter kończy edycję, a wklejone znaki nowej linii zamieniamy na spacje.
function titleInput(parent, ctx, { value, placeholder, onInput, onBlur }) {
  const el = parent.createEl('textarea', { cls: 'puls-h1 puls-title-input', attr: { rows: '1', 'aria-label': 'Nazwa' } });
  el.value = value || '';
  el.placeholder = placeholder;
  const fit = () => { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; };
  el.addEventListener('input', () => {
    if (/[\r\n]/.test(el.value)) el.value = el.value.replace(/[\r\n]+/g, ' ');
    fit();
    onInput(el.value);
  });
  el.addEventListener('keydown', (evt) => { if (evt.key === 'Enter') { evt.preventDefault(); el.blur(); } });
  el.addEventListener('blur', onBlur);
  ctx.onMounted(fit);
  return el;
}

// Wiersz, który rozwija to, co pod nim („Wyłączone 3”, „Więcej ustawień”), albo prowadzi
// dalej (isLink: „Archiwum”).
function foldRow(parent, { label, count, isOpen = false, isLink = false, onClick }) {
  const el = parent.createEl('button', { cls: 'puls-fold' });
  el.createSpan({ text: label });
  if (count) el.createSpan({ cls: 'puls-fold-count', text: String(count) });
  el.createSpan({ cls: 'puls-spacer' });
  icon(el, isLink ? 'arrowRight' : 'arrowDown', 14, `puls-chevron${isOpen ? ' is-open' : ''}`);
  if (!isLink) el.setAttr('aria-expanded', String(isOpen));
  el.addEventListener('click', onClick);
  return el;
}

const backButton = (parent, label, onClick) => button(parent, { label, iconName: 'arrowLeft', variant: 'quiet', onClick });

// Wiersz „etykieta … wartość”. note = tekst pod etykietą, hint = podpowiedź po najechaniu
// (dłuższe wyjaśnienia nie rozpychają listy). Zwraca miejsce na kontrolkę; błąd pokazuje
// setFieldError, tak samo jak w `field`.
function row(parent, { label, note, hint }) {
  const wrap = parent.createDiv({ cls: 'puls-row' });
  const line = wrap.createDiv({ cls: 'puls-row-line' });
  const text = line.createDiv({ cls: 'puls-row-text' });
  const name = text.createDiv({ cls: 'puls-row-label', text: label });
  if (hint) { name.setAttr('aria-label', hint); name.addClass('has-hint'); }
  if (note) text.createDiv({ cls: 'puls-row-note', text: note });
  const body = line.createDiv({ cls: 'puls-row-body' });
  fieldMessages.set(body, { el: wrap.createDiv(), wrap, hint: '' });
  setFieldError(body, null);
  return body;
}

function textInput(parent, { value, placeholder, mono, onInput, onBlur }) {
  const el = parent.createEl('input', { cls: `puls-input${mono ? ' is-mono' : ''}`, attr: { type: 'text' } });
  el.value = value || '';
  if (placeholder) el.placeholder = placeholder;
  el.addEventListener('input', () => onInput(el.value));
  if (onBlur) el.addEventListener('blur', onBlur);
  return el;
}

function textArea(parent, { value, placeholder, rows = 4, onInput, onBlur }) {
  const el = parent.createEl('textarea', { cls: 'puls-input is-multiline', attr: { rows: String(rows) } });
  el.value = value || '';
  if (placeholder) el.placeholder = placeholder;
  el.addEventListener('input', () => onInput(el.value));
  if (onBlur) el.addEventListener('blur', onBlur);
  return el;
}

// Lista systemowa w naszym wyglądzie: strzałka jest osobną ikoną, bo `appearance: none`
// zdejmuje systemową. ariaLabel dla list bez widocznej etykiety.
function select(parent, { options, value, mono, cls = '', ariaLabel, onChange }) {
  const wrap = parent.createSpan({ cls: `puls-select ${cls}`.trim() });
  const el = wrap.createEl('select', { cls: mono ? 'is-mono' : '' });
  if (ariaLabel) el.setAttr('aria-label', ariaLabel);
  icon(wrap, 'arrowDown', 14, 'puls-faint');
  for (const opt of options) {
    const o = el.createEl('option', { text: opt.label, attr: { value: opt.value } });
    if (opt.value === value) o.selected = true;
  }
  el.addEventListener('change', () => onChange(el.value));
  return el;
}

// Wiersz działający jak przycisk: klik, Enter i spacja. Klawisz tylko z samego wiersza —
// Enter na przełączniku w środku nie może przy okazji otwierać rutyny.
function activate(el, onActivate) {
  el.setAttr('tabindex', '0');
  el.addEventListener('click', onActivate);
  el.addEventListener('keydown', (e) => {
    if (e.target !== el || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    onActivate(e);
  });
}

function card(parent, cls = '') {
  return parent.createDiv({ cls: `puls-card ${cls}`.trim() });
}

// Znak stanu przebiegu bez podpisu (podpis w szczegółach przebiegu). „Pracuje” to kręcący
// się pierścień rysowany w CSS.
function runIcon(parent, statusName, size = 16) {
  const d = describeStatus(statusName);
  if (statusName === 'running') return parent.createSpan({ cls: 'puls-ring', attr: { 'aria-label': d.label } });
  const el = icon(parent, d.icon, size, `is-${d.tone}`);
  el.setAttr('aria-label', d.label);
  return el;
}

// Licznik trwającego przebiegu. Co sekundę przepisuje go karta (view.js → tickTimers),
// bo przerysowanie ekranu co sekundę gubiłoby fokus i przewinięcie.
function timer(parent, startedAt) {
  const started = parsePulsDate(startedAt);
  const el = parent.createSpan({ cls: 'puls-timer' });
  if (started) el.dataset.since = String(started.getTime());
  tickTimer(el);
  return el;
}

function tickTimer(el) {
  if (el.dataset.since) el.setText(formatClock(Date.now() - Number(el.dataset.since)));
}

function tickTimers(root) {
  root.querySelectorAll('.puls-timer').forEach(tickTimer);
}

// Dymek pod elementem `parent`. Otwarcie trzyma stan ekranu (ctx.state.pop), więc dymek
// przeżywa przerysowanie. Klik obok i Escape tylko usuwają go z drzewa: przerysowanie
// w trakcie kliknięcia podmieniłoby element, w który użytkownik właśnie celuje.
function popover(parent, ctx, { cls = '' } = {}) {
  const el = parent.createDiv({ cls: `puls-pop ${cls}`.trim() });
  ctx.onMounted(() => {
    const doc = el.ownerDocument;
    const stop = () => {
      doc.removeEventListener('pointerdown', onPointer, true);
      doc.removeEventListener('keydown', onKey, true);
    };
    const close = () => {
      stop();
      ctx.state.pop = null;
      parent.querySelectorAll('[aria-expanded="true"]').forEach((t) => t.setAttribute('aria-expanded', 'false'));
      el.remove();
    };
    const onPointer = (evt) => {
      if (!el.isConnected) { stop(); return; }
      // Przycisk, który otwiera dymek, sam zdecyduje, czy go zamknąć.
      if (el.contains(evt.target) || (evt.target.closest && evt.target.closest('[data-pop]'))) return;
      close();
    };
    const onKey = (evt) => {
      if (!el.isConnected) { stop(); return; }
      if (evt.key !== 'Escape') return;
      evt.stopPropagation();
      const trigger = parent.querySelector('[aria-expanded="true"]');
      close();
      if (trigger) trigger.focus();
    };
    doc.addEventListener('pointerdown', onPointer, true);
    doc.addEventListener('keydown', onKey, true);
  });
  return el;
}

// Przycisk otwierający dymek o nazwie `name`.
function popTrigger(el, ctx, name) {
  el.dataset.pop = name;
  el.setAttr('aria-expanded', String(ctx.state.pop === name));
  el.addEventListener('click', () => { ctx.state.pop = ctx.state.pop === name ? null : name; ctx.rerender(); });
  return el;
}

module.exports = {
  activate, icon, button, chip, chipGroup, toggle, tile, segmented, field, row, setFieldError,
  textInput, textArea, titleInput, foldRow, backButton, select, card, runIcon, timer, tickTimers, popover, popTrigger,
};
