'use strict';

// Karta „Do decyzji” (Figma 1a, 4, K1, S1): rutyny, których ostatni przebieg nie był
// spokojny. Ta sama karta na ekranach Rutyny i Historia; różni się tylko akcja przycisku.

const ui = require('./ui');
const { describeStatus } = require('./run-status');
const { formatShortDate } = require('./format');
const { errorText } = require('./run-text');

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

function renderDecide(root, decisions, { onOpen }) {
  if (!decisions.length) return null;
  const card = ui.card(root, 'puls-decide');
  for (const { job, run } of decisions) {
    const d = describeStatus(run.status);
    const row = card.createDiv({ cls: 'puls-decide-row' });
    ui.icon(row, d.icon, 16, `is-${d.tone}`);
    row.createDiv({ cls: 'puls-decide-title', text: decisionTitle(run) });
    row.createDiv({ cls: 'puls-decide-context', text: `${job.name} · ${formatShortDate(run.started_at || run.finished_at).replace(/, \d+:\d+$/, '')}` });
    ui.button(row, { label: d.tone === 'danger' ? 'Pokaż błąd' : 'Zobacz', onClick: () => onOpen(job, run) });
  }
  return card;
}

module.exports = { DECIDE_RUNS, latestByJob, decisionsFor, decisionTitle, renderDecide };
