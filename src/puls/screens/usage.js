'use strict';

// Ekran Użycie (Figma 3): zakres 7/14/30 dni, kafle, limity konta (gdy Puls je zna —
// krok 5), tokeny dziennie i tabela rutyn. Same tokeny w K/M/B, bez dolarów.

const ui = require('../ui');
const { formatTokens, formatDuration, modelLabel } = require('../format');
const { niceMax, dayLabels, rangeLabel, limitRows } = require('../usage-model');
const { MONTHS_GENITIVE, plural } = require('../calendar');

const RANGES = [7, 14, 30];

function tile(row, { label, value, unit }) {
  const t = ui.card(row, 'puls-tile');
  t.createDiv({ cls: 'puls-tile-label', text: label });
  t.createDiv({ cls: 'puls-tile-value', text: value });
  t.createDiv({ cls: 'puls-tile-unit', text: unit });
}

function renderTiles(root, data) {
  const grid = root.createDiv({ cls: 'puls-tiles' });
  const { totals, days } = data;
  tile(grid, { label: 'Dziś', value: formatTokens(totals.today_tokens), unit: 'tokenów' });
  tile(grid, { label: `${days} dni`, value: formatTokens(totals.period_tokens), unit: 'tokenów' });
  tile(grid, { label: 'Przebiegi', value: String(totals.runs), unit: `w ostatnich ${days} dniach` });
  tile(grid, { label: 'Śr. czas', value: totals.avg_duration_ms === null ? '–' : formatDuration(totals.avg_duration_ms), unit: 'na przebieg' });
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
    head.createSpan({ cls: 'puls-limit-pct', text: limit.percent === null ? '–' : `${limit.percent}%` });
    const bar = row.createDiv({ cls: 'puls-limit-bar' });
    bar.createDiv({ cls: `puls-limit-fill${limit.full ? ' is-full' : ''}`, attr: { style: `width: ${limit.percent || 0}%` } });
    if (limit.note) row.createDiv({ cls: 'puls-muted', text: limit.note });
  }
}

function renderChart(root, data) {
  const card = ui.card(root, 'puls-section-card');
  card.createDiv({ cls: 'puls-h3', text: 'Tokeny dziennie' });
  card.createDiv({ cls: 'puls-muted', text: `${rangeLabel(data.from, data.to, MONTHS_GENITIVE)}, wejście i wyjście razem` });
  const totals = data.daily.map((d) => d.input + d.output);
  const top = niceMax(Math.max(...totals));
  const chart = card.createDiv({ cls: 'puls-chart', attr: { role: 'img', 'aria-label': 'Tokeny dziennie' } });
  const axis = chart.createDiv({ cls: 'puls-chart-axis' });
  for (const v of [top, top / 2, 0]) axis.createDiv({ text: v === 0 ? '0' : formatTokens(v) });
  const bars = chart.createDiv({ cls: 'puls-chart-bars' });
  const labels = dayLabels(data.daily);
  data.daily.forEach((d, i) => {
    const col = bars.createDiv({ cls: 'puls-chart-col' });
    const track = col.createDiv({ cls: 'puls-chart-track' });
    const pct = (totals[i] / top) * 100;
    const bar = track.createDiv({ cls: `puls-chart-bar${i === data.daily.length - 1 ? ' is-today' : ''}`, attr: { style: `height: ${pct}%` } });
    bar.setAttr('aria-label', `${d.date}: ${formatTokens(totals[i])} tokenów, ${d.runs} ${plural(d.runs, 'przebieg', 'przebiegi', 'przebiegów')}`);
    col.createDiv({ cls: 'puls-chart-label', text: labels[i] });
  });
}

function jobDetail(job) {
  if (job.job_type === 'script') return 'skrypt, bez tokenów';
  if (!job.has_tokens) return 'tokeny nieznane (przebiegi sprzed 2.0)';
  return `${modelLabel(job.model)} · wejście ${formatTokens(job.input)}, wyjście ${formatTokens(job.output)}`;
}

function renderTable(root, data) {
  if (!data.jobs.length) return;
  const table = ui.card(root, 'puls-table');
  const head = table.createDiv({ cls: 'puls-table-row is-head' });
  for (const text of ['Rutyna', 'Przebiegi', 'Razem']) head.createDiv({ text });
  for (const job of data.jobs) {
    const row = table.createDiv({ cls: 'puls-table-row' });
    const name = row.createDiv({ cls: 'puls-table-name' });
    name.createDiv({ cls: 'puls-run-title', text: job.name });
    name.createDiv({ cls: 'puls-run-meta', text: jobDetail(job) });
    row.createDiv({ cls: 'puls-num', text: String(job.runs) });
    row.createDiv({ cls: 'puls-num', text: job.has_tokens ? formatTokens(job.input + job.output) : '—' });
  }
}

async function renderUsage(root, ctx) {
  const pane = root.createDiv({ cls: 'puls-pane' });
  if (!ctx.has('usage')) {
    pane.createDiv({ cls: 'puls-muted puls-pane-placeholder', text: 'Ten Puls jeszcze nie liczy użycia. Zaktualizuj go w Ustawieniach.' });
    return;
  }
  const days = ctx.state.days || 14;
  const chips = pane.createDiv({ cls: 'puls-chips' });
  for (const n of RANGES) ui.chip(chips, { label: `${n} dni`, active: n === days, onClick: () => { ctx.state.days = n; ctx.rerender(); } });

  const res = await ctx.api.usage(days);
  if (!ctx.isCurrent()) return;
  if (!res.ok) {
    pane.createDiv({ cls: 'puls-form-error', text: `Nie pobrałem użycia: ${res.message}` });
    return;
  }
  renderTiles(pane, res.data);
  renderLimits(pane, res.data);
  renderChart(pane, res.data);
  renderTable(pane, res.data);
  pane.createDiv({ cls: 'puls-hint', text: 'Wejście to tokeny, które model czyta (razem z pamięcią podręczną), a wyjście to tokeny, które pisze. Przy subskrypcji liczą się do limitów konta, nie do rachunku.' });
}

module.exports = { renderUsage };
