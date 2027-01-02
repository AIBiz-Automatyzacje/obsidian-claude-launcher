'use strict';

// Ekran Historia (Figma v4, M7): filtry stanów i rutyny, przebiegi pogrupowane w dni,
// z rozwijanymi szczegółami. Filtry z kroku 5 (Wymaga uwagi, Pominięte, ciche)
// pokazujemy tylko, gdy Puls zgłasza te statusy.

const ui = require('../ui');
const { groupByDay } = require('../run-text');
const { renderRunItem } = require('../run-item');

const PAGE = 30;

// Filtr stanu → statusy z API (jeden filtr może objąć kilka statusów).
const STATE_FILTERS = [
  { value: 'all', label: 'Wszystkie', statuses: null },
  { value: 'attention', label: 'Wymaga uwagi', statuses: ['attention'], capability: 'runs.attention' },
  { value: 'failed', label: 'Nieudane', statuses: ['failed', 'timeout'] },
  { value: 'skipped', label: 'Pominięte', statuses: ['skipped'], capability: 'runs.skipped' },
];

// Filtrowanie musi zrobić Puls: skrzynka co minutę zapełniała całą stronę cichymi wpisami,
// które karta potem chowała — Historia była pusta i bez „Pokaż starsze”.
async function fetchRuns(ctx, { filter, jobId, limit, showQuiet }) {
  const def = STATE_FILTERS.find((f) => f.value === filter) || STATE_FILTERS[0];
  const common = { jobId, limit, hideRoutine: !jobId };
  if (!def.statuses) return ctx.api.runs({ ...common, hideQuiet: !showQuiet && ctx.has('runs.hide-quiet') });
  const results = await Promise.all(def.statuses.map((status) => ctx.api.runs({ ...common, status })));
  const failed = results.find((r) => !r.ok);
  if (failed) return failed;
  const merged = results.flatMap((r) => r.data).sort((a, b) => b.id - a.id).slice(0, limit);
  return { ok: true, data: merged };
}

function renderFilters(root, ctx, jobs, failedRes) {
  const st = ctx.state;
  const box = root.createDiv({ cls: 'puls-filters' });
  const chips = box.createDiv({ cls: 'puls-chips' });
  for (const f of STATE_FILTERS) {
    if (f.capability && !ctx.has(f.capability)) continue;
    const failed = f.value === 'failed' && failedRes.ok ? failedRes.data.length : 0;
    // Liczba przy „Nieudane” to długość listy, którą filtr pokaże, więc ma ten sam limit.
    const count = failed > PAGE ? `${PAGE}+` : failed || undefined;
    ui.chip(chips, { label: f.label, count, active: st.filter === f.value, onClick: () => { st.filter = f.value; st.limit = PAGE; ctx.rerender(); } });
  }
  ui.select(box, {
    options: [{ value: '', label: 'Rutyna' }, ...jobs.map((j) => ({ value: String(j.id), label: j.name }))],
    value: st.jobId ? String(st.jobId) : '',
    cls: 'is-filter',
    ariaLabel: 'Filtr rutyny',
    onChange: (v) => { st.jobId = v ? Number(v) : null; st.limit = PAGE; ctx.rerender(); },
  });
}

async function renderHistory(root, ctx) {
  const st = ctx.state;
  // Wejście z „Wszystkie” w szczegółach rutyny ustawia filtr rutyny raz.
  if (ctx.params.jobId && st.fromParams !== ctx.params.jobId) {
    st.fromParams = ctx.params.jobId;
    st.jobId = Number(ctx.params.jobId);
  }
  if (ctx.params.runId && st.fromRun !== ctx.params.runId) {
    st.fromRun = ctx.params.runId;
    if (!st.expanded) st.expanded = new Set();
    st.expanded.add(Number(ctx.params.runId));
    st.filter = 'all';
    st.jobId = ctx.params.jobId ? Number(ctx.params.jobId) : null;
    st.scrollToRun = Number(ctx.params.runId);
  }
  st.filter = st.filter || 'all';
  st.limit = st.limit || PAGE;
  if (!st.expanded) st.expanded = new Set();

  const pane = root.createDiv({ cls: 'puls-pane' });
  const [jobsRes, runsRes, failedRes] = await Promise.all([
    ctx.api.jobs(), fetchRuns(ctx, { filter: st.filter, jobId: st.jobId, limit: st.limit + 1, showQuiet: st.showQuiet }),
    fetchRuns(ctx, { filter: 'failed', jobId: st.jobId, limit: PAGE + 1 }),
  ]);
  if (!ctx.isCurrent()) return;
  const jobs = jobsRes.ok ? jobsRes.data.filter((j) => !j.routine) : [];
  const byId = new Map((jobsRes.ok ? jobsRes.data : []).map((j) => [j.id, j]));

  renderFilters(pane, ctx, jobs, failedRes);

  if (!runsRes.ok) {
    pane.createDiv({ cls: 'puls-form-error', text: `Nie pobrałem przebiegów: ${runsRes.message}` });
    return;
  }
  // Liczone przed filtrem po stronie karty: Puls bez `runs.hide-quiet` oddaje też ciche.
  const hasMore = runsRes.data.length > st.limit;
  let runs = runsRes.data.slice(0, st.limit);
  if (!st.showQuiet) runs = runs.filter((r) => r.status !== 'quiet');
  // Wejście z kalendarza w przebieg starszy niż pierwsza strona: dociągamy go osobno.
  const wanted = Number(ctx.params.runId) || null;
  if (wanted && st.filter === 'all' && !runs.some((r) => r.id === wanted)) {
    const res = await ctx.api.run(wanted);
    if (!ctx.isCurrent()) return;
    if (res.ok && (!st.jobId || res.data.job_id === st.jobId)) runs = [...runs, res.data];
  }
  if (!runs.length && !hasMore) {
    pane.createDiv({ cls: 'puls-muted puls-pane-placeholder', text: st.filter === 'all' ? 'Jeszcze nie było żadnego przebiegu.' : 'Brak przebiegów z tym stanem.' });
    return;
  }
  for (const group of groupByDay(runs)) {
    const section = pane.createDiv({ cls: 'puls-group' });
    section.createDiv({ cls: 'puls-group-label', text: group.label });
    const list = ui.card(section, 'puls-list');
    for (const run of group.runs) renderRun(list, ctx, run, byId.get(run.job_id));
  }
  if (hasMore) {
    const more = pane.createDiv({ cls: 'puls-actions' });
    ui.button(more, { label: 'Pokaż starsze', onClick: () => { st.limit += PAGE; ctx.rerender(); } });
  }
  // Ciche wpisy to wyjątkowa potrzeba (sprawdzenie, czy rutyna w ogóle rusza), więc
  // przełącznik jest pod listą, a nie w filtrach.
  if (ctx.has('runs.quiet') && st.filter === 'all') {
    const quiet = pane.createDiv({ cls: 'puls-inline puls-quiet-toggle' });
    ui.toggle(quiet, { on: Boolean(st.showQuiet), label: 'Pokaż ciche', onChange: (v) => { st.showQuiet = v; ctx.rerender(); } });
    quiet.createSpan({ cls: 'puls-muted', text: 'Pokaż też przebiegi bez niczego nowego' });
  }
}

function renderRun(list, ctx, run, job) {
  const st = ctx.state;
  const jobName = job ? job.name : `#${run.job_id}`;
  const item = renderRunItem(list, run, ctx, {
    job: job || { name: jobName },
    jobName,
    expanded: st.expanded.has(run.id),
    onToggle: () => {
      if (st.expanded.has(run.id)) st.expanded.delete(run.id); else st.expanded.add(run.id);
      ctx.rerender();
    },
  });
  if (run.id !== st.scrollToRun) return;
  st.scrollToRun = null;
  ctx.onMounted(() => item.scrollIntoView({ block: 'center' }));
}

module.exports = { renderHistory, STATE_FILTERS };
