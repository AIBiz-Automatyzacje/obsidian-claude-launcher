'use strict';

// Ekran Ustawienia (Figma 5): aktualizacje, zasilanie, rutyny naraz, powiadomienia,
// skrzynka zespołu, serwer, diagnostyka. Sekcja pojawia się tylko, gdy Puls zgłasza
// odpowiednią możliwość. Sekrety powiadomień: Puls oddaje tylko maski, pełną wartość
// wpisuje się tu i od razu wysyła — Launcher jej nie trzyma.

const { Notice } = require('obsidian');
const ui = require('../ui');
const { formatRelative } = require('../format');
const { plural } = require('../calendar');
const { updateView } = require('../update-model');

const CHANNEL_LABEL = { stable: 'Stabilny', beta: 'Beta' };
const CONCURRENCY_MAX = 10;
const shortRev = (rev) => (rev && rev !== 'unknown' ? String(rev).slice(0, 7) : 'nieznana');

function section(root, { title, desc }) {
  const box = root.createDiv({ cls: 'puls-set-section' });
  const head = box.createDiv({ cls: 'puls-set-head' });
  head.createDiv({ cls: 'puls-set-title', text: title });
  if (desc) head.createDiv({ cls: 'puls-muted', text: desc });
  return box;
}

function settingRow(parent, label, hint) {
  const row = parent.createDiv({ cls: 'puls-set-row' });
  const text = row.createDiv({ cls: 'puls-grow' });
  text.createDiv({ text: label });
  if (hint) text.createDiv({ cls: 'puls-muted', text: hint });
  return row;
}

async function saved(promise, ctx, what) {
  const res = await promise;
  if (!res.ok) new Notice(`Nie zapisałem (${what}): ${res.message}`);
  ctx.rerender();
}

function renderUpdates(root, ctx, { update, channel, running }) {
  const view = updateView(update, running);
  const box = section(root, { title: 'Aktualizacje', desc: view.desc });
  // Instancja testowa: kanał i wersje nic tu nie znaczą, zostaje samo wyjaśnienie z Pulsa.
  if (update && update.status === 'disabled') {
    const info = box.createDiv({ cls: 'puls-banner' });
    ui.icon(info, 'quiet', 16);
    info.createDiv({ cls: 'puls-grow', text: update.message });
    return;
  }
  const row = box.createDiv({ cls: 'puls-bar puls-set-wrap' });
  if (channel) {
    row.createSpan({ cls: 'puls-label-inline', text: 'Kanał' });
    ui.select(row, {
      options: channel.channels.map((c) => ({ value: c, label: CHANNEL_LABEL[c] || c })),
      value: channel.channel,
      onChange: (v) => saved(ctx.api.setUpdateChannel(v), ctx, 'kanał'),
    }).addClass('puls-filter-select');
  }
  row.createDiv({ cls: 'puls-spacer' });
  if (!update) return;
  row.createSpan({ cls: 'puls-muted', text: `Zainstalowana ${shortRev(update.local_revision)}` });
  if (update.remote_revision && update.can_update) row.createSpan({ cls: 'puls-muted', text: `Dostępna ${shortRev(update.remote_revision)}` });
  const banner = box.createDiv({ cls: `puls-banner${update.can_update ? ' is-accent' : ''}` });
  // Ptaszek tylko, gdy naprawdę wszystko gra — nieudane sprawdzenie to nie „najnowsza wersja”.
  const hasDoubt = !update.can_update && update.status !== 'current';
  ui.icon(banner, update.can_update ? 'clock' : hasDoubt ? 'attention' : 'ok', 16, hasDoubt ? 'is-attention' : '');
  const text = banner.createDiv({ cls: 'puls-grow' });
  text.createDiv({ text: update.message });
  for (const note of view.notes) text.createDiv({ cls: 'puls-muted', text: note });
  if (!view.button) return;
  ui.button(banner, { label: view.button.label, shortLabel: view.button.shortLabel, variant: 'primary', onClick: async () => {
    const res = await ctx.api.startUpdate();
    new Notice(res.ok ? 'Aktualizuję Pulsa. Karta połączy się ponownie po restarcie.' : `Nie wystartowałem aktualizacji: ${res.message}`);
  } });
}

function renderPower(root, ctx, power) {
  if (!power || !power.supported) return;
  const box = section(root, { title: 'Zasilanie', desc: 'Uśpiony komputer nie uruchamia rutyn. Te ustawienia działają tylko na tym komputerze.' });
  const awake = power.mode !== 'off';
  ui.toggle(settingRow(box, 'Nie usypiaj komputera'), {
    on: awake, label: 'Nie usypiaj komputera',
    onChange: (on) => saved(ctx.api.setPower(on ? 'on_ac' : 'off'), ctx, 'zasilanie'),
  });
  // Puls mówi, że blokada nie działa (np. brak uprawnień) — inaczej przełącznik by kłamał.
  if (power.error) box.createDiv({ cls: 'puls-form-error', text: `Blokada uśpienia nie działa: ${power.error}` });
  if (!awake) return;
  ui.toggle(settingRow(box, 'Także na baterii', 'Szybciej rozładuje laptopa'), {
    on: power.mode === 'always', label: 'Także na baterii',
    onChange: (on) => saved(ctx.api.setPower(on ? 'always' : 'on_ac'), ctx, 'zasilanie'),
  });
}

function renderConcurrency(root, ctx, value) {
  if (value === null) return;
  const box = section(root, { title: 'Rutyny naraz', desc: 'Ile rutyn może pracować jednocześnie. Wszystkie korzystają ze wspólnego limitu konta.' });
  const counter = box.createDiv({ cls: 'puls-counter' });
  const set = (n) => saved(ctx.api.setConcurrency(n), ctx, 'rutyny naraz');
  ui.button(counter, { label: '−', title: 'Mniej', variant: 'quiet', disabled: value <= 1, onClick: () => set(value - 1) });
  counter.createSpan({ cls: 'puls-counter-value', text: String(value) });
  ui.button(counter, { iconName: 'plus', title: 'Więcej', variant: 'quiet', disabled: value >= CONCURRENCY_MAX, onClick: () => set(value + 1) });
}

// Wiersz sekretu: maska z Pulsa i „Zmień” → pole + Zapisz. Puste pole = usunięcie.
function secretRow(box, ctx, { label, masked, key, placeholder }) {
  const row = box.createDiv({ cls: 'puls-set-row' });
  row.createDiv({ cls: 'puls-set-label', text: label });
  const editing = ctx.state.editing === key;
  if (!editing) {
    row.createDiv({ cls: 'puls-input is-mono puls-grow puls-readonly', text: masked || 'nie ustawiono' });
    ui.button(row, { label: 'Zmień', onClick: () => { ctx.state.editing = key; ctx.state.draft = ''; ctx.rerender(); } });
    return;
  }
  const input = ui.textInput(row.createDiv({ cls: 'puls-grow' }), { value: ctx.state.draft || '', placeholder, mono: true, onInput: (v) => { ctx.state.draft = v; } });
  ctx.onMounted(() => input.focus());
  ui.button(row, { label: 'Zapisz', variant: 'primary', onClick: () => {
    const value = String(ctx.state.draft || '').trim();
    ctx.state.editing = null;
    ctx.state.draft = '';
    saved(ctx.api.setNotifications({ [key]: value }), ctx, label);
  } });
  ui.button(row, { label: 'Anuluj', variant: 'quiet', onClick: () => { ctx.state.editing = null; ctx.rerender(); } });
}

function renderNotifications(root, ctx, notify, env) {
  if (!notify) return;
  const box = section(root, { title: 'Powiadomienia', desc: 'Gdzie Puls daje znać o wynikach i problemach. Kiedy pisze, ustawiasz w każdej rutynie.' });
  secretRow(box, ctx, { label: 'Discord', masked: notify.discord.masked, key: 'discord_webhook_url', placeholder: 'https://discord.com/api/webhooks/…' });
  secretRow(box, ctx, { label: 'Telegram (token)', masked: notify.telegram.masked_token, key: 'telegram_bot_token', placeholder: '123456:ABC…' });
  secretRow(box, ctx, { label: 'Telegram (czat)', masked: notify.telegram.chat_id, key: 'telegram_chat_id', placeholder: '123456789' });
  if (!env || !env.vps_configured) return;
  const actions = box.createDiv({ cls: 'puls-actions puls-actions-start' });
  ui.button(actions, { label: 'Skopiuj na serwer', onClick: async () => {
    const res = await ctx.api.pushNotificationsToServer();
    new Notice(res.ok ? 'Serwer ma te same powiadomienia.' : `Nie skopiowałem: ${res.message}`);
  } });
}

function renderInbox(root, members, env) {
  if (!members || !env || !env.is_inbox_hub) return;
  const box = section(root, { title: 'Skrzynka zespołu', desc: 'Zadania i wiadomości między asystentami osób w zespole.' });
  const n = members.length;
  settingRow(box, n ? `${n} ${plural(n, 'osoba', 'osoby', 'osób')} w zespole` : 'Zespół jest jeszcze pusty', 'Zaproszenia wysyłasz z panelu Pulsa w przeglądarce.');
}

function renderServer(root, ctx, status, serverOk) {
  const vps = status.vps_url && status.vps_url.in_use;
  if (ctx.serverKind !== 'local') return;
  const box = section(root, { title: 'Serwer', desc: 'Drugi Puls, który działa całą dobę.' });
  const row = box.createDiv({ cls: 'puls-set-row' });
  row.createDiv({ cls: 'puls-set-label', text: 'Adres serwera' });
  row.createDiv({ cls: 'puls-input is-mono puls-grow puls-readonly', text: vps || 'nie ustawiono' });
  if (!vps) return;
  const state = row.createDiv({ cls: 'puls-inline puls-muted' });
  state.createSpan({ cls: `puls-dot ${serverOk ? 'is-online' : 'is-offline'}` });
  state.createSpan({ text: serverOk ? 'połączony' : 'brak połączenia' });
}

function renderDiagnostics(root, status, env) {
  const box = section(root, { title: 'Diagnostyka', desc: 'Wersje, ścieżki i stan Pulsa do wklejenia w zgłoszeniu. Bez haseł i tokenów.' });
  ui.button(box, { label: 'Kopiuj', iconName: 'copy', onClick: async () => {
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
  const serverOk = env && env.vps_configured && ctx.serverKind === 'local' ? Boolean(value(await ctx.api.serverStatus())) : false;
  if (!ctx.isCurrent()) return;
  renderUpdates(pane, ctx, { update, channel, running: (status.current_runs || []).length });
  renderPower(pane, ctx, power);
  renderConcurrency(pane, ctx, concurrency ? concurrency.max_concurrent : null);
  renderNotifications(pane, ctx, notify, env);
  renderInbox(pane, Array.isArray(members) ? members : null, env);
  renderServer(pane, ctx, status, serverOk);
  renderDiagnostics(pane, status, env);
}

module.exports = { renderSettings };
