'use strict';

// Harmonogram rutyny: wybór klikami (Codziennie / W dni robocze / Co tydzień / Co N minut /
// Co godzinę) zamieniany na wyrażenie cron, które rozumie Puls (croner, 5 pól), i opis
// zdaniem („W dni robocze o 8:30”). Cron, którego nie da się przedstawić klikami, zostaje
// „własnym” — pokazujemy go wprost, nigdy po cichu nie przepisujemy.

// Indeksy jak w cronie: 0 = niedziela. Skróty do chipów (kolejność od poniedziałku),
// liczba mnoga do zdań („W poniedziałki, środy i piątki o 2:00” — makieta 10b).
const DAY_SHORT = ['Nd', 'Pon', 'Wt', 'Śr', 'Czw', 'Pt', 'Sob'];
const DAY_PLURAL = ['niedziele', 'poniedziałki', 'wtorki', 'środy', 'czwartki', 'piątki', 'soboty'];
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
// „Co N minut” tylko dla dzielników 60 (makieta 11c): `*/7` w cronie startuje od pełnej
// godziny, więc ostatni odstęp w godzinie byłby krótszy (…:56 → :00). Inne */N = własny.
const INTERVAL_MINUTES = [1, 2, 3, 4, 5, 6, 10, 12, 15, 20, 30];

function normalizeDays(days) {
  const set = new Set((days || []).map((d) => Number(d) % 7).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6));
  return WEEK_ORDER.filter((d) => set.has(d));
}

function joinPolish(items) {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} i ${items[items.length - 1]}`;
}

const pad = (n) => String(n).padStart(2, '0');
const isInt = (s, min, max) => /^\d+$/.test(s) && Number(s) >= min && Number(s) <= max;

function parseTime(text) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(text || '').trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return { hour: Number(m[1]), minute: Number(m[2]) };
}

function buildCron(spec) {
  switch (spec.kind) {
    case 'manual': return '';
    case 'daily':
    case 'weekdays':
    case 'weekly': {
      const t = parseTime(spec.time);
      if (!t) return null;
      let dow = spec.kind === 'daily' ? '*' : '1-5';
      if (spec.kind === 'weekly') {
        const raw = spec.days || [];
        if (!raw.length || !raw.every((d) => Number.isInteger(Number(d)) && Number(d) >= 0 && Number(d) <= 6)) return null;
        const days = normalizeDays(raw);
        dow = [...days].sort((x, y) => x - y).join(',');
      }
      return `${t.minute} ${t.hour} * * ${dow}`;
    }
    case 'interval': {
      const n = Number(spec.minutes);
      return INTERVAL_MINUTES.includes(n) ? `*/${n} * * * *` : null;
    }
    case 'hourly': {
      const n = spec.minute === undefined ? 0 : spec.minute;
      return Number.isInteger(n) && n >= 0 && n <= 59 ? `${n} * * * *` : null;
    }
    case 'custom': return String(spec.cron || '').trim() || null;
    default: return null;
  }
}

function parseCron(expr) {
  const text = String(expr || '').trim();
  if (!text) return { kind: 'manual' };
  const f = text.split(/\s+/);
  if (f.length !== 5) return { kind: 'custom', cron: text };
  const [mi, h, dom, mon, dow] = f;
  if (dom !== '*' || mon !== '*') return { kind: 'custom', cron: text };
  if (/^\*\/\d+$/.test(mi) && h === '*' && dow === '*' && INTERVAL_MINUTES.includes(Number(mi.slice(2)))) {
    return { kind: 'interval', minutes: Number(mi.slice(2)) };
  }
  if (isInt(mi, 0, 59) && h === '*' && dow === '*') return { kind: 'hourly', minute: Number(mi) };
  if (isInt(mi, 0, 59) && isInt(h, 0, 23)) {
    const time = `${h}:${pad(mi)}`;
    if (dow === '*') return { kind: 'daily', time };
    if (dow === '1-5') return { kind: 'weekdays', time };
    if (/^\d(,\d)*$/.test(dow) && dow.split(',').every((d) => isInt(d, 0, 7))) {
      return { kind: 'weekly', days: normalizeDays(dow.split(',')), time };
    }
  }
  return { kind: 'custom', cron: text };
}

// Najczęstsze harmonogramy, których nie da się wyklikać, a da się powiedzieć zdaniem.
// Reszta zostaje zapisem crona: lepszy surowy zapis niż opis, który przekłamuje.
function describeCustom(cron) {
  const [mi, h, dom, mon, dow, ...rest] = cron.split(/\s+/);
  if (rest.length || mon !== '*' || !isInt(mi, 0, 59)) return null;
  if (dom === '*' && (dow === '*' || dow === '1-5')) {
    const scope = dow === '*' ? 'Codziennie' : 'W dni robocze';
    const hours = h.split(',');
    if (hours.length > 1 && hours.length <= 4 && hours.every((x) => isInt(x, 0, 23))) {
      return `${scope} o ${joinPolish(hours.map((x) => `${Number(x)}:${pad(Number(mi))}`))}`;
    }
    // Tylko dzielniki doby: `*/5` startuje od północy, więc ostatni odstęp byłby krótszy.
    const every = /^\*\/(\d+)$/.exec(h);
    if (every && dow === '*' && [2, 3, 4, 6, 8, 12].includes(Number(every[1]))) {
      return `Co ${every[1]} ${Number(every[1]) <= 4 ? 'godziny' : 'godzin'}, o :${pad(Number(mi))}`;
    }
  }
  if (dow === '*' && isInt(dom, 1, 31) && isInt(h, 0, 23)) {
    return `${Number(dom)}. dnia miesiąca o ${Number(h)}:${pad(Number(mi))}`;
  }
  return null;
}

function describeCron(expr) {
  const s = parseCron(expr);
  switch (s.kind) {
    case 'manual': return 'Tylko ręcznie albo webhookiem';
    case 'daily': return `Codziennie o ${s.time}`;
    case 'weekdays': return `W dni robocze o ${s.time}`;
    case 'weekly': {
      const key = [...s.days].sort().join(',');
      if (key === '0,6') return `W weekendy o ${s.time}`;
      return `W ${joinPolish(s.days.map((d) => DAY_PLURAL[d]))} o ${s.time}`;
    }
    case 'interval': return s.minutes === 1 ? 'Co minutę' : `Co ${s.minutes} min`;
    case 'hourly': return `Co godzinę, o :${pad(s.minute)}`;
    default: return describeCustom(s.cron) || `Własny harmonogram: ${s.cron}`;
  }
}

// Plan 2.0 (decyzja 6): rutyny częstsze niż co godzinę domyślnie pomijają zaległe
// przebiegi, rzadsze odpalają je po starcie. Własny cron = traktujemy jak rzadki.
function defaultRunOnWake(expr) {
  const s = parseCron(expr);
  return !(s.kind === 'interval');
}

// Pierwsze słowo zdania w formularzu (Figma v4, M3).
const FREQUENCY_LABEL = {
  daily: 'Codziennie', weekdays: 'W dni robocze', weekly: 'Co tydzień', interval: 'Co kilka minut',
  hourly: 'Co godzinę', custom: 'Własny harmonogram (cron)', manual: 'Tylko ręcznie',
};
// Bez `manual`: rutynę bez terminów daje zakładka „Na sygnał” albo wyłączenie.
const FREQUENCIES = ['daily', 'weekdays', 'weekly', 'interval', 'hourly', 'custom'];

const frequencyLabel = (spec) => FREQUENCY_LABEL[spec.kind] || FREQUENCY_LABEL.custom;

// Zmiana częstotliwości zachowuje to, co da się zachować: godzinę, dni, a przy własnym
// zapisie cały dotychczasowy harmonogram jako cron do poprawienia.
function withFrequency(spec, kind) {
  if (kind === spec.kind) return spec;
  const time = spec.time || '8:30';
  switch (kind) {
    case 'weekly': return { kind, days: spec.kind === 'weekdays' ? [1, 2, 3, 4, 5] : [1], time };
    case 'interval': return { kind, minutes: 15 };
    case 'hourly': return { kind, minute: 0 };
    case 'custom': return { kind, cron: buildCron(spec) || '' };
    default: return { kind, time };
  }
}

module.exports = { FREQUENCIES, frequencyLabel, withFrequency, DAY_SHORT, WEEK_ORDER, INTERVAL_MINUTES, normalizeDays, parseTime, buildCron, parseCron, describeCron, defaultRunOnWake };
