'use strict';

// Ekran Skrzynka (Figma v4, M11, M12 i M14): sprawy od zespołu i do zespołu, tylko do
// czytania. Odpowiedź i odhaczenie zostają w notatce (decyzja Kacpra: wariant A).

const { MarkdownRenderer, Notice } = require('obsidian');
const ui = require('../ui');
const { formatShortDate } = require('../format');
const { openCount, waiting, personColor } = require('../inbox-note');

function avatar(parent, { who, isMe, isAuto }, size) {
  const el = parent.createDiv({ cls: `puls-tile puls-person is-${size} is-${isMe || isAuto ? 'gray' : personColor(who)}` });
  if (isAuto) ui.icon(el, 'bot', 16);
  else el.setText(isMe ? 'Ty' : who.charAt(0) || '?');
}

async function openFile(ctx, file, line) {
  const { workspace } = ctx.app;
  // Skrzynka bywa przypiętą kartą: pokazujemy ją zamiast otwierać drugą.
  const open = workspace.getLeavesOfType('markdown').find((l) => (l.getViewState().state || {}).file === file.path);
  const leaf = open || workspace.getLeaf('tab');
  await leaf.openFile(file, { active: true, ...(line === undefined ? {} : { eState: { line } }) });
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
  if (!att.path) return;
  el.createSpan({ cls: 'puls-spacer' });
  ui.button(el, { label: 'Otwórz', variant: 'quiet', onClick: () => openPath(ctx, att.path) });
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

function renderThread(list, ctx, { key, item, sub, when, isStale, isNew, details }) {
  const { expanded, seen } = ctx.state;
  const isOpen = expanded.has(key);
  const el = list.createDiv({ cls: `puls-run${isOpen ? ' is-expanded' : ''}` });
  const row = el.createDiv({ cls: 'puls-item', attr: { role: 'button', 'aria-expanded': String(isOpen) } });
  avatar(row, item, 'm');
  const text = row.createDiv({ cls: 'puls-item-text' });
  const title = text.createDiv({ cls: 'puls-inbox-title' });
  title.createSpan({ cls: 'puls-item-title', text: item.title });
  // Kropka znika po otwarciu: notatka zna „nowe” tylko z ostatniej synchronizacji.
  const seenKey = `${key}:${item.messages ? item.messages.length : 0}`;
  if (isOpen) seen.add(seenKey);
  if (isNew && !seen.has(seenKey)) title.createSpan({ cls: 'puls-new-dot', attr: { 'aria-label': 'Nowa' } });
  text.createDiv({ cls: 'puls-item-sub', text: sub });
  row.createDiv({ cls: `puls-item-when${isStale ? ' is-attention' : ''}`, text: when });
  ui.icon(row, 'arrowDown', 14, `puls-faint puls-chevron${isOpen ? ' is-open' : ''}`);
  ui.activate(row, () => {
    if (isOpen) expanded.delete(key); else expanded.add(key);
    ctx.rerender();
  });
  if (!isOpen) return;
  const box = el.createDiv({ cls: 'puls-thread' });
  details(box);
  ui.button(box, { label: 'Otwórz w notatce', iconName: 'open', onClick: () => openFile(ctx, ctx.inbox.file, item.line) });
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

async function renderInbox(root, ctx) {
  const { inbox, state } = ctx;
  if (!state.expanded) state.expanded = new Set();
  if (!state.seen) state.seen = new Set();
  const pane = root.createDiv({ cls: 'puls-pane puls-inbox' });
  if (inbox.isBroken) {
    pane.createDiv({ cls: 'puls-form-error', text: 'Nie umiem odczytać notatki Skrzynki, bo brakuje w niej znaczników sekcji.' });
    ui.button(pane.createDiv({ cls: 'puls-actions puls-actions-start' }), { label: 'Otwórz notatkę', iconName: 'open', onClick: () => openFile(ctx, inbox.file) });
    return;
  }
  const received = section(pane, 'Otrzymane', openCount(inbox));
  if (inbox.archive) {
    received.head.createSpan({ cls: 'puls-spacer' });
    ui.button(received.head, { label: 'Archiwum', iconName: 'arrowRight', variant: 'quiet', onClick: () => openFile(ctx, inbox.archive) }).addClass('is-icon-last');
  }
  if (!inbox.received.length) empty(received.list, 'Nic na Ciebie nie czeka', 'Nowe sprawy od zespołu pojawią się tutaj.');
  for (const item of inbox.received) {
    renderThread(received.list, ctx, {
      key: `in:${item.id}`,
      item,
      sub: `${item.who} · ${item.type}${item.isDone ? ' · odhaczone' : ''}`,
      when: item.at ? formatShortDate(item.at) : '',
      isNew: item.isNew && !item.isDone,
      details: (box) => item.messages.forEach((m) => renderMessage(box, ctx, m)),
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
