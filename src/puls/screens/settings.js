'use strict';

// Ekran Ustawienia (Figma v4, M8): grupy wierszy etykieta–wartość — aktualizacje, praca
// rutyn, powiadomienia, połączenia. Wiersz pojawia się tylko, gdy Puls zgłasza
// odpowiednią możliwość. Sekrety powiadomień: Puls oddaje tylko maski, pełną wartość
// wpisuje się tu i od razu wysyła — Launcher jej nie trzyma.

const { Notice } = require('obsidian');
const ui = require('../ui');
const { formatRelative } = require('../format');
const { plural } = require('../calendar');
const { updateView, canUpdateFromPanel } = require('../update-model');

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

function renderUpdates(root, ctx, { update, channel, running, fromPanel }) {
  if (!update && !channel) return;
  const card = section(root, 'Aktualizacje');
  // Instancja testowa: kanał i wersje nic tu nie znaczą, zostaje samo wyjaśnienie z Pulsa.
  if (update && update.status === 'disabled') {
    ui.row(card, { label: 'Wyłączone', note: update.message });
    return;
  }
  if (update) {
    const view = updateView(update, running, { fromPanel });
    // Znak zapytania zamiast spokoju, gdy sprawdzenie się nie udało — to nie „najnowsza wersja”.
    const hasDoubt = update.status !== 'current' && (!update.can_update || !fromPanel);
    const body = ui.row(card, { label: update.message, note: [...view.notes, update.can_update && !view.notes.length ? view.desc : ''].filter(Boolean).join(' ') });
    if (view.button) {
      ui.button(body, { label: view.button.label, shortLabel: view.button.shortLabel, variant: 'primary', onClick: async () => {
        const res = await ctx.api.startUpdate();
        new Notice(res.ok ? 'Aktualizuję Pulsa. Karta połączy się ponownie po restarcie.' : `Nie wystartowałem aktualizacji: ${res.message}`);
      } });
    } else {
      ui.icon(body, hasDoubt ? 'attention' : 'ok', 16, hasDoubt ? 'is-attention' : 'is-calm');
    }
    valueRow(card, { label: 'Zainstalowana wersja' }, shortRev(update.local_revision), 'is-mono');
    if (update.remote_revision && update.can_update) valueRow(card, { label: 'Dostępna wersja' }, shortRev(update.remote_revision), 'is-mono');
  }
  if (channel) {
    ui.select(ui.row(card, { label: 'Kanał' }), {
      options: channel.channels.map((c) => ({ value: c, label: CHANNEL_LABEL[c] || c })),
      value: channel.channel, cls: 'is-inline', ariaLabel: 'Kanał aktualizacji',
      onChange: (v) => saved(ctx.api.setUpdateChannel(v), ctx, 'kanał'),
    });
  }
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
  ui.toggle(ui.row(card, { label: 'Także na baterii', note: 'Szybciej rozładuje laptopa.' }), {
    on: power.mode === 'always', label: 'Także na baterii',
    onChange: (on) => saved(ctx.api.setPower(on ? 'always' : 'on_ac'), ctx, 'zasilanie'),
  });
}

function renderConcurrency(card, ctx, value) {
  const body = ui.row(card, { label: 'Rutyny naraz', note: 'Reszta czeka w kolejce. Wszystkie dzielą limit konta.' });
  const counter = body.createDiv({ cls: 'puls-counter' });
  const set = (n) => saved(ctx.api.setConcurrency(n), ctx, 'rutyny naraz');
  ui.button(counter, { label: '−', title: 'Mniej', variant: 'quiet', disabled: value <= 1, onClick: () => set(value - 1) });
  counter.createSpan({ cls: 'puls-counter-value', text: String(value) });
  ui.button(counter, { label: '+', title: 'Więcej', variant: 'quiet', disabled: value >= CONCURRENCY_MAX, onClick: () => set(value + 1) });
}

// Wiersz sekretu: maska z Pulsa; klik zamienia ją w pole. Puste pole = usunięcie.
function secretRow(card, ctx, { label, masked, key, placeholder }) {
  const st = ctx.state;
  const body = ui.row(card, { label });
  if (st.editing !== key) {
    const btn = body.createEl('button', { cls: 'puls-row-value is-button is-mono', attr: { 'aria-label': `Zmień: ${label}` } });
    btn.createSpan({ text: masked || 'nie ustawiono' });
    ui.icon(btn, 'arrowRight', 14, 'puls-faint');
    btn.addEventListener('click', () => { st.editing = key; st.draft = ''; ctx.rerender(); });
    return;
  }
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
  ui.button(body, { label: 'Zapisz', variant: 'primary', onClick: save });
  ui.button(body, { label: 'Anuluj', variant: 'quiet', onClick: () => { st.editing = null; ctx.rerender(); } });
}

function renderNotifications(root, ctx, notify, env) {
  if (!notify) return;
  const card = section(root, 'Powiadomienia');
  secretRow(card, ctx, { label: 'Discord', masked: notify.discord.masked, key: 'discord_webhook_url', placeholder: 'https://discord.com/api/webhooks/…' });
  secretRow(card, ctx, { label: 'Telegram, token bota', masked: notify.telegram.masked_token, key: 'telegram_bot_token', placeholder: '123456:ABC…' });
  secretRow(card, ctx, { label: 'Telegram, czat', masked: notify.telegram.chat_id, key: 'telegram_chat_id', placeholder: '123456789' });
  if (!env || !env.vps_configured) return;
  ui.button(ui.row(card, { label: 'Te same na serwerze' }), { label: 'Skopiuj', onClick: async () => {
    const res = await ctx.api.pushNotificationsToServer();
    new Notice(res.ok ? 'Serwer ma te same powiadomienia.' : `Nie skopiowałem: ${res.message}`);
  } });
}

function renderConnections(root, ctx, { status, env, members }) {
  const card = section(root, 'Połączenia');
  if (ctx.serverKind === 'local') {
    const vps = status.vps_url && status.vps_url.in_use;
    const body = ui.row(card, { label: 'Serwer', note: vps || 'Drugi Puls, który działa całą dobę.' });
    const dot = vps ? body.createSpan({ cls: 'puls-dot' }) : null;
    const label = body.createSpan({ cls: 'puls-row-value', text: vps ? 'sprawdzam…' : 'nie ustawiono' });
    // Serwer odpowiada przez internet, więc ekran na niego nie czeka: wiersz dopisuje się sam.
    if (vps) ctx.api.serverStatus().then((res) => {
      dot.addClass(res.ok ? 'is-online' : 'is-offline');
      label.setText(res.ok ? 'połączony' : 'brak połączenia');
    });
  }
  if (members && env && env.is_inbox_hub) {
    const n = members.length;
    valueRow(card, { label: 'Skrzynka zespołu', note: 'Zaproszenia wysyłasz z panelu Pulsa w przeglądarce.' }, `${n} ${plural(n, 'osoba', 'osoby', 'osób')}`);
  }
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
  renderUpdates(pane, ctx, { update, channel, fromPanel: canUpdateFromPanel(status), running: (status.current_runs || []).length });
  renderWork(pane, ctx, power, concurrency ? concurrency.max_concurrent : null);
  renderNotifications(pane, ctx, notify, env);
  renderConnections(pane, ctx, { status, env, members: Array.isArray(members) ? members : null });
}

module.exports = { renderSettings };
