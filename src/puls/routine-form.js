'use strict';

// Model formularza rutyny (bez DOM-u): rutyna z API → pola formularza → ciało PUT/POST.
// Walidacja jak w Pulsie (routes/jobs.js), ale z komunikatem dla człowieka przy polu,
// zanim cokolwiek pójdzie do serwera.

const { parseCron, buildCron, defaultRunOnWake } = require('./schedule');

function emptyForm() {
  return {
    name: '',
    enabled: true,
    type: 'claude',
    skill: '',
    instructions: '',
    command: '',
    schedule: { kind: 'weekdays', time: '8:30' },
    runOnWake: null, // null = domyślna polityka z harmonogramu
    maxRetries: 1,
    discord: false,
    telegram: false,
    // Krok 5: model, tryb powiadomień i polityka limitu. null = domyślne dla typu.
    model: '',
    notifyMode: null,
    limitPolicy: 'wait',
    // #16: skrypt sprawdzający przed zaplanowanym przebiegiem; '' = brak.
    checkScript: '',
    // null = wszystkie narzędzia; tekst (także pusty) = „Tylko wybrane”.
    allowedTools: null,
    // „ikona:kolor”; '' = dobór automatyczny (routine-look.js).
    look: '',
  };
}

// Domyślny tryb powiadomień: rutyna Claude raportuje zawsze, skrypt tylko o porażce
// (skrypt bez błędu nie ma czego zgłaszać — wzór: Rerun).
function defaultNotifyMode(type) {
  return type === 'script' ? 'failure' : 'always';
}

const MODEL_ALIASES = [{ value: 'sonnet', label: 'Sonnet' }, { value: 'opus', label: 'Opus' }, { value: 'haiku', label: 'Haiku' }];

// Lista modeli z zachowaniem wartości spoza niej (pełny identyfikator ustawiony w panelu albo
// przez API). Bez tego lista pokazywała „Domyślny”, choć rutyna używała innego modelu.
function modelOptions(current) {
  const options = [{ value: '', label: 'Domyślny' }, ...MODEL_ALIASES];
  if (current && !options.some((o) => o.value === current)) options.push({ value: current, label: current });
  return options;
}

function jobToForm(job) {
  return {
    name: job.name || '',
    enabled: Boolean(job.enabled),
    type: job.job_type === 'script' ? 'script' : 'claude',
    skill: job.skill_name || '',
    instructions: job.arguments || '',
    command: job.command || '',
    schedule: parseCron(job.cron_expr),
    runOnWake: Boolean(job.run_on_wake),
    maxRetries: Number.isInteger(job.max_retries) ? job.max_retries : 1,
    discord: Boolean(job.discord_notify),
    telegram: Boolean(job.telegram_notify),
    model: job.model || '',
    // Pusty w Pulsie = zachowanie sprzed 2.0, czyli „zawsze”.
    notifyMode: job.notify_mode || 'always',
    limitPolicy: job.limit_policy || 'wait',
    checkScript: job.check_script || '',
    allowedTools: job.allowed_tools || null,
    look: job.look || '',
  };
}

// Komunikaty z makiet 11a–11e (Figma). Pokazywane po wyjściu z pola albo po próbie zapisu.
const MESSAGES = {
  name: 'Wpisz nazwę rutyny.',
  instructions: 'Wybierz skill albo wpisz instrukcję.',
  command: 'Wpisz komendę skryptu.',
  time: 'Wpisz godzinę w formacie 8:30.',
  interval: 'Wybierz, co ile minut.',
  minute: 'Wpisz minutę od 0 do 59.',
  days: 'Wybierz co najmniej jeden dzień.',
  cron: 'Ten zapis jest niepełny albo błędny. Wpisz 5 pól, np. `30 8 * * 1-5`.',
  maxRetries: 'Od 0 do 5 ponowień.',
  allowedTools: 'Wpisz nazwy po przecinku, np. Read, Edit, Bash(git *).',
  checkScript: 'Wpisz ścieżkę pliku, np. scripts/sprawdz-skrzynke.mjs.',
};

// Pole crona: cyfry, *, zakresy, listy, kroki i nazwy (MON, JAN). Puls (croner) sprawdzi
// resztę; tu łapiemy to, co kursant zwykle psuje: liczbę pól i przypadkowe znaki.
const CRON_FIELD = /^[\dA-Za-z*,/-]+$/;

// Kształt nazw jak w Pulsie (lib/allowed-tools.js); przecinek w nawiasie należy do wzorca.
const TOOL_NAME = /^(?:[A-Z][A-Za-z]+(?:\([^()\x00-\x1f\x7f]+\))?|mcp__[A-Za-z0-9][\w-]*\*?)$/;

function isToolList(text) {
  const names = text.split(/,(?![^()]*\))/).map((n) => n.trim()).filter(Boolean);
  return names.length > 0 && names.every((n) => TOOL_NAME.test(n));
}

function scheduleError(spec) {
  const s = spec || { kind: 'manual' };
  if (s.kind === 'custom') {
    const fields = String(s.cron || '').trim().split(/\s+/);
    return fields.length === 5 && fields.every((f) => CRON_FIELD.test(f)) ? null : MESSAGES.cron;
  }
  if (buildCron(s) !== null) return null;
  if (s.kind === 'interval') return MESSAGES.interval;
  if (s.kind === 'hourly') return MESSAGES.minute;
  if (s.kind === 'weekly' && !(s.days || []).length) return MESSAGES.days;
  return MESSAGES.time;
}

// Zwraca { ok: true, payload } albo { ok: false, errors: { pole: komunikat } }.
// onSignal: zakładka „Na sygnał” — harmonogramu nie widać, więc jego błąd nie może
// przygaszać „Zapisz” bez słowa wyjaśnienia; rutyna zapisuje się bez crona.
function formToPayload(form, { onSignal = false } = {}) {
  const errors = {};
  const name = String(form.name || '').trim();
  if (!name) errors.name = MESSAGES.name;
  const scheduleMessage = onSignal ? null : scheduleError(form.schedule);
  if (scheduleMessage) errors.schedule = scheduleMessage;
  const cron = scheduleMessage ? null : onSignal ? '' : buildCron(form.schedule || { kind: 'manual' });
  if (form.type === 'script') {
    if (!String(form.command || '').trim()) errors.command = MESSAGES.command;
  } else if (!String(form.skill || '').trim() && !String(form.instructions || '').trim()) {
    errors.instructions = MESSAGES.instructions;
  }
  // Puls odrzuca ścieżkę od „-” (node wziąłby ją za opcję) i wieloliniową — mówimy to przy polu.
  const checkScript = String(form.checkScript || '').trim();
  if (form.type !== 'script' && (checkScript.startsWith('-') || /[\x00-\x1f\x7f]/.test(checkScript))) {
    errors.checkScript = MESSAGES.checkScript;
  }
  // Pusta lista zdjęłaby w Pulsie ograniczenie, więc „Tylko wybrane” bez nazw to błąd.
  const allowedTools = form.allowedTools === null || form.allowedTools === undefined ? '' : String(form.allowedTools).trim();
  if (form.type !== 'script' && typeof form.allowedTools === 'string' && !isToolList(allowedTools)) {
    errors.allowedTools = MESSAGES.allowedTools;
  }
  const retries = Number(form.maxRetries);
  if (!Number.isInteger(retries) || retries < 0 || retries > 5) errors.maxRetries = MESSAGES.maxRetries;
  if (Object.keys(errors).length) return { ok: false, errors };

  const payload = {
    name,
    enabled: form.enabled ? 1 : 0,
    job_type: form.type === 'script' ? 'script' : 'claude',
    cron_expr: cron,
    run_on_wake: (form.runOnWake === null || form.runOnWake === undefined ? defaultRunOnWake(cron) : form.runOnWake) ? 1 : 0,
    max_retries: retries,
    discord_notify: form.discord ? 1 : 0,
    telegram_notify: form.telegram ? 1 : 0,
    notify_mode: form.notifyMode || defaultNotifyMode(form.type),
    look: String(form.look || ''),
  };
  if (payload.job_type === 'script') {
    payload.command = String(form.command).trim();
    payload.skill_name = '';
    payload.arguments = '';
  } else {
    payload.skill_name = String(form.skill || '').trim();
    payload.arguments = String(form.instructions || '');
    payload.model = String(form.model || '');
    payload.limit_policy = form.limitPolicy === 'skip' ? 'skip' : 'wait';
    payload.check_script = checkScript;
    payload.allowed_tools = allowedTools;
  }
  return { ok: true, payload };
}

module.exports = { MESSAGES, modelOptions, emptyForm, jobToForm, formToPayload, defaultNotifyMode };
