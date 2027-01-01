'use strict';

// Ekran Harmonogram (Figma v4, M5): miesiąc z liczbą przebiegów na dzień (przeszłość) i
// planem z cronów (przyszłość), a pod nim lista wybranego dnia. Na szerokiej karcie lista
// stoi obok kalendarza. Na start wybrany jest dzisiejszy dzień.

const ui = require('../ui');
const { monthGrid, monthLabel, longDayLabel, dayKey, plural, groupPlanned, WEEK_HEADER } = require('../calendar');
const { runTitle } = require('../run-text');
const { parsePulsDate, formatTime } = require('../format');
const { describeStatus } = require('../run-status');
const { lookFor } = require('../routine-look');
const { missingScreenText } = require('../update-model');

function shiftMonth(st, delta) {
  const d = new Date(st.year, st.month + delta, 1);
  st.year = d.getFullYear();
  st.month = d.getMonth();
  st.openDay = null;
}

function goToday(st) {
  const now = new Date();
  st.year = now.getFullYear();
  st.month = now.getMonth();
  st.openDay = dayKey(now);
}

function renderBar(root, ctx, jobs) {
  const st = ctx.state;
  const bar = root.createDiv({ cls: 'puls-bar puls-cal-bar' });
  bar.createDiv({ cls: 'puls-cal-month', text: monthLabel(st.year, st.month) });
  ui.select(bar, {
    options: [{ value: '', label: 'Każda rutyna' }, ...jobs.map((j) => ({ value: String(j.id), label: j.name }))],
    value: st.jobId ? String(st.jobId) : '',
    cls: 'is-filter',
    ariaLabel: 'Rutyna',
    onChange: (v) => { st.jobId = v ? Number(v) : null; ctx.rerender(); },
  });
  ui.button(bar, { label: 'Dziś', onClick: () => { goToday(st); ctx.rerender(); } });
  ui.button(bar, { iconName: 'arrowLeft', title: 'Poprzedni miesiąc', onClick: () => { shiftMonth(st, -1); ctx.rerender(); } });
  ui.button(bar, { iconName: 'arrowRight', title: 'Następny miesiąc', onClick: () => { shiftMonth(st, 1); ctx.rerender(); } });
}

// Zaznaczenie przeskakuje od razu po kliknięciu, zanim przyjdzie lista dnia.
function selectDay(cal, el) {
  for (const open of cal.querySelectorAll('.puls-cal-day.is-open')) {
    open.removeClass('is-open');
    open.setAttr('aria-pressed', 'false');
  }
  el.addClass('is-open');
  el.setAttr('aria-pressed', 'true');
}

// Zatrzymanie kursora na dniu pobiera go z wyprzedzeniem; przejazd przez kalendarz nie.
const PREFETCH_DELAY_MS = 60;

function prefetchOnHover(el, load) {
  let timer = null;
  el.addEventListener('pointerenter', () => { timer = window.setTimeout(load, PREFETCH_DELAY_MS); });
  el.addEventListener('pointerleave', () => window.clearTimeout(timer));
}

function renderDayCell(week, cell, info, { today, isOpen, onOpen, onPrefetch }) {
  const el = week.createEl('button', { cls: 'puls-cal-day' });
  const { runs = 0, failed = 0, planned = 0 } = info || {};
  const isPast = cell.key < today;
  if (!cell.inMonth) el.addClass('is-other');
  if (cell.key === today) el.addClass('is-today');
  if (isOpen) el.addClass('is-open');
  el.setAttr('aria-pressed', String(isOpen));
  el.createDiv({ cls: 'puls-cal-date', text: String(cell.day) });
  const marks = el.createDiv({ cls: `puls-cal-marks${failed ? ' is-danger' : ''}` });
  if (failed) ui.icon(marks, 'error', 11);
  if (runs) marks.createSpan({ text: `×${runs}` });
  // Dziś obok wykonanych stoi to, co jeszcze ruszy.
  if (planned && !isPast) marks.createSpan({ cls: 'puls-cal-plan', text: runs ? `+${planned}` : `×${planned}` });
  const label = [longDayLabel(cell.key)];
  if (runs) label.push(`${runs} ${plural(runs, 'przebieg', 'przebiegi', 'przebiegów')}`);
  if (failed) label.push(`${failed} ${plural(failed, 'nieudany', 'nieudane', 'nieudanych')}`);
  if (planned && !isPast) label.push(`${planned} w planie`);
  el.setAttr('aria-label', label.join(', '));
  prefetchOnHover(el, () => onPrefetch(cell.key));
  el.addEventListener('click', () => onOpen(cell.key, el));
}

function renderDayPanel(root, key, res, { jobs, onOpen }) {
  const panel = ui.card(root, 'puls-list puls-day-panel');
  const head = panel.createDiv({ cls: 'puls-day-head' });
  head.createDiv({ cls: 'puls-h3', text: longDayLabel(key) });
  const summary = head.createDiv({ cls: 'puls-muted' });
  if (!res.ok) { summary.setText(`Nie pobrałem dnia: ${res.message}`); return; }
  const { runs, planned } = res.data;
  // Pominięte i czekające widać na liście, ale nie są przebiegami (tak samo liczy je kalendarz).
  const done = runs.filter((r) => r.status !== 'skipped' && r.status !== 'queued').length;
  const failed = runs.filter((r) => r.status === 'failed' || r.status === 'timeout').length;
  const parts = [`${done} ${plural(done, 'przebieg', 'przebiegi', 'przebiegów')}`];
  if (failed) parts.push(`${failed} ${plural(failed, 'nieudany', 'nieudane', 'nieudanych')}`);
  if (planned.length) parts.push(`${planned.length} w planie`);
  summary.setText(runs.length || planned.length ? parts.join(', ') : 'Nic się nie działo i nic nie jest zaplanowane.');

  const rows = [
    ...runs.map((r) => ({ at: r.started_at || r.queued_at, run: r })),
    ...groupPlanned(planned).map((p) => ({ at: p.at, plan: p })),
  ].sort((a, b) => (parsePulsDate(a.at) || 0) - (parsePulsDate(b.at) || 0));
  const byId = new Map(jobs.map((j) => [j.id, j]));
  for (const { at, run, plan } of rows) {
    const name = run ? (run.job_name || `#${run.job_id}`) : plan.name;
    const row = panel.createDiv({ cls: `puls-item${run ? '' : ' is-static is-plan'}`, attr: run ? { role: 'button' } : {} });
    ui.tile(row, lookFor(byId.get(run ? run.job_id : plan.job_id) || { name }), 's');
    const text = row.createDiv({ cls: 'puls-item-text' });
    text.createDiv({ cls: `puls-item-title is-${run ? describeStatus(run.status).tone : 'calm'}`, text: run ? runTitle(run) : name });
    text.createDiv({ cls: 'puls-item-sub', text: run ? name : plan.count > 1 ? `${plan.count} ${plural(plan.count, 'przebieg', 'przebiegi', 'przebiegów')} w planie` : 'w planie' });
    if (run && run.status === 'running') ui.timer(row, run.started_at);
    else row.createDiv({ cls: 'puls-item-when', text: `${plan && plan.count > 1 ? 'od ' : ''}${formatTime(at)}` });
    if (run) ui.activate(row, () => onOpen(run));
  }
}

async function renderSchedule(root, ctx) {
  const st = ctx.state;
  const pane = root.createDiv({ cls: 'puls-pane puls-pane-cal' });
  if (!ctx.has('schedule')) {
    pane.createDiv({ cls: 'puls-muted puls-pane-placeholder', text: missingScreenText('nie ma jeszcze harmonogramu', ctx.status) });
    return;
  }
  if (st.year === undefined) goToday(st);
  const grid = monthGrid(st.year, st.month);
  const [jobsRes, res, dayRes] = await Promise.all([
    ctx.api.jobs(),
    ctx.api.schedule({ from: grid.from, to: grid.to, jobId: st.jobId }),
    st.openDay ? ctx.api.scheduleDay({ date: st.openDay, jobId: st.jobId }) : null,
  ]);
  if (!ctx.isCurrent()) return;
  const jobs = jobsRes.ok ? jobsRes.data : [];
  const split = pane.createDiv({ cls: 'puls-cal-split' });
  const main = split.createDiv({ cls: 'puls-cal-main' });
  renderBar(main, ctx, jobs.filter((j) => !j.routine));
  if (!res.ok) {
    main.createDiv({ cls: 'puls-form-error', text: `Nie pobrałem harmonogramu: ${res.message}` });
    return;
  }
  const byDay = new Map(res.data.days.map((d) => [d.date, d]));
  const today = dayKey(new Date());
  const cal = main.createDiv({ cls: 'puls-cal' });
  const head = cal.createDiv({ cls: 'puls-cal-week is-head' });
  for (const name of WEEK_HEADER) head.createDiv({ cls: 'puls-cal-wd', text: name });
  for (const week of grid.weeks) {
    const row = cal.createDiv({ cls: 'puls-cal-week' });
    for (const cell of week) {
      renderDayCell(row, cell, byDay.get(cell.key), {
        today,
        isOpen: cell.key === st.openDay,
        onOpen: (key, el) => { selectDay(cal, el); st.openDay = key; ctx.rerender(); },
        onPrefetch: (key) => { if (ctx.isCurrent()) ctx.api.scheduleDay({ date: key, jobId: st.jobId }); },
      });
    }
  }
  if (dayRes) renderDayPanel(split, st.openDay, dayRes, { jobs, onOpen: (run) => ctx.navigate('history', { runId: run.id, jobId: run.job_id }) });
}

module.exports = { renderSchedule };
