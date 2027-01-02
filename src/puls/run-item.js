'use strict';

// Przebieg na liście Historii: kafelek rutyny, notatka i godzina. Po kliknięciu pełna
// notatka, linia z czasem, modelem i tokenami oraz akcje. Pełny wynik pobieramy dopiero
// po kliknięciu.

const { Notice } = require('obsidian');
const ui = require('./ui');
const { describeStatus, hasStatusIcon } = require('./run-status');
const { formatTime, resultText } = require('./format');
const { runTitle, runMeta, runFacts, noteFor } = require('./run-text');
const { lookFor } = require('./routine-look');

function renderFullResult(box, run, ctx) {
  const wrap = box.createDiv({ cls: 'puls-full' });
  const text = wrap.createEl('pre', { cls: 'puls-full-text', text: 'Wczytuję…' });
  ctx.api.run(run.id).then((res) => {
    if (!res.ok) { text.setText(`Nie pobrałem wyniku: ${res.message}`); return; }
    const full = resultText(res.data.stdout) || res.data.error_msg || 'Przebieg nic nie wypisał.';
    text.setText(full);
    const copy = ui.button(wrap, { iconName: 'copy', title: 'Kopiuj wynik', variant: 'quiet', onClick: async () => {
      await navigator.clipboard.writeText(full);
      new Notice('Skopiowano wynik.');
    } });
    copy.addClass('puls-full-copy');
  });
}

function renderFullToggle(row, run, ctx) {
  const isOpen = ctx.state.fullOpen.has(run.id);
  ui.button(row, { label: isOpen ? 'Ukryj wynik' : 'Pełny wynik', onClick: () => {
    if (isOpen) ctx.state.fullOpen.delete(run.id); else ctx.state.fullOpen.add(run.id);
    ctx.rerender();
  } }).setAttr('aria-expanded', String(isOpen));
}

function renderActions(box, run, ctx) {
  const row = box.createDiv({ cls: 'puls-actions puls-actions-start' });
  renderFullToggle(row, run, ctx);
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
  ui.button(row, { label: 'Uruchom ponownie', iconName: 'play', onClick: async () => {
    const res = await ctx.api.triggerJob(run.job_id);
    new Notice(res.ok ? 'Uruchomiono rutynę ponownie.' : `Nie uruchomiłem: ${res.message}`);
    ctx.rerender();
  } });
}

// Tytuł bywa skrótem notatki; drugi raz pokazujemy ją tylko, gdy wiersz ją uciął albo gdy
// mówi coś innego (np. przerwany przebieg).
const NOTE_FITS = 40;

// opts: { job, jobName, expanded, onToggle }
function renderRunItem(list, run, ctx, { job, jobName, expanded, onToggle }) {
  const item = list.createDiv({ cls: `puls-run${expanded ? ' is-expanded' : ''}` });
  const row = item.createDiv({ cls: 'puls-item', attr: { role: 'button', 'aria-expanded': String(expanded) } });
  const isRunning = run.status === 'running';
  ui.tile(row, lookFor(job), 'm');
  const text = row.createDiv({ cls: 'puls-item-text' });
  text.createDiv({ cls: `puls-item-title is-${describeStatus(run.status).tone}`, text: runTitle(run) });
  text.createDiv({ cls: 'puls-item-sub', text: run.status === 'skipped' && run.skip_count > 1 ? runMeta(run, jobName) : jobName });
  if (hasStatusIcon(run)) ui.runIcon(row, run.status);
  if (isRunning) ui.timer(row, run.started_at);
  else row.createDiv({ cls: 'puls-item-when', text: formatTime(run.started_at || run.queued_at) });
  ui.activate(row, onToggle);
  if (!expanded) return item;
  const details = item.createDiv({ cls: 'puls-run-details' });
  if (!ctx.state.fullOpen) ctx.state.fullOpen = new Set();
  const note = noteFor(run);
  if (note !== runTitle(run) || note.length > NOTE_FITS) details.createDiv({ cls: 'puls-note', text: note });
  const facts = runFacts(run);
  if (facts) details.createDiv({ cls: 'puls-muted', text: facts });
  renderActions(details, run, ctx);
  if (ctx.state.fullOpen.has(run.id)) renderFullResult(details, run, ctx);
  return item;
}

module.exports = { renderRunItem };
