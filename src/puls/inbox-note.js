'use strict';

// Skrzynka zespołu czytana z notatki w vaulcie (Zadania/Skrzynka.md). Notatkę pisze rutyna
// synchronizacji z repo claude-cron (scripts/inbox/inbox-pull.mjs); karta jej nie zmienia,
// akcje wysyła do Pulsa.
// Format pilnuje tam test roundtrip, a tu testdata/skrzynka.md — prawdziwy wynik tamtego kodu.

const SECTIONS = {
  received: ['%% inbox:items:start %%', '%% inbox:items:end %%'],
  sent: ['%% delegated:items:start %%', '%% delegated:items:end %%'],
};
const STALE_MS = 48 * 3600 * 1000; // ten sam próg co ⚠️ w notatce

const stripTags = (s) => s.replace(/<[^>]*>/g, '').trim();
const personName = (s) => {
  const name = String(s || '').replace(/^@/, '').trim();
  return name.charAt(0).toUpperCase() + name.slice(1);
};

// „20.12, 09:14” nie ma roku. Sprawa nie przychodzi z przyszłości, więc data późniejsza niż
// jutro jest z zeszłego roku (dzień zapasu na różnicę zegarów).
function parseNoteDate(text, now = new Date()) {
  const m = /(\d{1,2})\.(\d{1,2}),?\s+(\d{1,2}):(\d{2})/.exec(text || '');
  if (!m) return null;
  const at = (year) => new Date(year, Number(m[2]) - 1, Number(m[1]), Number(m[3]), Number(m[4]));
  const d = at(now.getFullYear());
  return d.getTime() > now.getTime() + 86400000 ? at(now.getFullYear() - 1) : d;
}

// Bloki calloutów sekcji: kolejne linie od „> [!” do pierwszej linii bez „>”.
function readBlocks(lines, [start, end]) {
  const from = lines.findIndex((l) => l.trim() === start);
  const to = lines.findIndex((l, i) => i > from && l.trim() === end);
  if (from === -1 || to === -1) return null;
  const blocks = [];
  let block = null;
  for (let i = from + 1; i < to; i++) {
    const head = /^> \[!([a-z-]+)(\|[^\]]*)?\][-+]?\s*(.*)$/.exec(lines[i]);
    if (head) {
      block = { kind: head[1], title: head[3].trim(), line: i, body: [] };
      blocks.push(block);
    } else if (block && lines[i].startsWith('>')) {
      block.body.push(lines[i].replace(/^> ?/, ''));
    } else {
      block = null;
    }
  }
  return blocks.filter((b) => b.kind !== 'inbox-ok');
}

const ID_LINE = /^%% (?:id:\S+ )?thread:(\S+) %%$/;
const threadOf = (block) => block.body.map((l) => ID_LINE.exec(l.trim())).filter(Boolean).map((m) => m[1]).pop() || null;

// Wiersz załącznika: „Pobierz — 📎 nazwa · rozmiar · mime”, po pobraniu link do pliku,
// po wygaśnięciu adnotacja.
function parseAttachment(line) {
  const marker = /%% att:(\S+) %%\s*$/.exec(line);
  if (!marker) return null;
  const span = /<span class="os-att( os-att-gone)?">📎 (.*?)<\/span>/.exec(line);
  if (!span) return null;
  const link = /\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/.exec(line);
  // Nazwa może zawierać „ · ”, więc rozmiar rozpoznajemy po jednostce, nie po pozycji.
  const meta = /^(.*?) · (\d+(?:,\d+)? (?:B|kB|MB))(?: · .*)?$/.exec(span[2]);
  return {
    id: marker[1],
    name: meta ? meta[1] : span[2],
    size: meta ? meta[2] : '',
    path: link ? link[1] : null,
    isGone: Boolean(span[1]),
  };
}

const MESSAGE = /^- <span class="os-av([^"]*)">.*?<\/span><span class="os-who">(.*?)<\/span>\s*<span class="os-time">·?\s*(.*?)<\/span>(?:\s*<span class="os-auto">.*?<\/span>)?<br>(.*)$/;

// Wcięcie dwóch spacji dokłada renderer; nagłówek wiadomości go nie ma, więc treść nie może
// udać początku następnej wiadomości.
function parseMessages(body) {
  const messages = [];
  for (const line of body) {
    const head = MESSAGE.exec(line);
    if (head) {
      const isAuto = /\bu-bot\b/.test(head[1]);
      messages.push({
        who: personName(head[2].replace(/^Asystent\s+/, '')),
        isMe: /\bme\b/.test(head[1]),
        isAuto,
        time: head[3].replace(/^0(\d:)/, '$1'),
        lines: [head[4]],
        attachments: [],
      });
      continue;
    }
    const current = messages[messages.length - 1];
    if (!current || !line.startsWith('  ')) continue;
    const text = line.slice(2);
    const attachment = parseAttachment(text);
    if (attachment) current.attachments.push(attachment);
    else current.lines.push(text.replace(/^<span class="os-src">📄 (.*)<\/span>$/, 'Źródło: $1'));
  }
  return messages.map(({ lines, ...m }) => ({ ...m, text: lines.join('\n').trim() }));
}

function parseReceived(block, now) {
  const info = block.body.find((l) => l.includes('os-meta')) || '';
  const tag = /<span class="os-tag t-(task|query|reply|close)">(.*?)<\/span>/.exec(info);
  const meta = stripTags((/<span class="os-meta">(.*?)<\/span>/.exec(info) || [])[1] || '');
  const person = /@([^·]+?)\s*·/.exec(meta);
  const checkbox = block.body.map((l) => /^- \[([ xX])\] (Zrobione|Zapoznane)\b/.exec(l)).filter(Boolean).pop();
  const threadId = threadOf(block);
  return {
    id: threadId || `linia-${block.line}`,
    threadId,
    closeLabel: checkbox ? checkbox[2] : 'Zapoznane',
    title: block.title,
    who: personName(person ? person[1] : ''),
    type: tag ? tag[2].replace(/^[^\p{L}]+/u, '') : 'wiadomość',
    at: parseNoteDate(meta, now),
    // Odhaczone w notatce, ale synchronizacja jeszcze tego nie wysłała.
    isDone: Boolean(checkbox) && checkbox[1] !== ' ',
    messages: parseMessages(block.body),
  };
}

function parseSent(block, now) {
  const since = /^(.*?)\s*<span class="os-since">(.*?)<\/span>\s*$/.exec(block.title);
  const head = since ? since[1] : stripTags(block.title);
  const cut = head.lastIndexOf(' · @');
  return {
    id: threadOf(block) || `linia-${block.line}`,
    title: (cut === -1 ? head : head.slice(0, cut)).replace(/^(?:📝|❓|💬|✅)\s*/u, ''),
    who: personName(cut === -1 ? '' : head.slice(cut + 3)),
    type: { '📝': 'zadanie', '❓': 'pytanie', '💬': 'odpowiedź', '✅': 'zamknięcie' }[[...head][0]] || 'wiadomość',
    at: parseNoteDate(since ? since[2] : '', now),
    text: block.body.filter((l) => !l.includes('class="os-wait') && !ID_LINE.test(l.trim())).join('\n').trim(),
  };
}

// null = to nie jest notatka Skrzynki (brak znaczników obu sekcji).
function parseInboxNote(content, now = new Date()) {
  const lines = String(content || '').split(/\r?\n/);
  const received = readBlocks(lines, SECTIONS.received);
  const sent = readBlocks(lines, SECTIONS.sent);
  if (!received || !sent) return null;
  return { received: received.map((b) => parseReceived(b, now)), sent: sent.map((b) => parseSent(b, now)) };
}

const openCount = (inbox) => (inbox ? inbox.received.filter((t) => !t.isDone).length : 0);

// „nowe” w notatce znika po minucie, przy następnej synchronizacji, więc kropkę liczymy sami:
// jest do pierwszego otwarcia sprawy. Kolejna wiadomość zmienia klucz i kropka wraca.
const seenKey = (item) => `${item.id}:${item.messages.length}`;
const isUnread = (item, seen) => !item.isDone && !seen.includes(seenKey(item));

// Zapominamy sprawy, których już nie ma, żeby data.json nie rósł bez końca.
function markSeen(seen, item, received) {
  const current = new Set(received.map(seenKey));
  return [...new Set([...seen.filter((k) => current.has(k)), seenKey(item)])];
}

// Liczone z daty wysłania, nie z tekstu w notatce: ten starzeje się między synchronizacjami.
function waiting(at, now = new Date()) {
  if (!at) return { text: 'czeka', isStale: false };
  const ms = Math.max(0, now.getTime() - at.getTime());
  const h = Math.floor(ms / 3600000);
  const d = Math.floor(h / 24);
  const text = ms < 3600000 ? `czeka ${Math.max(1, Math.floor(ms / 60000))} min` : d < 1 ? `czeka ${h} godz.` : d === 1 ? 'czeka 1 dzień' : `czeka ${d} dni`;
  return { text, isStale: ms >= STALE_MS };
}

const COLORS = ['pink', 'blue', 'teal', 'olive', 'violet'];

// Ta sama osoba ma zawsze ten sam kolor, bez zapisywania czegokolwiek.
function personColor(name) {
  let sum = 0;
  for (const c of String(name).toLowerCase()) sum = (sum * 31 + c.codePointAt(0)) % 9973;
  return COLORS[sum % COLORS.length];
}

module.exports = { parseInboxNote, parseNoteDate, openCount, isUnread, markSeen, waiting, personColor, personName, seenKey };
