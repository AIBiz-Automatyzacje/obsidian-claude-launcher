'use strict';

// Przebieg na liście Historii (Figma 4, 9a, 9b, K5): wiersz z tytułem i metadanymi,
// po kliknięciu szczegóły — fakty, notatka z wyniku, pełny wynik (zwinięty, ładowany
// dopiero po rozwinięciu) i akcja: Przerwij dla trwającego, Uruchom ponownie dla reszty.

const { Notice } = require('obsidian');
const ui = require('./ui');
const { describeStatus } = require('./run-status');
const { formatShortDate, formatDuration, formatTokens, modelLabel, runTokens, resultText } = require('./format');
const { runTitle, runMeta, runDuration, noteFor } = require('./run-text');

function renderFacts(box, run) {
  const facts = box.createDiv({ cls: 'puls-facts' });
  const fact = (label, value) => {
    const f = facts.createDiv({ cls: 'puls-fact' });
    f.createDiv({ cls: 'puls-fact-label', text: label });
    f.createDiv({ cls: 'puls-fact-value', text: value });
  };
  const ms = runDuration(run);
  const tokens = runTokens(run);
  fact('Start', formatShortDate(run.started_at || run.queued_at));
  fact('Czas trwania', ms === null ? '–' : formatDuration(ms));
  fact('Tokeny', run.status === 'running' ? 'w trakcie' : tokens === null ? '–' : formatTokens(tokens));
  fact('Model', modelLabel(run.model));
}

function renderFullResult(box, run, ctx) {
  const wrap = box.createDiv({ cls: 'puls-full' });
  const head = wrap.createEl('button', { cls: 'puls-full-head' });
  const open = ctx.state.fullOpen && ctx.state.fullOpen.has(run.id);
  ui.icon(head, open ? 'arrowDown' : 'arrowRight', 14);
  head.createSpan({ text: 'Pełny wynik' });
  head.addEventListener('click', () => {
    if (!ctx.state.fullOpen) ctx.state.fullOpen = new Set();
    if (open) ctx.state.fullOpen.delete(run.id); else ctx.state.fullOpen.add(run.id);
    ctx.rerender();
  });
  if (!open) return;
  const text = wrap.createEl('pre', { cls: 'puls-full-text', text: 'Wczytuję…' });
  ctx.api.run(run.id).then((res) => {
    if (!res.ok) { text.setText(`Nie pobrałem wyniku: ${res.message}`); return; }
    const full = resultText(res.data.stdout) || res.data.error_msg || 'Przebieg nic nie wypisał.';
    text.setText(full);
    const copy = ui.button(head, { label: 'Kopiuj', shortLabel: '', iconName: 'copy', variant: 'quiet', onClick: async (evt) => {
      evt.stopPropagation();
      await navigator.clipboard.writeText(full);
      new Notice('Skopiowano wynik.');
    } });
    copy.addClass('puls-full-copy');
  });
}

function renderActions(box, run, ctx) {
  const row = box.createDiv({ cls: 'puls-actions puls-actions-start' });
  if (run.status === 'running') {
    ui.button(row, { label: 'Przerwij', variant: 'danger', onClick: async () => {
      const res = await ctx.api.killRun(run.id);
      if (!res.ok) new Notice(`Nie przerwałem przebiegu: ${res.message}`);
      ctx.rerender();
    } });
    return;
  }
  if (run.status === 'queued') {
    // Np. przebieg czekający kilka godzin na reset limitu konta.
    if (!ctx.has('runs.cancel-queued')) return;
    ui.button(row, { label: 'Anuluj', variant: 'danger', onClick: async () => {
      const res = await ctx.api.killRun(run.id);
      if (!res.ok) new Notice(`Nie anulowałem przebiegu: ${res.message}`);
      ctx.rerender();
    } });
    return;
  }
  ui.button(row, { label: 'Uruchom ponownie', iconName: 'resumed', onClick: async () => {
    const res = await ctx.api.triggerJob(run.job_id);
    new Notice(res.ok ? 'Uruchomiono rutynę ponownie.' : `Nie uruchomiłem: ${res.message}`);
    ctx.rerender();
  } });
}

// opts: { jobName, expanded, onToggle }
function renderRunItem(list, run, ctx, { jobName, expanded, onToggle }) {
  const item = list.createDiv({ cls: `puls-run-item${expanded ? ' is-expanded' : ''}` });
  const row = item.createDiv({ cls: 'puls-run-row is-clickable', attr: { role: 'button', 'aria-expanded': String(expanded) } });
  const text = row.createDiv({ cls: 'puls-run-text' });
  text.createDiv({ cls: 'puls-run-title', text: runTitle(run) });
  text.createDiv({ cls: 'puls-run-meta', text: runMeta(run, jobName) });
  ui.status(row, run.status);
  ui.icon(row, expanded ? 'arrowDown' : 'arrowRight', 15, 'puls-faint puls-run-chevron');
  ui.activate(row, onToggle);
  if (!expanded) return item;
  const details = item.createDiv({ cls: 'puls-run-details' });
  renderFacts(details, run);
  const note = details.createDiv({ cls: 'puls-note' });
  note.createDiv({ cls: 'puls-fact-label', text: 'Notatka z wyniku' });
  note.createDiv({ cls: 'puls-note-text', text: noteFor(run) });
  renderFullResult(details, run, ctx);
  renderActions(details, run, ctx);
  return item;
}

module.exports = { renderRunItem };
