'use strict';

// Ekran Kalendarz: miesiąc z liczbą przebiegów na dzień i skrótem wybranego dnia, tydzień
// (która rutyna działa w które dni) i cały dzień na osobnym podekranie. Przeszłość liczy
// Puls z przebiegów, przyszłość z harmonogramów rutyn.

const ui = require('../ui');
const { monthGrid, monthLabel, longDayLabel, dayKey, parseDayKey, plural, WEEK_HEADER, MONTHS } = require('../calendar');
const { dayGroups, dayPreview, dayCounts, shiftDay, weekDays, weekLabel, weekRows, nextPlanned, whenLabel } = require('../day-plan');
const { runTitle } = require('../run-text');
const { formatTime, formatShortDate } = require('../format');
const { describeStatus, hasStatusIcon } = require('../run-status');
const { lookFor } = require('../routine-look');
const { missingScreenText } = require('../update-model');

const runsText = (n) => `${n} ${plural(n, 'przebieg', 'przebiegi', 'przebiegów')}`;
const failedText = (n) => `${n} ${plural(n, 'nieudany', 'nieudane', 'nieudanych')}`;

function showDay(st, key) {
  const d = parseDayKey(key);
  st.openDay = key;
  st.year = d.getFullYear();
  st.month = d.getMonth();
}

// Zmiana miesiąca przenosi też wybrany dzień, żeby tydzień i skrót dnia szły za kalendarzem.
function shiftMonth(st, delta) {
  const first = new Date(st.year, st.month + delta, 1);
  const today = new Date();
  const isCurrent = first.getFullYear() === today.getFullYear() && first.getMonth() === today.getMonth();
  showDay(st, dayKey(isCurrent ? today : first));
}

// Nagłówek z okresem i strzałkami. „Dziś” tylko wtedy, gdy jest dokąd wracać.
function renderHead(root, { title, sub, unit, onShift, onToday }) {
  const head = root.createDiv({ cls: 'puls-bar puls-cal-bar' });
  const text = head.createDiv({ cls: 'puls-heading puls-grow' });
  text.createDiv({ cls: 'puls-h1', text: title });
  if (sub) text.createDiv({ cls: 'puls-muted', text: sub });
  if (onToday) ui.button(head, { label: 'Dziś', variant: 'quiet', onClick: onToday });
  ui.button(head, { iconName: 'arrowLeft', title: `Poprzedni ${unit}`, variant: 'quiet', onClick: () => onShift(-1) });
  ui.button(head, { iconName: 'arrowRight', title: `Następny ${unit}`, variant: 'quiet', onClick: () => onShift(1) });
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
  const left = isPast ? 0 : planned;
  if (!cell.inMonth) el.addClass('is-other');
  if (cell.key === today) el.addClass('is-today');
  if (isOpen) el.addClass('is-open');
  el.setAttr('aria-pressed', String(isOpen));
  el.createDiv({ cls: 'puls-cal-date', text: String(cell.day) });
  const marks = el.createDiv({ cls: `puls-cal-marks${failed ? ' is-danger' : ''}${!runs && cell.key > today ? ' is-plan' : ''}` });
  if (failed) ui.icon(marks, 'error', 11);
  if (runs + left) marks.createSpan({ text: `×${runs + left}` });
  const label = [longDayLabel(cell.key)];
  if (runs) label.push(runsText(runs));
  if (failed) label.push(failedText(failed));
  if (left) label.push(`${left} w planie`);
  el.setAttr('aria-label', label.join(', '));
  prefetchOnHover(el, () => onPrefetch(cell.key));
  el.addEventListener('click', () => onOpen(cell.key, el));
}

// Wiersz przebiegu (klik otwiera go w Historii) albo planu.
function renderRow(list, ctx, { run, plan }, byId) {
  const name = run ? run.job_name || `#${run.job_id}` : plan.name;
  const look = lookFor(byId.get(run ? run.job_id : plan.job_id) || { name });
  const row = list.createDiv({ cls: `puls-item${run ? '' : ' is-static'}`, attr: run ? { role: 'button' } : {} });
  ui.tile(row, look, 's');
  const text = row.createDiv({ cls: 'puls-item-text' });
  if (!run) {
    text.createDiv({ cls: 'puls-item-title', text: name });
    if (plan.count > 1) text.createDiv({ cls: 'puls-item-sub', text: runsText(plan.count) });
    row.createDiv({ cls: 'puls-item-when puls-faint', text: `${plan.count > 1 ? 'od ' : ''}${formatTime(plan.at)}` });
    return;
  }
  text.createDiv({ cls: `puls-item-title is-${describeStatus(run.status).tone}`, text: runTitle(run) });
  text.createDiv({ cls: 'puls-item-sub', text: name });
  if (hasStatusIcon(run)) ui.runIcon(row, run.status);
  if (run.status === 'running') ui.timer(row, run.started_at);
  else row.createDiv({ cls: 'puls-item-when', text: formatTime(run.started_at || run.queued_at) });
  ui.activate(row, () => ctx.navigate('history', { runId: run.id, jobId: run.job_id }));
}

function group(root, label) {
  const box = root.createDiv({ cls: 'puls-group' });
  box.createDiv({ cls: 'puls-group-label', text: label });
  return ui.card(box, 'puls-list');
}

function shortDayLabel(key, today) {
  const label = longDayLabel(key);
  return key === today ? `Dziś, ${label.split(', ')[1]}` : label;
}

function renderPreview(root, ctx, key, res, { byId, today }) {
  const list = group(root, shortDayLabel(key, today));
  if (!res.ok) {
    list.createDiv({ cls: 'puls-muted puls-list-note', text: `Nie pobrałem dnia: ${res.message}` });
    return;
  }
  const rows = dayPreview(res.data);
  if (!rows.length) {
    list.createDiv({ cls: 'puls-muted puls-list-note', text: key < today ? 'Nic się nie działo.' : 'Nic nie jest zaplanowane.' });
    return;
  }
  for (const row of rows) renderRow(list, ctx, row, byId);
  const { done, planned } = dayCounts(res.data);
  ui.foldRow(list, { label: done + planned ? `Cały dzień, ${runsText(done + planned)}` : 'Cały dzień', isLink: true, onClick: () => ctx.navigate('schedule', { day: key }) });
}

async function renderMonth(pane, ctx) {
  const st = ctx.state;
  const grid = monthGrid(st.year, st.month);
  const today = dayKey(new Date());
  const [jobsRes, res, dayRes] = await Promise.all([
    ctx.api.jobs(), ctx.api.schedule({ from: grid.from, to: grid.to }), ctx.api.scheduleDay({ date: st.openDay }),
  ]);
  if (!ctx.isCurrent()) return;
  const split = pane.createDiv({ cls: 'puls-cal-split' });
  const main = split.createDiv({ cls: 'puls-cal-main' });
  const isNow = st.openDay.slice(0, 7) === today.slice(0, 7);
  renderHead(main, {
    title: monthLabel(st.year, st.month), unit: 'miesiąc',
    onShift: (by) => { shiftMonth(st, by); ctx.rerender(); },
    onToday: isNow ? null : () => { showDay(st, today); ctx.rerender(); },
  });
  if (!res.ok) {
    main.createDiv({ cls: 'puls-form-error', text: `Nie pobrałem kalendarza: ${res.message}` });
    return;
  }
  const byDay = new Map(res.data.days.map((d) => [d.date, d]));
  const cal = ui.card(main, 'puls-cal');
  const head = cal.createDiv({ cls: 'puls-cal-week is-head' });
  for (const name of WEEK_HEADER) head.createDiv({ cls: 'puls-cal-wd', text: name });
  for (const week of grid.weeks) {
    const row = cal.createDiv({ cls: 'puls-cal-week' });
    for (const cell of week) {
      renderDayCell(row, cell, byDay.get(cell.key), {
        today,
        isOpen: cell.key === st.openDay,
        // Dzień z sąsiedniego miesiąca zostawia kalendarz w miejscu, zmienia się tylko skrót.
        onOpen: (key, el) => { selectDay(cal, el); st.openDay = key; ctx.rerender(); },
        onPrefetch: (key) => { if (ctx.isCurrent()) ctx.api.scheduleDay({ date: key }); },
      });
    }
  }
  const byId = new Map((jobsRes.ok ? jobsRes.data : []).map((j) => [j.id, j]));
  renderPreview(split, ctx, st.openDay, dayRes, { byId, today });
}

const MARK = {
  failed: { icon: 'error', label: 'nieudany' },
  attention: { icon: 'attention', label: 'wymaga uwagi' },
  done: { label: 'zrobione' },
  plan: { label: 'w planie' },
};

function renderWeekRow(list, ctx, { job, marks }, days) {
  const row = list.createDiv({ cls: 'puls-item puls-week-row', attr: { role: 'button' } });
  ui.tile(row, lookFor(job), 's');
  const text = row.createDiv({ cls: 'puls-item-text' });
  text.createDiv({ cls: 'puls-item-name', text: job.name });
  text.createDiv({ cls: 'puls-item-sub', text: whenLabel(job) });
  const said = [];
  const cells = row.createDiv({ cls: 'puls-week-cells' });
  marks.forEach((mark, i) => {
    const cell = cells.createDiv({ cls: 'puls-week-cell' });
    if (!mark) return;
    said.push(`${WEEK_HEADER[i].toLowerCase()} ${parseDayKey(days[i]).getDate()} ${MARK[mark].label}`);
    if (MARK[mark].icon) ui.icon(cell, MARK[mark].icon, 14, mark === 'failed' ? 'is-danger' : 'is-attention');
    else cell.createSpan({ cls: `puls-mark is-${mark}` });
  });
  // Kropki bez opisu nic nie mówią czytnikowi ekranu; ten sam tekst jest w dymku.
  row.setAttr('aria-label', `${job.name}: ${said.join(', ')}`);
  ui.activate(row, () => ctx.navigate('routines', { jobId: job.id }));
}

async function renderWeek(pane, ctx) {
  const st = ctx.state;
  const keys = weekDays(st.openDay);
  const today = dayKey(new Date());
  const [jobsRes, ...dayRes] = await Promise.all([ctx.api.jobs(), ...keys.map((date) => ctx.api.scheduleDay({ date }))]);
  if (!ctx.isCurrent()) return;
  renderHead(pane, {
    title: weekLabel(keys), unit: 'tydzień',
    onShift: (by) => { showDay(st, shiftDay(st.openDay, by * 7)); ctx.rerender(); },
    onToday: keys.includes(today) ? null : () => { showDay(st, today); ctx.rerender(); },
  });
  const failed = [jobsRes, ...dayRes].find((r) => !r.ok);
  if (failed) {
    pane.createDiv({ cls: 'puls-form-error', text: `Nie pobrałem tygodnia: ${failed.message}` });
    return;
  }
  const days = dayRes.map((r) => r.data);
  const jobs = jobsRes.data;
  const list = ui.card(pane, 'puls-list puls-week');
  const head = list.createDiv({ cls: 'puls-week-head' });
  const cells = head.createDiv({ cls: 'puls-week-cells' });
  keys.forEach((key, i) => {
    const btn = cells.createEl('button', { cls: `puls-week-cell puls-week-day${key === today ? ' is-today' : ''}`, attr: { 'aria-label': longDayLabel(key) } });
    btn.createSpan({ cls: 'puls-cal-wd', text: WEEK_HEADER[i] });
    btn.createSpan({ cls: 'puls-cal-date', text: String(parseDayKey(key).getDate()) });
    btn.addEventListener('click', () => { showDay(st, key); ctx.navigate('schedule', { day: key }); });
  });
  const rows = weekRows(days, jobs.filter((j) => !j.routine));
  if (!rows.length) list.createDiv({ cls: 'puls-muted puls-list-note', text: 'W tym tygodniu żadna rutyna nie działa.' });
  for (const row of rows) renderWeekRow(list, ctx, row, keys);

  const next = nextPlanned(days);
  if (!next.length) return;
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const nextList = group(pane, 'Następne');
  for (const plan of next) {
    const row = nextList.createDiv({ cls: 'puls-item is-static' });
    ui.tile(row, lookFor(byId.get(plan.job_id) || plan), 's');
    row.createDiv({ cls: 'puls-item-title puls-grow', text: plan.name });
    row.createDiv({ cls: 'puls-item-when', text: formatShortDate(plan.at) });
  }
}

const DAY_GROUPS = [['failed', 'Nieudane'], ['attention', 'Wymaga uwagi'], ['busy', 'Teraz'], ['done', 'Zrobione'], ['skipped', 'Pominięte']];

async function renderDay(pane, ctx, key) {
  const st = ctx.state;
  ctx.asSubscreen();
  pane.addClass('is-sub');
  const [jobsRes, res] = await Promise.all([ctx.api.jobs(), ctx.api.scheduleDay({ date: key })]);
  if (!ctx.isCurrent()) return;
  const open = (day) => { showDay(st, day); ctx.navigate('schedule', { day }); };
  ui.backButton(pane.createDiv({ cls: 'puls-bar puls-sub-bar' }), st.mode === 'week' ? 'Tydzień' : MONTHS[st.month], () => ctx.navigate('schedule'));
  const parts = [];
  if (res.ok) {
    const { done, failed, planned } = dayCounts(res.data);
    if (done) parts.push(runsText(done));
    if (failed) parts.push(failedText(failed));
    if (planned) parts.push(`${planned} w planie`);
  }
  renderHead(pane, { title: longDayLabel(key), sub: parts.join(', '), unit: 'dzień', onShift: (by) => open(shiftDay(key, by)) });
  if (!res.ok) {
    pane.createDiv({ cls: 'puls-form-error', text: `Nie pobrałem dnia: ${res.message}` });
    return;
  }
  const byId = new Map((jobsRes.ok ? jobsRes.data : []).map((j) => [j.id, j]));
  const groups = dayGroups(res.data);
  for (const [name, label] of DAY_GROUPS) {
    if (!groups[name].length) continue;
    const list = group(pane, label);
    for (const run of groups[name]) renderRow(list, ctx, { run }, byId);
  }
  if (groups.planned.length) {
    const list = group(pane, 'W planie');
    for (const plan of groups.planned) renderRow(list, ctx, { plan }, byId);
  }
  if (!res.data.runs.length && !res.data.planned.length) pane.createDiv({ cls: 'puls-muted', text: 'Nic się nie działo i nic nie jest zaplanowane.' });
}

async function renderSchedule(root, ctx) {
  const st = ctx.state;
  const isWeek = st.mode === 'week';
  const pane = root.createDiv({ cls: `puls-pane${isWeek || ctx.params.day ? '' : ' puls-pane-cal'}` });
  if (!ctx.has('schedule')) {
    pane.createDiv({ cls: 'puls-muted puls-pane-placeholder', text: missingScreenText('nie ma jeszcze kalendarza', ctx.status) });
    return;
  }
  if (!st.openDay) showDay(st, dayKey(new Date()));
  if (ctx.params.day) {
    await renderDay(pane, ctx, ctx.params.day);
    return;
  }
  ui.segmented(ctx.topActions, {
    options: [{ value: 'month', label: 'Miesiąc' }, { value: 'week', label: 'Tydzień' }],
    value: isWeek ? 'week' : 'month',
    onChange: (v) => { st.mode = v; ctx.rerender(); },
  });
  await (isWeek ? renderWeek(pane, ctx) : renderMonth(pane, ctx));
}

module.exports = { renderSchedule };
