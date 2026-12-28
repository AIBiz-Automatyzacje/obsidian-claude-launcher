'use strict';

// Pasek „N rutyn czeka na Ciebie” nad listą rutyn: te, których ostatni przebieg nie był
// spokojny. W Historii go nie ma, bo tam problemy widać w samych wierszach.

const ui = require('./ui');
const { describeStatus } = require('./run-status');
const { formatShortDate } = require('./format');
const { errorText } = require('./run-text');
const { lookFor } = require('./routine-look');
const { plural } = require('./calendar');

// Ile ostatnich przebiegów rutyny wystarcza, żeby znaleźć rozstrzygnięty.
const DECIDE_RUNS = 5;
// Te wpisy nie mówią, czy rutyna działa: pominięcie, czekanie i trwające ponowienie
// zasłaniały porażkę, która wciąż wymaga reakcji.
const UNDECIDED = new Set(['skipped', 'queued', 'running']);

// Pure: najnowszy przebieg każdej rutyny (runs: od najnowszych w obrębie rutyny).
function latestByJob(runs, accept = () => true) {
  const latest = new Map();
  for (const run of runs) {
    if (!accept(run)) continue;
    const known = latest.get(run.job_id);
    if (!known || !(run.id < known.id)) latest.set(run.job_id, run);
  }
  return latest;
}

// Pure: lista { job, run } dla rutyn, których ostatni ROZSTRZYGNIĘTY przebieg wymaga reakcji.
function decisionsFor(jobs, recentRuns) {
  const last = latestByJob(recentRuns, (r) => !UNDECIDED.has(r.status));
  return jobs
    .map((job) => ({ job, run: last.get(job.id) }))
    .filter(({ run }) => run && describeStatus(run.status).tone !== 'calm');
}

function decisionTitle(run) {
  const d = describeStatus(run.status);
  if (d.tone === 'danger') return run.result_note || errorText(run.error_msg) || 'Ostatni przebieg nieudany';
  return run.result_note || d.label;
}

// Jeden pasek niezależnie od liczby rutyn (Figma v4, M1). Przy jednej „Zobacz” od razu ją
// otwiera, przy kilku rozwija listę.
function renderDecide(root, decisions, { isOpen, onToggle, onOpen }) {
  if (!decisions.length) return null;
  const card = ui.card(root, 'puls-decide');
  const bar = card.createDiv({ cls: 'puls-decide-bar' });
  const n = decisions.length;
  const hasDanger = decisions.some(({ run }) => describeStatus(run.status).tone === 'danger');
  ui.icon(bar, 'attention', 18, hasDanger ? 'is-danger' : 'is-attention');
  const text = bar.createDiv({ cls: 'puls-item-text' });
  const [{ job, run }] = decisions;
  text.createDiv({ cls: 'puls-decide-title', text: n === 1 ? decisionTitle(run) : `${n} ${plural(n, 'rutyna czeka', 'rutyny czekają', 'rutyn czeka')} na Ciebie` });
  text.createDiv({ cls: 'puls-item-sub', text: n === 1 ? `${job.name}, ${formatShortDate(run.started_at || run.finished_at)}` : decisions.map((d) => d.job.name).join(', ') });
  ui.button(bar, { label: n > 1 && isOpen ? 'Zwiń' : 'Zobacz', onClick: () => (n === 1 ? onOpen(job, run) : onToggle()) });
  if (n === 1 || !isOpen) return card;
  for (const d of decisions) {
    const row = card.createDiv({ cls: 'puls-item', attr: { role: 'button' } });
    ui.activate(row, () => onOpen(d.job, d.run));
    ui.tile(row, lookFor(d.job), 's');
    const item = row.createDiv({ cls: 'puls-item-text' });
    item.createDiv({ cls: `puls-item-title is-${describeStatus(d.run.status).tone}`, text: decisionTitle(d.run) });
    item.createDiv({ cls: 'puls-item-sub', text: d.job.name });
    row.createDiv({ cls: 'puls-item-when', text: formatShortDate(d.run.started_at || d.run.finished_at) });
  }
  return card;
}

module.exports = { DECIDE_RUNS, latestByJob, decisionsFor, decisionTitle, renderDecide };
