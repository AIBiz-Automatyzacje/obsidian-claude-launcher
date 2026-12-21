'use strict';

// Ekran Historia (Figma 4, 9a, 9b, K5): „Do decyzji”, filtry stanów i rutyny, lista
// przebiegów z rozwijanymi szczegółami. Filtry z kroku 5 (Wymaga uwagi, Pominięte, ciche)
// pokazujemy tylko, gdy Puls zgłasza te statusy.

const ui = require('../ui');
const { DECIDE_RUNS, decisionsFor, renderDecide } = require('../decide');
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

function renderFilters(root, ctx, jobs) {
  const st = ctx.state;
  const box = root.createDiv({ cls: 'puls-filters' });
  const chips = box.createDiv({ cls: 'puls-chips' });
  for (const f of STATE_FILTERS) {
    if (f.capability && !ctx.has(f.capability)) continue;
    ui.chip(chips, { label: f.label, active: st.filter === f.value, onClick: () => { st.filter = f.value; st.limit = PAGE; ctx.rerender(); } });
  }
  const range = box.createDiv({ cls: 'puls-bar' });
  if (ctx.has('runs.quiet')) {
    ui.toggle(range, { on: Boolean(st.showQuiet), label: 'Pokaż ciche', onChange: (v) => { st.showQuiet = v; ctx.rerender(); } });
    range.createSpan({ cls: 'puls-label-inline', text: 'Pokaż ciche' });
  }
  range.createDiv({ cls: 'puls-spacer' });
  ui.select(range, {
    options: [{ value: '', label: 'Wszystkie rutyny' }, ...jobs.map((j) => ({ value: String(j.id), label: j.name }))],
    value: st.jobId ? String(st.jobId) : '',
    onChange: (v) => { st.jobId = v ? Number(v) : null; st.limit = PAGE; ctx.rerender(); },
  }).addClass('puls-filter-select');
}

async function renderHistory(root, ctx) {
  const st = ctx.state;
  // Wejście z „Cała historia” w szczegółach rutyny ustawia filtr rutyny raz.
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
  const [jobsRes, recentRes, runsRes] = await Promise.all([
    ctx.api.jobs(), ctx.api.recentRuns(DECIDE_RUNS), fetchRuns(ctx, { filter: st.filter, jobId: st.jobId, limit: st.limit + 1, showQuiet: st.showQuiet }),
  ]);
  if (!ctx.isCurrent()) return;
  const jobs = jobsRes.ok ? jobsRes.data.filter((j) => !j.routine) : [];
  const names = new Map((jobsRes.ok ? jobsRes.data : []).map((j) => [j.id, j.name]));

  renderDecide(pane, decisionsFor(jobs, recentRes.ok ? recentRes.data : []), {
    onOpen: (job, run) => {
      st.filter = 'all';
      st.jobId = job.id;
      st.expanded.add(run.id);
      ctx.rerender();
    },
  });
  renderFilters(pane, ctx, jobs);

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
    if (res.ok && (!st.jobId || res.data.job_id === st.jobId)) runs = [res.data, ...runs];
  }
  if (!runs.length && !hasMore) {
    pane.createDiv({ cls: 'puls-muted puls-pane-placeholder', text: st.filter === 'all' ? 'Jeszcze nie było żadnego przebiegu.' : 'Brak przebiegów z tym stanem.' });
    return;
  }
  const list = ui.card(pane, 'puls-list');
  for (const run of runs) {
    const item = renderRunItem(list, run, ctx, {
      jobName: names.get(run.job_id) || `#${run.job_id}`,
      expanded: st.expanded.has(run.id),
      onToggle: () => {
        if (st.expanded.has(run.id)) st.expanded.delete(run.id); else st.expanded.add(run.id);
        ctx.rerender();
      },
    });
    if (run.id === st.scrollToRun) {
      st.scrollToRun = null;
      ctx.onMounted(() => item.scrollIntoView({ block: 'center' }));
    }
  }
  if (hasMore) {
    const more = pane.createDiv({ cls: 'puls-actions' });
    ui.button(more, { label: 'Pokaż starsze', onClick: () => { st.limit += PAGE; ctx.rerender(); } });
  }
}

module.exports = { renderHistory, STATE_FILTERS };
