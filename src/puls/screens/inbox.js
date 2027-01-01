'use strict';

// Ekran Skrzynka (Figma v4, M11, M13 i M14): sprawy od zespołu i do zespołu. Czyta notatkę,
// a odpowiedź, zamknięcie i pobranie pliku robi Puls na tym komputerze (ctx.inboxAction).

const { MarkdownRenderer, Notice } = require('obsidian');
const ui = require('../ui');
const { formatShortDate } = require('../format');
const { openCount, isUnread, waiting, personColor, seenKey } = require('../inbox-note');
const { parseArchive } = require('../inbox-archive');
const { actionError } = require('../inbox-host');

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
  head.createSpan({ cls: 'puls-message-who', text: message.isAuto ? `Asystent · ${message.who}` : message.isMe ? 'Ty' : message.who });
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
  const isTask = item.closeLabel === 'Zrobione';
  const row = box.createDiv({ cls: 'puls-inbox-close' });
  ui.button(row, {
    label: draft.busy === 'close' ? 'Zamykam…' : item.closeLabel,
    iconName: 'ok',
    disabled: isBusy,
    onClick: () => runAction(ctx, item, 'close', {}, isTask ? `Zrobione. ${item.who} dostanie potwierdzenie.` : 'Sprawa jest w archiwum.'),
  });
  row.createDiv({
    cls: 'puls-muted',
    text: isTask ? `${item.who} dostanie potwierdzenie, a sprawa trafi do archiwum. Odpowiedź też ją zamyka.` : 'Sprawa trafi do archiwum bez odpowiedzi.',
  });
}

function renderThread(list, ctx, { key, item, sub, when, isStale, isNew, onOpen, details }) {
  const { expanded } = ctx.state;
  const isOpen = expanded.has(key);
  const el = list.createDiv({ cls: `puls-run${isOpen ? ' is-expanded' : ''}` });
  const row = el.createDiv({ cls: 'puls-item', attr: { role: 'button', 'aria-expanded': String(isOpen) } });
  avatar(row, item, 'm');
  const text = row.createDiv({ cls: 'puls-item-text' });
  const title = text.createDiv({ cls: 'puls-inbox-title' });
  title.createSpan({ cls: 'puls-item-title', text: item.title });
  if (isNew && !isOpen) title.createSpan({ cls: 'puls-new-dot', attr: { 'aria-label': 'Nowa' } });
  text.createDiv({ cls: 'puls-item-sub', text: sub });
  row.createDiv({ cls: `puls-item-when${isStale ? ' is-attention' : ''}`, text: when });
  ui.icon(row, 'arrowDown', 14, `puls-faint puls-chevron${isOpen ? ' is-open' : ''}`);
  ui.activate(row, () => {
    if (isOpen) expanded.delete(key); else expanded.add(key);
    if (!isOpen && onOpen) onOpen();
    ctx.rerender();
  });
  if (!isOpen) return;
  const box = el.createDiv({ cls: 'puls-thread' });
  details(box);
}

function section(pane, label, count) {
  const el = pane.createDiv({ cls: 'puls-group' });
  const head = el.createDiv({ cls: 'puls-inbox-head' });
  head.createSpan({ text: label });
  if (count) head.createSpan({ cls: 'puls-muted', text: String(count) });
  return { head, list: ui.card(el, 'puls-list') };
}

function empty(list, title, note) {
  const el = list.createDiv({ cls: 'puls-inbox-empty' });
  el.createDiv({ cls: 'puls-item-title', text: title });
  if (note) el.createDiv({ cls: 'puls-muted', text: note });
}

const MONTHS = ['Styczeń', 'Luty', 'Marzec', 'Kwiecień', 'Maj', 'Czerwiec', 'Lipiec', 'Sierpień', 'Wrzesień', 'Październik', 'Listopad', 'Grudzień'];
function monthLabel(path) {
  const [year, month] = path.slice(-10, -3).split('-');
  return `${MONTHS[Number(month) - 1] || month} ${year}`;
}

async function renderArchive(pane, ctx) {
  const { inbox, state } = ctx;
  const head = pane.createDiv({ cls: 'puls-inbox-head' });
  ui.button(head, { label: 'Skrzynka', iconName: 'arrowLeft', variant: 'quiet', onClick: () => { state.isArchive = false; ctx.rerender(); } });
  const files = inbox.archives.slice(0, state.archiveMonths);
  const months = await Promise.all(files.map(async (file) => parseArchive(await ctx.app.vault.cachedRead(file))));
  files.forEach((file, i) => {
    const { list } = section(pane, monthLabel(file.path), months[i].length);
    if (!months[i].length) empty(list, 'Brak spraw w tym miesiącu');
    for (const item of months[i]) {
      renderThread(list, ctx, {
        key: `arch:${file.path}:${item.id}`,
        item,
        sub: `${item.who} · ${item.type}`,
        when: item.at ? formatShortDate(item.at) : '',
        details: (box) => item.messages.forEach((m) => renderMessage(box, ctx, { ...m, time: m.at ? formatShortDate(m.at) : '' })),
      });
    }
  });
  if (files.length < inbox.archives.length) {
    ui.button(pane.createDiv({ cls: 'puls-actions' }), { label: 'Pokaż starsze', onClick: () => { state.archiveMonths += 1; ctx.rerender(); } });
  }
}

async function renderInbox(root, ctx) {
  const { inbox, state } = ctx;
  if (!state.expanded) Object.assign(state, { expanded: new Set(), drafts: new Map(), downloads: new Set(), finished: new Set(), isArchive: false, archiveMonths: 1 });
  const pane = root.createDiv({ cls: 'puls-pane puls-inbox' });
  if (inbox.isBroken) {
    pane.createDiv({ cls: 'puls-form-error', text: 'Nie umiem odczytać notatki Skrzynki, bo brakuje w niej znaczników sekcji.' });
    ui.button(pane.createDiv({ cls: 'puls-actions puls-actions-start' }), { label: 'Otwórz notatkę', iconName: 'open', onClick: () => openFile(ctx, inbox.file) });
    return;
  }
  if (state.isArchive) {
    await renderArchive(pane, ctx);
    return;
  }
  const items = inbox.received.filter((item) => !state.finished.has(seenKey(item)));
  const received = section(pane, 'Otrzymane', openCount({ received: items }));
  if (inbox.archives.length) {
    received.head.createSpan({ cls: 'puls-spacer' });
    ui.button(received.head, { label: 'Archiwum', iconName: 'arrowRight', variant: 'quiet', onClick: () => { state.isArchive = true; state.archiveMonths = 1; ctx.rerender(); } }).addClass('is-icon-last');
  }
  if (!items.length) empty(received.list, 'Nic na Ciebie nie czeka', 'Nowe sprawy od zespołu pojawią się tutaj.');
  for (const item of items) {
    renderThread(received.list, ctx, {
      key: `in:${item.id}`,
      item,
      sub: `${item.who} · ${item.type}${item.isDone ? ' · odhaczone' : ''}`,
      when: item.at ? formatShortDate(item.at) : '',
      isNew: isUnread(item, ctx.inboxSeen()),
      onOpen: () => ctx.markInboxSeen(item),
      details: (box) => {
        item.messages.forEach((m) => renderMessage(box, ctx, m));
        if (!item.isDone) renderActions(box, ctx, item);
      },
    });
  }

  const sent = section(pane, 'Wysłane', inbox.sent.length);
  if (!inbox.sent.length) empty(sent.list, 'Nic nie czeka na innych');
  for (const item of inbox.sent) {
    const wait = waiting(item.at);
    renderThread(sent.list, ctx, {
      key: `out:${item.id}`,
      item,
      sub: `${item.who} · ${item.type}`,
      when: wait.text,
      isStale: wait.isStale,
      details: (box) => renderMessage(box, ctx, {
        isMe: true, who: 'Ty', time: item.at ? formatShortDate(item.at) : '', text: item.text || item.title, attachments: [],
      }),
    });
  }
}

module.exports = { renderInbox };
