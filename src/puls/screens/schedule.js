'use strict';

// Ekran Harmonogram (Figma 2a/2b): miesiąc z liczbą przebiegów na dzień (przeszłość)
// i planem z cronów (przyszłość), znacznik nieudanych, filtr rutyny i panel dnia.
// Najgorszy przypadek kompaktu (460 px): dzień ~55 px z ikoną błędu i „×16” — licznik
// nieudanych chowa wtedy CSS, zostaje sama ikona.

const ui = require('../ui');
const { monthGrid, monthLabel, longDayLabel, dayKey, plural, WEEK_HEADER } = require('../calendar');
const { runTitle } = require('../run-text');
const { parsePulsDate } = require('../format');

function shiftMonth(st, delta) {
  const d = new Date(st.year, st.month + delta, 1);
  st.year = d.getFullYear();
  st.month = d.getMonth();
  st.openDay = null;
}

function renderBar(root, ctx, jobs) {
  const st = ctx.state;
  const bar = root.createDiv({ cls: 'puls-bar puls-cal-bar' });
  ui.button(bar, { iconName: 'arrowLeft', title: 'Poprzedni miesiąc', variant: 'quiet', onClick: () => { shiftMonth(st, -1); ctx.rerender(); } });
  ui.button(bar, { iconName: 'arrowRight', title: 'Następny miesiąc', variant: 'quiet', onClick: () => { shiftMonth(st, 1); ctx.rerender(); } });
  ui.button(bar, { label: 'Dziś', onClick: () => { const now = new Date(); st.year = now.getFullYear(); st.month = now.getMonth(); st.openDay = null; ctx.rerender(); } });
  bar.createDiv({ cls: 'puls-cal-month', text: monthLabel(st.year, st.month) });
  bar.createDiv({ cls: 'puls-spacer' });
  ui.select(bar, {
    options: [{ value: '', label: 'Wszystkie rutyny' }, ...jobs.map((j) => ({ value: String(j.id), label: j.name }))],
    value: st.jobId ? String(st.jobId) : '',
    onChange: (v) => { st.jobId = v ? Number(v) : null; st.openDay = null; ctx.rerender(); },
  }).addClass('puls-filter-select');
}

function renderDayCell(week, cell, info, { today, onOpen }) {
  const isPast = cell.key < today;
  const el = week.createEl('button', { cls: 'puls-cal-day' });
  if (!cell.inMonth) el.addClass('is-other');
  if (cell.key === today) el.addClass('is-today');
  el.createDiv({ cls: 'puls-cal-date', text: String(cell.day) });
  const marks = el.createDiv({ cls: 'puls-cal-marks' });
  if (info && info.failed) {
    const fail = marks.createDiv({ cls: 'puls-cal-fail', attr: { 'aria-label': `${info.failed} nieudane` } });
    ui.icon(fail, 'error', 11, 'is-danger');
    fail.createSpan({ cls: 'puls-cal-fail-n', text: String(info.failed) });
  }
  marks.createDiv({ cls: 'puls-spacer' });
  if (info && info.runs) marks.createDiv({ cls: 'puls-badge', text: `×${info.runs}` });
  else if (info && info.planned && !isPast) marks.createDiv({ cls: 'puls-badge is-plan', text: `×${info.planned}` });
  const label = [`${cell.day}`];
  if (info && info.runs) label.push(`${info.runs} ${plural(info.runs, 'przebieg', 'przebiegi', 'przebiegów')}`);
  if (info && info.planned && !isPast) label.push(`plan: ${info.planned}`);
  el.setAttr('aria-label', label.join(', '));
  el.addEventListener('click', () => onOpen(cell.key));
}

function renderLegend(root, ctx) {
  const legend = root.createDiv({ cls: 'puls-cal-legend' });
  const item = (build, text) => { const it = legend.createDiv({ cls: 'puls-inline' }); build(it); it.createSpan({ text }); };
  item((it) => it.createDiv({ cls: 'puls-badge', text: '×3' }), 'przebiegi');
  item((it) => it.createDiv({ cls: 'puls-badge is-plan', text: '×2' }), 'plan');
  item((it) => ui.icon(it, 'error', 13, 'is-danger'), 'nieudany');
  if (ctx.has('runs.attention')) item((it) => ui.icon(it, 'attention', 13, 'is-attention'), 'do decyzji');
  if (ctx.has('runs.skipped')) item((it) => ui.icon(it, 'skipped', 13, 'is-calm'), 'pominięty');
  root.createDiv({ cls: 'puls-hint', text: 'Liczba to przebiegi danego dnia, a w przyszłości plan. Kliknij dzień, żeby zobaczyć szczegóły.' });
}

function timeOf(value) {
  const d = value instanceof Date ? value : parsePulsDate(value);
  return d ? `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` : '–';
}

async function renderDayPanel(layer, ctx, key) {
  const st = ctx.state;
  const panel = ui.card(layer, 'puls-day-panel');
  const head = panel.createDiv({ cls: 'puls-bar puls-day-head' });
  const title = head.createDiv({ cls: 'puls-grow' });
  title.createDiv({ cls: 'puls-h3', text: longDayLabel(key) });
  const summary = title.createDiv({ cls: 'puls-muted', text: 'Wczytuję…' });
  ui.button(head, { iconName: 'close', title: 'Zamknij', variant: 'quiet', onClick: () => { st.openDay = null; ctx.rerender(); } });

  const res = await ctx.api.scheduleDay({ date: key, jobId: st.jobId });
  if (!ctx.isCurrent()) return;
  if (!res.ok) { summary.setText(`Nie pobrałem dnia: ${res.message}`); return; }
  const { runs, planned } = res.data;
  // Pominięte i czekające widać na liście, ale nie są przebiegami (tak samo liczy je kalendarz).
  const done = runs.filter((r) => r.status !== 'skipped' && r.status !== 'queued').length;
  const failed = runs.filter((r) => r.status === 'failed' || r.status === 'timeout').length;
  const parts = [`${done} ${plural(done, 'przebieg', 'przebiegi', 'przebiegów')}`];
  if (failed) parts.push(`${failed} ${plural(failed, 'nieudany', 'nieudane', 'nieudanych')}`);
  if (planned.length) parts.push(`${planned.length} w planie`);
  summary.setText(parts.join(' · '));

  const rows = [
    ...runs.map((r) => ({ at: r.started_at || r.queued_at, run: r })),
    ...planned.map((p) => ({ at: p.at, plan: p })),
  ].sort((a, b) => (parsePulsDate(a.at) || 0) - (parsePulsDate(b.at) || 0));
  if (!rows.length) {
    panel.createDiv({ cls: 'puls-muted puls-day-empty', text: 'Tego dnia nic się nie działo i nic nie jest zaplanowane.' });
    return;
  }
  const list = panel.createDiv({ cls: 'puls-day-list' });
  for (const { at, run, plan } of rows) {
    const row = list.createDiv({ cls: `puls-day-row${run ? ' is-clickable' : ''}`, attr: run ? { role: 'button' } : {} });
    row.createDiv({ cls: 'puls-day-time', text: timeOf(at) });
    const text = row.createDiv({ cls: 'puls-run-text' });
    text.createDiv({ cls: 'puls-run-title', text: run ? runTitle(run) : 'Zaplanowany' });
    text.createDiv({ cls: 'puls-run-meta', text: run ? (run.job_name || `#${run.job_id}`) : plan.name });
    if (run) {
      ui.status(row, run.status);
      ui.activate(row, () => ctx.navigate('history', { runId: run.id, jobId: run.job_id }));
    } else {
      row.createDiv({ cls: 'puls-badge is-plan', text: 'plan' });
    }
  }
}

async function renderSchedule(root, ctx) {
  const st = ctx.state;
  const pane = root.createDiv({ cls: 'puls-pane puls-pane-cal' });
  if (!ctx.has('schedule')) {
    pane.createDiv({ cls: 'puls-muted puls-pane-placeholder', text: 'Ten Puls jeszcze nie pokazuje harmonogramu. Zaktualizuj go w Ustawieniach.' });
    return;
  }
  if (st.year === undefined) { const now = new Date(); st.year = now.getFullYear(); st.month = now.getMonth(); }
  const grid = monthGrid(st.year, st.month);
  const [jobsRes, res] = await Promise.all([ctx.api.jobs(), ctx.api.schedule({ from: grid.from, to: grid.to, jobId: st.jobId })]);
  if (!ctx.isCurrent()) return;
  renderBar(pane, ctx, jobsRes.ok ? jobsRes.data.filter((j) => !j.routine) : []);
  if (!res.ok) {
    pane.createDiv({ cls: 'puls-form-error', text: `Nie pobrałem harmonogramu: ${res.message}` });
    return;
  }
  const byDay = new Map(res.data.days.map((d) => [d.date, d]));
  const today = dayKey(new Date());
  const cal = pane.createDiv({ cls: 'puls-cal' });
  const head = cal.createDiv({ cls: 'puls-cal-week is-head' });
  for (const name of WEEK_HEADER) head.createDiv({ cls: 'puls-cal-wd', text: name });
  const body = cal.createDiv({ cls: 'puls-cal-grid' });
  for (const week of grid.weeks) {
    const row = body.createDiv({ cls: 'puls-cal-week' });
    for (const cell of week) {
      renderDayCell(row, cell, byDay.get(cell.key), { today, onOpen: (key) => { st.openDay = key; ctx.rerender(); } });
    }
  }
  if (st.openDay) {
    const layer = cal.createDiv({ cls: 'puls-cal-layer' });
    layer.addEventListener('click', (e) => { if (e.target === layer) { st.openDay = null; ctx.rerender(); } });
    await renderDayPanel(layer, ctx, st.openDay);
  }
  renderLegend(pane, ctx);
}

module.exports = { renderSchedule };
