'use strict';

// Archiwum Skrzynki: plik na miesiąc (Zasoby/inbox-archive/2026-12.md), pisze go
// `renderArchiveThread` w claude-cron (scripts/inbox/inbox-push.mjs). Karta tylko czyta.

const { personName } = require('./inbox-note');

const HEAD = /^> \[!note\]-?\s+\S+\s+@(.+?) → @(.+?) · (.+)$/;
const TITLE = /^\*\*(.+?):\*\* (.*)$/;
const MESSAGE = /^- \*\*@(.+?)\*\* · (\d{1,2}\.\d{1,2}\.\d{4}, \d{1,2}:\d{2}) — (.*)$/;
const CLOSED = /^_archived (.+?) by @(.*)_$/;
const AUTO = /^🤖 auto-odpowiedź asystenta:?\s*/;

function parseArchiveDate(text) {
  const m = /(\d{1,2})\.(\d{1,2})\.(\d{4}),?\s+(\d{1,2}):(\d{2})/.exec(text || '');
  return m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4]), Number(m[5])) : null;
}

function parseThread(head, body, line) {
  const closed = body.map((l) => CLOSED.exec(l)).filter(Boolean).pop();
  const me = closed ? closed[2] : null;
  const title = TITLE.exec(body[0] || '');
  const messages = [];
  for (const text of body.slice(1)) {
    const m = MESSAGE.exec(text);
    if (m) {
      const isAuto = AUTO.test(m[3]);
      messages.push({ who: personName(m[1]), isMe: !isAuto && m[1] === me, isAuto, at: parseArchiveDate(m[2]), lines: [m[3].replace(AUTO, '')], attachments: [] });
    } else if (messages.length && text.startsWith('  ')) {
      messages[messages.length - 1].lines.push(text.slice(2));
    }
  }
  return {
    id: `${line}`,
    title: title ? title[2] : '',
    type: title ? title[1].toLowerCase() : 'wiadomość',
    who: personName(head[1] === me ? head[2] : head[1]),
    at: closed ? parseArchiveDate(closed[1]) : parseArchiveDate(head[3]),
    messages: messages.map(({ lines, ...m }) => ({ ...m, text: lines.join('\n').trim() })),
  };
}

// Najnowsze na górze. Dopiski użytkownika i nieznane bloki pomijamy.
function parseArchive(content) {
  const lines = String(content || '').split(/\r?\n/);
  const threads = [];
  for (let i = 0; i < lines.length; i++) {
    const head = HEAD.exec(lines[i]);
    if (!head) continue;
    const line = i;
    const body = [];
    while (i + 1 < lines.length && lines[i + 1].startsWith('>') && !HEAD.test(lines[i + 1])) body.push(lines[++i].replace(/^> ?/, ''));
    threads.push(parseThread(head, body, line));
  }
  return threads.sort((a, b) => (b.at || 0) - (a.at || 0));
}

module.exports = { parseArchive };
