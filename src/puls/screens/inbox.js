'use strict';

// Ekran Skrzynka: sprawy od zespołu i do zespołu, a po kliknięciu sprawa na cały ekran.
// Czyta notatkę, a odpowiedź, zamknięcie i pobranie pliku robi Puls na tym komputerze
// (ctx.inboxAction). Otwartą sprawę trzymają parametry ekranu: zmiana zaczyna od góry, a klik
// w ikonę Skrzynki wraca do listy.

const { MarkdownRenderer, Notice } = require('obsidian');
const ui = require('../ui');
const { formatShortDate } = require('../format');
const { openCount, isUnread, waiting, personColor, seenKey } = require('../inbox-note');
const { parseArchive } = require('../inbox-archive');
const { actionError } = require('../inbox-host');
const { plural } = require('../calendar');

function avatar(parent, { who, isMe, isAuto }, size) {
  const el = parent.createDiv({ cls: `puls-tile puls-person is-${size} is-${isMe || isAuto ? 'gray' : personColor(who)}` });
  if (isAuto) ui.icon(el, 'bot', 16);
  else el.setText(isMe ? 'Ty' : who.charAt(0) || '?');
}

async function openFile(ctx, file) {
  const { workspace } = ctx.app;
  // Skrzynka bywa przypiętą kartą: pokazujemy ją zamiast otwierać drugą.
  const open = workspace.getLeavesOfType('markdown').find((l) => (l.getViewState().state || {}).file === file.path);
  const leaf = open || workspace.getLeaf('tab');
  await leaf.openFile(file, { active: true });
  workspace.revealLeaf(leaf);
}

function openPath(ctx, path) {
  const file = ctx.app.vault.getAbstractFileByPath(path);
  if (file) openFile(ctx, file);
  else new Notice('Tego pliku nie ma już w vaulcie.');
}

// Treść pisał ktoś z zespołu. Renderuje ją Obsidian, tak samo jak w notatce.
function renderText(parent, ctx, text) {
  const el = parent.createDiv({ cls: 'puls-md' });
  MarkdownRenderer.render(ctx.app, text, el, ctx.inbox.file.path, ctx.markdownOwner()).catch((err) => {
    console.error('[puls] treść wiadomości', err);
    el.setText(text);
  });
  // Poza notatką Obsidian nie obsługuje kliknięć w linki wewnętrzne.
  el.addEventListener('click', (evt) => {
    const link = evt.target.closest && evt.target.closest('a.internal-link');
    if (!link) return;
    evt.preventDefault();
    ctx.app.workspace.openLinkText(link.getAttribute('data-href') || link.getAttribute('href'), ctx.inbox.file.path, 'tab');
  });
}

function renderAttachment(parent, ctx, att) {
  const el = parent.createDiv({ cls: 'puls-attachment' });
  ui.icon(el, 'attachment', 14, 'puls-faint');
  el.createSpan({ cls: 'puls-attachment-name', text: att.name });
  if (att.isGone) el.createSpan({ cls: 'puls-muted', text: 'wygasł' });
  else if (att.size) el.createSpan({ cls: 'puls-muted', text: att.size });
  if (att.path) {
    el.createSpan({ cls: 'puls-spacer' });
    ui.button(el, { label: 'Otwórz', variant: 'quiet', onClick: () => openPath(ctx, att.path) });
  } else if (!att.isGone && ctx.inboxHost.canAct) {
    const { downloads } = ctx.state;
    const isBusy = downloads.has(att.id);
    el.createSpan({ cls: 'puls-spacer' });
    ui.button(el, {
      label: isBusy ? 'Pobieram…' : 'Pobierz',
      iconName: 'download',
      variant: 'quiet',
      disabled: isBusy,
      onClick: async () => {
        downloads.add(att.id);
        ctx.rerender();
        const res = await ctx.inboxAction({ action: 'download', attachment_id: att.id });
        downloads.delete(att.id);
        if (!res.ok) new Notice(actionError(res, 'download'));
        ctx.rerender();
      },
    });
  }
}

function renderMessage(parent, ctx, message) {
  const el = parent.createDiv({ cls: 'puls-message' });
  avatar(el, message, 'xs');
  const body = el.createDiv({ cls: 'puls-message-body' });
  const head = body.createDiv({ cls: 'puls-message-head' });
  head.createSpan({ cls: 'puls-message-who', text: message.isAuto ? `Asystent, ${message.who}` : message.isMe ? 'Ty' : message.who });
  head.createSpan({ cls: 'puls-message-time', text: message.time });
  if (message.text) renderText(body, ctx, message.text);
  for (const att of message.attachments) renderAttachment(body, ctx, att);
}

// Ścieżka wybranego pliku: nowszy Electron daje ją przez webUtils, starszy w polu `path`.
function filePath(file) {
  const { webUtils } = require('electron');
  return webUtils && webUtils.getPathForFile ? webUtils.getPathForFile(file) : file.path;
}

function draftOf(ctx, id) {
  const { drafts } = ctx.state;
  if (!drafts.has(id)) drafts.set(id, { text: '', files: [], busy: null, error: '' });
  return drafts.get(id);
}

const itemKey = (kind, item) => `${kind}:${item.id}`;

async function runAction(ctx, item, action, body, done) {
  const draft = draftOf(ctx, item.id);
  if (draft.busy) return;
  draft.busy = action;
  draft.error = '';
  ctx.rerender();
  const res = await ctx.inboxAction({ action, thread_id: item.threadId, expected_messages: item.messages.length, ...body });
  draft.busy = null;
  if (!res.ok) {
    draft.error = actionError(res, action);
  } else {
    ctx.state.drafts.delete(item.id);
    // Notatka zmienia się chwilę po odpowiedzi Pulsa; do tego czasu chowamy sprawę sami.
    if (!res.data.warning) ctx.state.finished.add(seenKey(item));
    new Notice(res.data.warning || done);
    if (!res.data.warning && ctx.params.open === itemKey('in', item)) {
      ctx.navigate('inbox');
      return;
    }
  }
  ctx.rerender();
}

function renderActions(box, ctx, item) {
  const { canAct, message } = ctx.inboxHost;
  if (!canAct || !item.threadId) {
    if (message) box.createDiv({ cls: 'puls-muted', text: message });
    return;
  }
  const draft = draftOf(ctx, item.id);
  const isBusy = Boolean(draft.busy);
  const form = box.createDiv({ cls: 'puls-reply' });
  const canSend = () => !isBusy && Boolean(draft.text.trim() || draft.files.length);
  const send = () => {
    if (!canSend()) return;
    runAction(ctx, item, 'reply', { content: draft.text, attachments: draft.files.map((f) => f.path) },
      `Wysłane do: ${item.who}. Sprawa jest w archiwum i wróci, gdy przyjdzie odpowiedź.`);
  };
  let sendButton = null;
  const input = ui.textArea(form, {
    value: draft.text,
    placeholder: 'Napisz odpowiedź…',
    rows: 2,
    onInput: (v) => { draft.text = v; sendButton.disabled = !canSend(); },
  });
  input.setAttr('aria-label', `Odpowiedź: ${item.title}`);
  input.disabled = isBusy;
  input.addEventListener('keydown', (evt) => {
    if (evt.key === 'Enter' && (evt.metaKey || evt.ctrlKey)) { evt.preventDefault(); send(); }
  });
  for (const file of draft.files) {
    const el = form.createDiv({ cls: 'puls-attachment' });
    ui.icon(el, 'attachment', 14, 'puls-faint');
    el.createSpan({ cls: 'puls-attachment-name', text: file.name });
    el.createSpan({ cls: 'puls-spacer' });
    ui.button(el, { iconName: 'close', title: `Usuń plik ${file.name}`, variant: 'quiet', disabled: isBusy, onClick: () => { draft.files = draft.files.filter((f) => f !== file); ctx.rerender(); } });
  }
  const bar = form.createDiv({ cls: 'puls-reply-bar' });
  const picker = bar.createEl('input', { cls: 'is-hidden', attr: { type: 'file', multiple: '' } });
  picker.addEventListener('change', () => {
    for (const file of picker.files) {
      const path = filePath(file);
      if (path && !draft.files.some((f) => f.path === path)) draft.files.push({ name: file.name, path });
    }
    ctx.rerender();
  });
  ui.button(bar, { iconName: 'attachment', title: 'Dodaj plik', variant: 'quiet', disabled: isBusy, onClick: () => picker.click() });
  bar.createSpan({ cls: 'puls-spacer' });
  sendButton = ui.button(bar, { label: draft.busy === 'reply' ? 'Wysyłam…' : 'Wyślij', variant: 'primary', disabled: !canSend(), onClick: send });

  if (draft.error) box.createDiv({ cls: 'puls-form-error', text: draft.error });
}

function renderCloseButton(head, ctx, item) {
  if (item.isDone || !ctx.inboxHost.canAct || !item.threadId) return;
  const draft = draftOf(ctx, item.id);
  const isTask = item.closeLabel === 'Zrobione';
  ui.button(head, {
    label: draft.busy === 'close' ? 'Zamykam…' : item.closeLabel,
    iconName: 'tick',
    disabled: Boolean(draft.busy),
    onClick: () => runAction(ctx, item, 'close', {}, isTask ? `Zrobione. ${item.who} dostanie potwierdzenie.` : 'Sprawa jest w archiwum.'),
  });
}

const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

// Sprawa na całym ekranie: pasek z powrotem, rozmowa, odpowiedź na dole.
function renderCase(pane, ctx, { item, back, messages, isReceived = false }) {
  ctx.asSubscreen();
  pane.addClass('is-sub');
  const head = pane.createDiv({ cls: 'puls-bar puls-sub-bar' });
  ui.backButton(head, back.label, back.onClick);
  head.createDiv({ cls: 'puls-spacer' });
  if (isReceived) renderCloseButton(head, ctx, item);
  const title = pane.createDiv({ cls: 'puls-heading' });
  title.createDiv({ cls: 'puls-h1', text: item.title });
  title.createDiv({ cls: 'puls-muted', text: capitalize(item.isDone && isReceived ? `${item.type}, odhaczone` : item.type) });
  const thread = pane.createDiv({ cls: 'puls-thread' });
  for (const m of messages) renderMessage(thread, ctx, m);
  if (!isReceived || item.isDone) return;
  renderActions(pane.createDiv({ cls: 'puls-case-bottom' }), ctx, item);
}

function renderRow(list, ctx, { item, open, when, isStale, isNew }) {
  const row = list.createDiv({ cls: 'puls-item is-routine', attr: { role: 'button' } });
  avatar(row, item, 'm');
  const text = row.createDiv({ cls: 'puls-item-text' });
  const title = text.createDiv({ cls: 'puls-inbox-title' });
  title.createSpan({ cls: 'puls-item-name', text: item.title });
  if (isNew) title.createSpan({ cls: 'puls-new-dot', attr: { 'aria-label': 'Nowa' } });
  text.createDiv({ cls: 'puls-item-result', text: item.isDone ? `${item.who}, odhaczone` : item.who });
  const side = row.createDiv({ cls: 'puls-item-next' });
  side.createDiv({ cls: `puls-item-when${isStale ? ' is-attention' : ''}`, text: when });
  side.createDiv({ cls: 'puls-item-when', text: item.type });
  ui.icon(row, 'arrowRight', 14, 'puls-faint');
  ui.activate(row, () => ctx.navigate('inbox', open));
}

function section(pane, label) {
  const el = pane.createDiv({ cls: 'puls-group' });
  el.createDiv({ cls: 'puls-group-label', text: label });
  return ui.card(el, 'puls-list');
}

const MONTHS = ['Styczeń', 'Luty', 'Marzec', 'Kwiecień', 'Maj', 'Czerwiec', 'Lipiec', 'Sierpień', 'Wrzesień', 'Październik', 'Listopad', 'Grudzień'];
function monthLabel(path) {
  const [year, month] = path.slice(-10, -3).split('-');
  return `${MONTHS[Number(month) - 1] || month} ${year}`;
}

const toMessage = (m) => ({ ...m, time: m.at ? formatShortDate(m.at) : '' });
const sentMessage = (item) => ({ isMe: true, who: 'Ty', time: item.at ? formatShortDate(item.at) : '', text: item.text || item.title, attachments: [] });

async function renderArchive(pane, ctx) {
  const { inbox, state, params } = ctx;
  if (params.open) {
    const file = inbox.archives.find((f) => f.path === params.archive);
    const items = file ? parseArchive(await ctx.app.vault.cachedRead(file)) : [];
    const item = items.find((i) => itemKey('arch', i) === params.open);
    if (item) {
      renderCase(pane, ctx, { item, messages: item.messages.map(toMessage), back: { label: 'Archiwum', onClick: () => ctx.navigate('inbox', { archive: true }) } });
      return;
    }
  }
  ctx.asSubscreen();
  pane.addClass('is-sub');
  ui.backButton(pane.createDiv({ cls: 'puls-bar puls-sub-bar' }), 'Skrzynka', () => ctx.navigate('inbox'));
  pane.createDiv({ cls: 'puls-h1', text: 'Archiwum' });
  const files = inbox.archives.slice(0, state.archiveMonths);
  const months = await Promise.all(files.map(async (file) => parseArchive(await ctx.app.vault.cachedRead(file))));
  files.forEach((file, i) => {
    const list = section(pane, monthLabel(file.path));
    if (!months[i].length) list.createDiv({ cls: 'puls-inbox-empty puls-muted', text: 'Brak spraw w tym miesiącu' });
    for (const item of months[i]) renderRow(list, ctx, { item, open: { archive: file.path, open: itemKey('arch', item) }, when: item.at ? formatShortDate(item.at) : '' });
  });
  if (files.length < inbox.archives.length) {
    ui.button(pane.createDiv({ cls: 'puls-actions' }), { label: 'Pokaż starsze', onClick: () => { state.archiveMonths += 1; ctx.rerender(); } });
  }
}

async function renderInbox(root, ctx) {
  const { inbox, state, params } = ctx;
  if (!state.drafts) Object.assign(state, { drafts: new Map(), downloads: new Set(), finished: new Set(), archiveMonths: 1 });
  const pane = root.createDiv({ cls: 'puls-pane' });
  if (inbox.isBroken) {
    pane.createDiv({ cls: 'puls-form-error', text: 'Nie umiem odczytać notatki Skrzynki, bo brakuje w niej znaczników sekcji.' });
    ui.button(pane.createDiv({ cls: 'puls-actions puls-actions-start' }), { label: 'Otwórz notatkę', iconName: 'open', onClick: () => openFile(ctx, inbox.file) });
    return;
  }
  if (params.archive) {
    await renderArchive(pane, ctx);
    return;
  }
  const items = inbox.received.filter((item) => !state.finished.has(seenKey(item)));
  const back = { label: 'Skrzynka', onClick: () => ctx.navigate('inbox') };
  // Sprawa mogła zniknąć (zamknięta w notatce albo na innym urządzeniu): wtedy lista.
  const openIn = items.find((i) => itemKey('in', i) === params.open);
  if (openIn) {
    // Także wiadomość, która przyszła przy otwartej sprawie, jest już przeczytana.
    if (isUnread(openIn, ctx.inboxSeen())) ctx.markInboxSeen(openIn);
    renderCase(pane, ctx, { item: openIn, messages: openIn.messages, back, isReceived: true });
    return;
  }
  const openOut = inbox.sent.find((i) => itemKey('out', i) === params.open);
  if (openOut) {
    renderCase(pane, ctx, { item: openOut, messages: [sentMessage(openOut)], back });
    return;
  }

  const n = openCount({ received: items });
  const received = pane.createDiv({ cls: 'puls-group' });
  const head = received.createDiv({ cls: 'puls-heading' });
  head.createDiv({ cls: 'puls-h1', text: n ? `${n} ${plural(n, 'sprawa czeka', 'sprawy czekają', 'spraw czeka')} na Ciebie` : 'Nic na Ciebie nie czeka' });
  if (!items.length) head.createDiv({ cls: 'puls-muted', text: 'Nowe sprawy od zespołu pojawią się tutaj.' });
  else {
    const list = ui.card(received, 'puls-list');
    for (const item of items) renderRow(list, ctx, { item, open: { open: itemKey('in', item) }, when: item.at ? formatShortDate(item.at) : '', isNew: isUnread(item, ctx.inboxSeen()) });
  }
  if (inbox.sent.length) {
    const list = section(pane, 'Czeka na innych');
    for (const item of inbox.sent) {
      const wait = waiting(item.at);
      renderRow(list, ctx, { item, open: { open: itemKey('out', item) }, when: wait.text.replace(/^czeka ?/, ''), isStale: wait.isStale });
    }
  }
  if (inbox.archives.length) ui.foldRow(pane, { label: 'Archiwum', isLink: true, onClick: () => { state.archiveMonths = 1; ctx.navigate('inbox', { archive: true }); } });
}

module.exports = { renderInbox };
