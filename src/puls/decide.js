'use strict';

// Które rutyny czekają na reakcję (ostatni przebieg nie był spokojny) i podział listy
// rutyn na grupy. Czyste funkcje: liczy z nich lista i licznik na pasku ekranów.

const { describeStatus } = require('./run-status');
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

// Pure: grupy na ekranie Rutyn. Czekające na reakcję są pierwsze także w trakcie ponowienia,
// a wyłączona rutyna nie czeka na nikogo. Każda rutyna jest dokładnie w jednej grupie.
function groupRoutines(jobs, recentRuns) {
  const last = latestByJob(recentRuns);
  const decisions = new Map(decisionsFor(jobs.filter((j) => j.enabled), recentRuns).map((d) => [d.job.id, d.run]));
  const groups = { needs: [], running: [], active: [], off: [] };
  for (const job of jobs) {
    const run = last.get(job.id);
    const isRunning = Boolean(run && run.status === 'running');
    if (decisions.has(job.id)) groups.needs.push({ job, run: isRunning ? run : decisions.get(job.id) });
    else if (isRunning) groups.running.push({ job, run });
    else (job.enabled ? groups.active : groups.off).push({ job, run });
  }
  return groups;
}

module.exports = { DECIDE_RUNS, latestByJob, decisionsFor, decisionTitle, groupRoutines };
