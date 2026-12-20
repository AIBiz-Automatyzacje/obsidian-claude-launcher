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
  };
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
  };
}

// Zwraca { ok: true, payload } albo { ok: false, errors: { pole: komunikat } }.
function formToPayload(form) {
  const errors = {};
  const name = String(form.name || '').trim();
  if (!name) errors.name = 'Nazwij rutynę, np. „Poranny przegląd skrzynki”.';
  const cron = buildCron(form.schedule || { kind: 'manual' });
  if (cron === null) errors.schedule = 'Sprawdź harmonogram — godzina w formacie 8:30.';
  if (form.type === 'script') {
    if (!String(form.command || '').trim()) errors.command = 'Podaj komendę skryptu.';
  } else if (!String(form.skill || '').trim() && !String(form.instructions || '').trim()) {
    errors.instructions = 'Wybierz skill albo napisz instrukcję.';
  }
  const retries = Number(form.maxRetries);
  if (!Number.isInteger(retries) || retries < 0 || retries > 5) errors.maxRetries = 'Od 0 do 5 ponowień.';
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
  };
  if (payload.job_type === 'script') {
    payload.command = String(form.command).trim();
    payload.skill_name = '';
    payload.arguments = '';
  } else {
    payload.skill_name = String(form.skill || '').trim();
    payload.arguments = String(form.instructions || '');
  }
  return { ok: true, payload };
}

module.exports = { emptyForm, jobToForm, formToPayload };
