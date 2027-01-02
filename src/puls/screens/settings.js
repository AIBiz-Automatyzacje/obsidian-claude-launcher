'use strict';

// Ekran Ustawienia: nowa wersja w nagłówku, potem praca rutyn, powiadomienia i połączenia,
// a wersja, kanał i diagnostyka pod „Więcej ustawień”. Wiersz pojawia się tylko, gdy Puls zgłasza
// odpowiednią możliwość. Sekrety powiadomień: Puls oddaje tylko maski, pełną wartość
// wpisuje się tu i od razu wysyła — Launcher jej nie trzyma.

const { Notice } = require('obsidian');
const ui = require('../ui');
const { formatRelative } = require('../format');
const { plural } = require('../calendar');
const { updateView, updateHeadline, canUpdateFromPanel, telegramState } = require('../update-model');

const CHANNEL_LABEL = { stable: 'Stabilny', beta: 'Beta' };
const CONCURRENCY_MAX = 10;
const shortRev = (rev) => (rev && rev !== 'unknown' ? String(rev).slice(0, 7) : 'nieznana');

function section(root, title) {
  const box = root.createDiv({ cls: 'puls-group' });
  box.createDiv({ cls: 'puls-group-label', text: title });
  return ui.card(box, 'puls-rows is-settings');
}

const valueRow = (card, row, text, cls = '') => ui.row(card, row).createSpan({ cls: `puls-row-value ${cls}`.trim(), text });

async function saved(promise, ctx, what) {
  const res = await promise;
  if (!res.ok) new Notice(`Nie zapisałem (${what}): ${res.message}`);
  ctx.rerender();
}

// Nowa wersja stoi w nagłówku ekranu, a przycisk w nagłówku karty. Gdy wszystko jest
// aktualne, nie ma nic: wersja i kanał są pod „Więcej ustawień”.
function renderUpdateHead(root, ctx, { update, running, fromPanel }) {
  if (!update || update.status === 'disabled') return;
  const view = updateView(update, running, { fromPanel });
  const headline = updateHeadline(update, view);
  if (!headline) return;
  const head = root.createDiv({ cls: 'puls-heading' });
  head.createDiv({ cls: 'puls-h1', text: headline.title });
  if (headline.sub) head.createDiv({ cls: 'puls-muted', text: headline.sub });
  if (!view.button) return;
  ui.button(ctx.topActions, { label: view.button.label, variant: 'primary', onClick: async () => {
    const res = await ctx.api.startUpdate();
    new Notice(res.ok ? 'Aktualizuję Pulsa. Karta połączy się ponownie po restarcie.' : `Nie wystartowałem aktualizacji: ${res.message}`);
  } });
}

// Rzadkie sprawy na dole ekranu.
function renderMore(root, ctx, { status, update, channel, notify, env }) {
  const isOpen = Boolean(ctx.state.moreOpen);
  const box = root.createDiv({ cls: 'puls-group' });
  ui.foldRow(box, { label: 'Więcej ustawień', isOpen, onClick: () => { ctx.state.moreOpen = !isOpen; ctx.rerender(); } });
  if (!isOpen) return;
  const card = ui.card(box, 'puls-rows is-settings');
  if (update && update.status === 'disabled') {
    // Instancja testowa: kanał i wersje nic tu nie znaczą, zostaje samo wyjaśnienie z Pulsa.
    ui.row(card, { label: 'Aktualizacje wyłączone', note: update.message });
  } else {
    if (update) valueRow(card, { label: 'Zainstalowana wersja' }, shortRev(update.local_revision), 'is-mono');
    if (update && update.remote_revision && update.can_update) valueRow(card, { label: 'Dostępna wersja' }, shortRev(update.remote_revision), 'is-mono');
    if (channel) {
      ui.select(ui.row(card, { label: 'Kanał aktualizacji' }), {
        options: channel.channels.map((c) => ({ value: c, label: CHANNEL_LABEL[c] || c })),
        value: channel.channel, cls: 'is-inline', ariaLabel: 'Kanał aktualizacji',
        onChange: (v) => saved(ctx.api.setUpdateChannel(v), ctx, 'kanał'),
      });
    }
  }
  if (notify && env && env.vps_configured) {
    ui.button(ui.row(card, { label: 'Powiadomienia na serwerze', note: 'Serwer dostanie te same adresy co ten komputer.' }), { label: 'Skopiuj', onClick: async () => {
      const res = await ctx.api.pushNotificationsToServer();
      new Notice(res.ok ? 'Serwer ma te same powiadomienia.' : `Nie skopiowałem: ${res.message}`);
    } });
  }
  renderDiagnostics(card, { status, env });
}

function renderWork(root, ctx, power, maxConcurrent) {
  const hasPower = Boolean(power && power.supported);
  if (!hasPower && maxConcurrent === null) return;
  const card = section(root, 'Praca rutyn');
  if (hasPower) renderPower(card, ctx, power);
  if (maxConcurrent !== null) renderConcurrency(card, ctx, maxConcurrent);
}

function renderPower(card, ctx, power) {
  const awake = power.mode !== 'off';
  const body = ui.row(card, { label: 'Nie usypiaj komputera', note: 'Uśpiony komputer nie uruchamia rutyn.' });
  ui.toggle(body, { on: awake, label: 'Nie usypiaj komputera', onChange: (on) => saved(ctx.api.setPower(on ? 'on_ac' : 'off'), ctx, 'zasilanie') });
  // Puls mówi, że blokada nie działa (np. brak uprawnień) — inaczej przełącznik by kłamał.
  if (power.error) ui.setFieldError(body, `Blokada uśpienia nie działa: ${power.error}`);
  if (!awake) return;
  ui.toggle(ui.row(card, { label: 'Także na baterii', hint: 'Szybciej rozładuje laptopa.' }), {
    on: power.mode === 'always', label: 'Także na baterii',
    onChange: (on) => saved(ctx.api.setPower(on ? 'always' : 'on_ac'), ctx, 'zasilanie'),
  });
}

function renderConcurrency(card, ctx, value) {
  const body = ui.row(card, { label: 'Rutyny naraz', note: 'Reszta czeka w kolejce.' });
  const counter = body.createDiv({ cls: 'puls-counter' });
  const set = (n) => saved(ctx.api.setConcurrency(n), ctx, 'rutyny naraz');
  ui.button(counter, { label: '−', title: 'Mniej', variant: 'quiet', disabled: value <= 1, onClick: () => set(value - 1) });
  counter.createSpan({ cls: 'puls-counter-value', text: String(value) });
  ui.button(counter, { label: '+', title: 'Więcej', variant: 'quiet', disabled: value >= CONCURRENCY_MAX, onClick: () => set(value + 1) });
}

const openValue = (body, text, isOpen, label, onClick) => {
  const btn = body.createEl('button', { cls: 'puls-row-value is-button', attr: { 'aria-label': label, 'aria-expanded': String(isOpen) } });
  btn.createSpan({ text });
  ui.icon(btn, isOpen ? 'arrowDown' : 'arrowRight', 14, 'puls-faint');
  // Klik w cały wiersz; przycisk zostaje dla klawiatury, a jego klik dochodzi tu sam.
  const line = body.closest('.puls-row-line');
  line.addClass('is-clickable');
  line.addEventListener('click', onClick);
};

// Edycja sekretu. Pole zaczyna puste: pełnej wartości karta nie zna, a puste kasuje klucz.
function renderSecretInput(body, ctx, { label, key, placeholder }) {
  const st = ctx.state;
  body.addClass('is-editing');
  const input = ui.textInput(body, { value: st.draft || '', placeholder, mono: true, onInput: (v) => { st.draft = v; } });
  input.setAttr('aria-label', label);
  ctx.onMounted(() => input.focus());
  const save = () => {
    const value = String(st.draft || '').trim();
    st.editing = null;
    st.draft = '';
    saved(ctx.api.setNotifications({ [key]: value }), ctx, label);
  };
  input.addEventListener('keydown', (evt) => { if (evt.key === 'Enter') save(); });
  ui.button(body, { label: 'Zapisz', variant: 'secondary', onClick: save });
  ui.button(body, { label: 'Anuluj', variant: 'quiet', onClick: () => { st.editing = null; ctx.rerender(); } });
}

function secretRow(card, ctx, { label, text, key, placeholder }) {
  const body = ui.row(card, { label });
  if (ctx.state.editing === key) renderSecretInput(body, ctx, { label, key, placeholder });
  else openValue(body, text, false, `Zmień: ${label}`, () => { ctx.state.editing = key; ctx.state.draft = ''; ctx.rerender(); });
}

// Na liście tylko to, czy kanał jest ustawiony. Telegram potrzebuje tokenu i czatu, więc po
// kliknięciu rozwija oba z końcówkami, po których da się je rozpoznać.
function renderNotifications(root, ctx, notify) {
  if (!notify) return;
  const st = ctx.state;
  const card = section(root, 'Powiadomienia');
  secretRow(card, ctx, { label: 'Discord', text: notify.discord.masked ? 'ustawiony' : 'nie ustawiono', key: 'discord_webhook_url', placeholder: 'https://discord.com/api/webhooks/…' });
  const isOpen = Boolean(st.telegramOpen);
  openValue(ui.row(card, { label: 'Telegram' }), telegramState(notify.telegram), isOpen, 'Zmień: Telegram', () => { st.telegramOpen = !isOpen; st.editing = null; ctx.rerender(); });
  if (!isOpen) return;
  secretRow(card, ctx, { label: 'Token bota', text: notify.telegram.masked_token || 'nie ustawiono', key: 'telegram_bot_token', placeholder: '123456:ABC…' });
  secretRow(card, ctx, { label: 'Czat', text: notify.telegram.chat_id || 'nie ustawiono', key: 'telegram_chat_id', placeholder: '123456789' });
}

function renderConnections(root, ctx, { status, env, members }) {
  const isLocal = ctx.serverKind === 'local';
  const hasMembers = Boolean(members && env && env.is_inbox_hub);
  if (!isLocal && !hasMembers) return;
  const card = section(root, 'Połączenia');
  if (isLocal) {
    const vps = status.vps_url && status.vps_url.in_use;
    const body = ui.row(card, vps ? { label: 'Serwer' } : { label: 'Serwer', note: 'Drugi Puls, który działa całą dobę.' });
    const dot = vps ? body.createSpan({ cls: 'puls-dot' }) : null;
    const label = body.createSpan({ cls: 'puls-row-value', text: vps ? vps.replace(/^https?:\/\//, '') : 'nie ustawiono' });
    // Serwer odpowiada przez internet, więc ekran na niego nie czeka: wiersz dopisuje się sam.
    if (vps) ctx.api.serverStatus().then((res) => {
      dot.addClass(res.ok ? 'is-online' : 'is-offline');
      dot.setAttr('aria-label', res.ok ? 'połączony' : 'brak połączenia');
      if (!res.ok) label.setText('brak połączenia');
    });
  }
  if (hasMembers) {
    const n = members.length;
    valueRow(card, { label: 'Skrzynka zespołu', hint: 'Zaproszenia wysyłasz z panelu Pulsa w przeglądarce.' }, `${n} ${plural(n, 'osoba', 'osoby', 'osób')}`);
  }
}

function renderDiagnostics(card, { status, env }) {
  ui.button(ui.row(card, { label: 'Diagnostyka', note: 'Do wklejenia w zgłoszeniu, bez haseł i tokenów.' }), { label: 'Kopiuj', iconName: 'copy', onClick: async () => {
    const report = {
      version: status.version, api_version: status.api_version, capabilities: status.capabilities,
      uptime: `${Math.round(status.uptime)} s`, autostart: status.autostart, repo_dir: status.repo_dir,
      vps_url: status.vps_url, env, queue_length: status.queue_length, running: (status.current_runs || []).length,
      copied: formatRelative(new Date().toISOString()),
    };
    await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
    new Notice('Skopiowano diagnostykę.');
  } });
}

const value = (res) => (res && res.ok ? res.data : null);
const skip = Promise.resolve(null);

async function renderSettings(root, ctx) {
  const pane = root.createDiv({ cls: 'puls-pane' });
  const has = (name) => ctx.has(name);
  const [status, update, channel, power, concurrency, notify, env, members] = (await Promise.all([
    ctx.api.status(),
    has('update') ? ctx.api.update() : skip,
    has('settings.update-channel') ? ctx.api.updateChannel() : skip,
    has('settings.power') ? ctx.api.power() : skip,
    has('settings.concurrency') ? ctx.api.concurrency() : skip,
    has('settings.notifications') ? ctx.api.notifications() : skip,
    ctx.api.env(),
    has('inbox.members') ? ctx.api.inboxMembers() : skip,
  ])).map(value);
  if (!ctx.isCurrent()) return;
  if (!status) {
    pane.createDiv({ cls: 'puls-form-error', text: 'Nie pobrałem stanu Pulsa.' });
    return;
  }
  renderUpdateHead(pane, ctx, { update, fromPanel: canUpdateFromPanel(status), running: (status.current_runs || []).length });
  renderWork(pane, ctx, power, concurrency ? concurrency.max_concurrent : null);
  renderNotifications(pane, ctx, notify);
  renderConnections(pane, ctx, { status, env, members: Array.isArray(members) ? members : null });
  renderMore(pane, ctx, { status, update, channel, notify, env });
}

module.exports = { renderSettings };
