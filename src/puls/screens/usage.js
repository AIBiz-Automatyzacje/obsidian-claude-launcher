'use strict';

// Ekran Użycie (Figma v4, M6): zakres 7/14/30 dni, tokeny z wykresem, limity konta (gdy
// Puls je zna — krok 5) i rutyny z udziałem w zużyciu. Same tokeny w K/M/B, bez dolarów.

const ui = require('../ui');
const { formatTokens, formatDuration, modelLabel } = require('../format');
const { dayLabels, limitRows, limitTone, tokenCoverage } = require('../usage-model');
const { plural } = require('../calendar');
const { lookFor } = require('../routine-look');
const { missingScreenText } = require('../update-model');

const RANGES = [7, 14, 30];

function renderTotals(root, data) {
  const { totals, days } = data;
  const coverage = tokenCoverage(data);
  const tokens = (n) => (coverage.known ? formatTokens(n) : '–');
  const card = ui.card(root, 'puls-section-card puls-totals');
  card.createDiv({ cls: 'puls-muted', text: `Tokeny w ${days} dni` });
  card.createDiv({ cls: 'puls-total', text: tokens(totals.period_tokens) });
  if (coverage.note) card.createDiv({ cls: 'puls-muted', text: coverage.note });
  const row = card.createDiv({ cls: 'puls-total-side' });
  const side = (label, value) => {
    const el = row.createDiv({ cls: 'puls-inline' });
    el.createSpan({ cls: 'puls-muted', text: label });
    el.createSpan({ cls: 'puls-num', text: value });
  };
  side('Dziś', tokens(totals.today_tokens));
  side('Przebiegi', String(totals.runs));
  side('Średni czas', totals.avg_duration_ms === null ? '–' : formatDuration(totals.avg_duration_ms));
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

// Okna limitu konta (5 h, tydzień, tydzień per model) z ostatniego przebiegu i ewentualne
// wstrzymanie kolejki. Bez odczytu karta znika — Puls sprzed kroku 5 albo brak przebiegów.
function renderLimits(root, data) {
  const { rows, readAt, hold } = limitRows(data.limits, data.hold);
  if (!rows.length && !hold) return;
  const card = ui.card(root, 'puls-section-card');
  const title = card.createDiv({ cls: 'puls-bar' });
  title.createDiv({ cls: 'puls-h3', text: 'Limity konta' });
  title.createDiv({ cls: 'puls-spacer' });
  if (readAt) title.createSpan({ cls: 'puls-muted', text: readAt });
  if (hold) card.createDiv({ cls: 'puls-limit-hold', text: hold });
  for (const limit of rows) {
    const row = card.createDiv({ cls: 'puls-limit' });
    const head = row.createDiv({ cls: 'puls-bar' });
    head.createSpan({ text: limit.label });
    head.createDiv({ cls: 'puls-spacer' });
    const tone = limitTone(limit);
    head.createSpan({ cls: `puls-num is-${tone}`, text: limit.percent === null ? '–' : `${limit.percent}%` });
    const bar = row.createDiv({ cls: 'puls-limit-bar' });
    bar.createDiv({ cls: `puls-limit-fill is-${tone}`, attr: { style: `width: ${limit.percent || 0}%` } });
    if (limit.note) row.createDiv({ cls: 'puls-muted', text: limit.note });
  }
}

function jobDetail(job) {
  const runs = `${job.runs} ${plural(job.runs, 'przebieg', 'przebiegi', 'przebiegów')}`;
  if (job.job_type === 'script') return `${runs}, skrypt`;
  if (!job.has_tokens) return `${runs}, tokeny nieznane`;
  return `${runs}, ${modelLabel(job.model)}`;
}

function renderJobs(root, data, jobs) {
  if (!data.jobs.length) return;
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const total = (job) => (job.has_tokens ? job.input + job.output : 0);
  const top = Math.max(...data.jobs.map(total), 1);
  const card = ui.card(root, 'puls-list');
  for (const job of data.jobs) {
    const look = lookFor(byId.get(job.job_id) || job);
    const row = card.createDiv({ cls: 'puls-item is-static' });
    ui.tile(row, look, 's');
    const text = row.createDiv({ cls: 'puls-item-text' });
    text.createDiv({ cls: 'puls-item-name', text: job.name });
    text.createDiv({ cls: 'puls-item-sub', text: jobDetail(job) });
    if (job.has_tokens) {
      row.setAttr('aria-label', `Wejście ${formatTokens(job.input)}, wyjście ${formatTokens(job.output)}`);
      row.createDiv({ cls: 'puls-share' }).createDiv({ cls: `puls-share-fill is-${look.color}`, attr: { style: `width: ${(total(job) / top) * 100}%` } });
    }
    row.createDiv({ cls: 'puls-num puls-share-value', text: job.has_tokens ? formatTokens(total(job)) : '—' });
  }
}

async function renderUsage(root, ctx) {
  const pane = root.createDiv({ cls: 'puls-pane' });
  if (!ctx.has('usage')) {
    pane.createDiv({ cls: 'puls-muted puls-pane-placeholder', text: missingScreenText('nie liczy jeszcze użycia', ctx.status) });
    return;
  }
  const days = ctx.state.days || 14;
  ui.segmented(pane, { options: RANGES.map((n) => ({ value: n, label: `${n} dni` })), value: days, onChange: (n) => { ctx.state.days = n; ctx.rerender(); } });

  const [res, jobsRes] = await Promise.all([ctx.api.usage(days), ctx.api.jobs()]);
  if (!ctx.isCurrent()) return;
  if (!res.ok) {
    pane.createDiv({ cls: 'puls-form-error', text: `Nie pobrałem użycia: ${res.message}` });
    return;
  }
  renderTotals(pane, res.data);
  renderLimits(pane, res.data);
  renderJobs(pane, res.data, jobsRes.ok ? jobsRes.data : []);
  pane.createDiv({ cls: 'puls-hint', text: 'Wejście to tokeny, które model czyta (razem z pamięcią podręczną), a wyjście to tokeny, które pisze. Przy subskrypcji liczą się do limitów konta, nie do rachunku.' });
}

module.exports = { renderUsage };
