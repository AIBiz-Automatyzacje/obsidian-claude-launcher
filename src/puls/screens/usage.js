'use strict';

// Ekran Użycie: limity konta (gdy Puls je zna), tokeny z wykresem i rutyny, które zużywają
// najwięcej. Zakres 7/14/30 dni jest w nagłówku karty. Same tokeny w K/M/B, bez dolarów.

const ui = require('../ui');
const { formatTokens, formatDuration, modelLabel } = require('../format');
const { dayLabels, limitRows, limitTone, limitHeadline, tokenCoverage } = require('../usage-model');
const { plural } = require('../calendar');
const { lookFor } = require('../routine-look');
const { missingScreenText } = require('../update-model');

const RANGES = [7, 14, 30];

const TOKENS_HINT = 'Tokeny, które model czyta (razem z pamięcią podręczną) i które pisze. Przy subskrypcji liczą się do limitów konta, nie do rachunku.';

function group(root, label, hint) {
  const box = root.createDiv({ cls: 'puls-group' });
  const el = box.createDiv({ cls: 'puls-group-label', text: label });
  if (hint) { el.setAttr('aria-label', hint); el.addClass('has-hint'); }
  return box;
}

function renderTotals(root, data) {
  const { totals } = data;
  const coverage = tokenCoverage(data);
  const card = ui.card(group(root, 'Tokeny', TOKENS_HINT), 'puls-section-card puls-totals');
  card.createDiv({ cls: 'puls-total', text: coverage.known ? formatTokens(totals.period_tokens) : '–' });
  const runs = `${totals.runs} ${plural(totals.runs, 'przebieg', 'przebiegi', 'przebiegów')}`;
  const avg = totals.avg_duration_ms === null ? '' : `, średnio ${formatDuration(totals.avg_duration_ms)}`;
  card.createDiv({ cls: 'puls-muted', text: `${runs}${avg}.${coverage.known ? ` Dziś ${formatTokens(totals.today_tokens)}.` : ''}` });
  if (coverage.note) card.createDiv({ cls: 'puls-muted', text: coverage.note });
  renderChart(card, data);
}

function renderChart(card, data) {
  const totals = data.daily.map((d) => d.input + d.output);
  const top = Math.max(...totals, 1);
  const chart = card.createDiv({ cls: 'puls-chart', attr: { role: 'img', 'aria-label': `Tokeny dziennie, najwięcej ${formatTokens(Math.max(...totals))}` } });
  const labels = dayLabels(data.daily);
  data.daily.forEach((d, i) => {
    const isToday = i === data.daily.length - 1;
    const col = chart.createDiv({ cls: `puls-chart-col${isToday ? ' is-today' : ''}` });
    // Oś pionową zastępuje podpowiedź przy słupku: dokładna liczba zamiast podziałki.
    col.setAttr('aria-label', `${d.date}: ${formatTokens(totals[i])} tokenów, ${d.runs} ${plural(d.runs, 'przebieg', 'przebiegi', 'przebiegów')}`);
    col.createDiv({ cls: 'puls-chart-track' }).createDiv({ cls: 'puls-chart-bar', attr: { style: `height: ${(totals[i] / top) * 100}%` } });
    col.createDiv({ cls: 'puls-chart-label', text: isToday ? 'dziś' : labels[i] });
  });
}

// Okna limitu konta (5 h, tydzień, tydzień per model) z ostatniego przebiegu. Bez odczytu
// karta znika: Puls sprzed kroku 5 albo brak przebiegów. Termin resetu i wiek odczytu są
// w dymkach, a w treści tylko wtedy, gdy procentu nie znamy.
function renderLimits(root, data) {
  const { rows, readAt } = limitRows(data.limits, data.hold);
  if (!rows.length) return;
  const card = ui.card(group(root, 'Limity konta', readAt), 'puls-section-card');
  for (const limit of rows) {
    const row = card.createDiv({ cls: 'puls-limit' });
    if (limit.note) row.setAttr('aria-label', limit.note);
    const head = row.createDiv({ cls: 'puls-bar' });
    head.createSpan({ text: limit.label });
    head.createDiv({ cls: 'puls-spacer' });
    const tone = limitTone(limit);
    head.createSpan({ cls: `puls-num is-${tone}`, text: limit.percent === null ? '–' : `${limit.percent}%` });
    const bar = row.createDiv({ cls: 'puls-limit-bar' });
    bar.createDiv({ cls: `puls-limit-fill is-${tone}`, attr: { style: `width: ${limit.percent || 0}%` } });
    if (limit.note && limit.percent === null) row.createDiv({ cls: 'puls-muted', text: limit.note });
  }
}

function jobDetail(job) {
  const runs = `${job.runs} ${plural(job.runs, 'przebieg', 'przebiegi', 'przebiegów')}`;
  if (job.job_type === 'script') return `${runs}, skrypt`;
  if (!job.has_tokens) return `${runs}, tokeny nieznane`;
  return `${runs}, ${modelLabel(job.model)}`;
}

const TOP_JOBS = 3;

// Trzy rutyny, które zużywają najwięcej; reszta i szczegóły (przebiegi, model) po rozwinięciu.
function renderJobs(root, ctx, data, jobs) {
  if (!data.jobs.length) return;
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const isOpen = Boolean(ctx.state.allJobs);
  const total = (job) => (job.has_tokens ? job.input + job.output : 0);
  const sorted = [...data.jobs].sort((a, b) => total(b) - total(a));
  const card = ui.card(group(root, 'Najwięcej zużywają'), 'puls-list');
  for (const job of isOpen ? sorted : sorted.slice(0, TOP_JOBS)) {
    const row = card.createDiv({ cls: 'puls-item is-static' });
    ui.tile(row, lookFor(byId.get(job.job_id) || job), 's');
    const text = row.createDiv({ cls: 'puls-item-text' });
    text.createDiv({ cls: 'puls-item-title', text: job.name });
    if (isOpen) text.createDiv({ cls: 'puls-item-sub', text: jobDetail(job) });
    else row.setAttr('aria-label', jobDetail(job));
    row.createDiv({ cls: 'puls-num', text: job.has_tokens ? formatTokens(total(job)) : '—' });
  }
  const n = sorted.length;
  ui.foldRow(card, { label: isOpen ? 'Zwiń' : n > TOP_JOBS ? `Wszystkie rutyny, ${n}` : 'Szczegóły', isOpen, onClick: () => { ctx.state.allJobs = !isOpen; ctx.rerender(); } });
}

async function renderUsage(root, ctx) {
  const pane = root.createDiv({ cls: 'puls-pane' });
  if (!ctx.has('usage')) {
    pane.createDiv({ cls: 'puls-muted puls-pane-placeholder', text: missingScreenText('nie liczy jeszcze użycia', ctx.status) });
    return;
  }
  const days = ctx.state.days || 14;
  ui.segmented(ctx.topActions, { options: RANGES.map((n) => ({ value: n, label: `${n} dni` })), value: days, onChange: (n) => { ctx.state.days = n; ctx.rerender(); } });

  const [res, jobsRes] = await Promise.all([ctx.api.usage(days), ctx.api.jobs()]);
  if (!ctx.isCurrent()) return;
  if (!res.ok) {
    pane.createDiv({ cls: 'puls-form-error', text: `Nie pobrałem użycia: ${res.message}` });
    return;
  }
  const headline = limitHeadline(res.data.limits, res.data.hold, ctx.status ? ctx.status.queue_length : 0);
  if (headline) {
    const head = pane.createDiv({ cls: 'puls-heading' });
    head.createDiv({ cls: 'puls-h1', text: headline.title });
    if (headline.sub) head.createDiv({ cls: 'puls-muted', text: headline.sub });
  }
  renderLimits(pane, res.data);
  renderTotals(pane, res.data);
  renderJobs(pane, ctx, res.data, jobsRes.ok ? jobsRes.data : []);
}

module.exports = { renderUsage };
