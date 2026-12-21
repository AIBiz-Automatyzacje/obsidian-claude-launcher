'use strict';

// Komponenty z makiet v3 (Figma: Przycisk v3, Chip v3, Przełącznik v3, Status, Pole,
// Karta). Elementy Obsidiana (createEl/createDiv) — bez frameworka, karta jest mała.

const { iconSvg } = require('./icons');
const { describeStatus } = require('./run-status');

function icon(parent, name, size, cls = '') {
  const el = parent.createSpan({ cls: `puls-icon ${cls}`.trim() });
  // Treść SVG wyłącznie ze stałych pakietu ikon, nigdy z odpowiedzi serwera.
  el.innerHTML = iconSvg(name, size);
  return el;
}

// variant: primary | secondary | quiet | danger
// shortLabel: etykieta w układzie kompaktowym („Nowa rutyna” → „Nowa”, Figma K1/K2);
// przełącza ją CSS, pełna nazwa zostaje w aria-label.
function button(parent, { label, shortLabel, iconName, variant = 'secondary', onClick, disabled = false, title }) {
  const el = parent.createEl('button', { cls: `puls-btn is-${variant}` });
  if (iconName) icon(el, iconName, 14);
  if (label && shortLabel !== undefined) {
    el.createSpan({ cls: 'puls-label-full', text: label });
    if (shortLabel) el.createSpan({ cls: 'puls-label-short', text: shortLabel });
    el.addClass(shortLabel ? 'has-short' : 'has-icon-only');
    if (!title) el.setAttr('aria-label', label);
  } else if (label) {
    el.createSpan({ text: label });
  }
  if (!label && iconName) el.addClass('has-icon-only');
  if (title) el.setAttr('aria-label', title);
  el.disabled = Boolean(disabled);
  if (onClick) el.addEventListener('click', (evt) => { if (!el.disabled) onClick(evt); });
  return el;
}

function chip(parent, { label, active, onClick }) {
  const el = parent.createEl('button', { cls: `puls-chip${active ? ' is-active' : ''}`, text: label });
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

function select(parent, { options, value, mono, onChange }) {
  const el = parent.createEl('select', { cls: `puls-input puls-select${mono ? ' is-mono' : ''}` });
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

function status(parent, statusName) {
  const d = describeStatus(statusName);
  const el = parent.createDiv({ cls: d.tone === 'calm' ? 'puls-status' : `puls-pill is-${d.tone}` });
  icon(el, d.icon, 14);
  el.createSpan({ text: d.label });
  return el;
}

module.exports = { activate, icon, button, chip, chipGroup, toggle, field, setFieldError, textInput, textArea, select, card, status };
