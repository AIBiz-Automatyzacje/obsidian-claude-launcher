'use strict';

// Ekran Rutyny: lista (makieta 1a), pusty stan (8a) i szczegóły = edycja (1b, 10a, 10b).
// Nowa rutyna to ten sam ekran szczegółów z pustymi polami. Pola, których starszy Puls
// nie obsługuje (model, polityka limitu, powiadomienia, skrypt sprawdzający), pokazujemy
// tylko, gdy /api/status zgłasza odpowiednią możliwość.

const { Modal, Notice } = require('obsidian');
const ui = require('../ui');
const { describeCron, buildCron, DAY_SHORT, WEEK_ORDER, INTERVAL_MINUTES, defaultRunOnWake } = require('../schedule');
const { emptyForm, jobToForm, formToPayload, defaultNotifyMode, modelOptions } = require('../routine-form');
const { describeStatus } = require('../run-status');
const { DECIDE_RUNS, latestByJob, decisionsFor, renderDecide } = require('../decide');
const { formatShortDate, parsePulsDate } = require('../format');
const { runTitle, runMeta } = require('../run-text');

const TRIGGER_LABEL = {
  scheduled: 'Z harmonogramu',
  manual: 'Test ręczny',
  webhook: 'Na sygnał',
  wake: 'Po wybudzeniu',
  retry: 'Ponowienie',
  resume: 'Dokończony po starcie',
};

function scheduleLine(job) {
  if (!job.cron_expr && job.webhook_token) return 'Na sygnał (webhook)';
  const text = describeCron(job.cron_expr);
  return job.enabled ? text : `Wyłączona. Wcześniej: ${text.charAt(0).toLowerCase()}${text.slice(1)}`;
}

function skillLabel(job) {
  if (job.job_type === 'script') return 'skrypt';
  return job.skill_name ? `/${job.skill_name}` : 'instrukcja';
}

class ConfirmModal extends Modal {
  constructor(app, { title, body, confirm, onConfirm }) {
    super(app);
    Object.assign(this, { title, body, confirmLabel: confirm, onConfirm });
  }

  onOpen() {
    this.titleEl.setText(this.title);
    this.contentEl.createDiv({ cls: 'puls-muted', text: this.body });
    const row = this.contentEl.createDiv({ cls: 'puls-actions' });
    ui.button(row, { label: 'Anuluj', variant: 'quiet', onClick: () => this.close() });
    ui.button(row, { label: this.confirmLabel, variant: 'danger', onClick: () => { this.close(); this.onConfirm(); } });
  }

  onClose() { this.contentEl.empty(); }
}

// === Lista ===

async function renderList(root, ctx, { selectedId = null, isWide = false } = {}) {
  const [jobsRes, recentRes] = await Promise.all([ctx.api.jobs(), ctx.api.recentRuns(DECIDE_RUNS)]);
  if (!ctx.isCurrent()) return;
  if (!jobsRes.ok) {
    root.createDiv({ cls: 'puls-muted', text: `Nie pobrałem rutyn: ${jobsRes.message}` });
    return;
  }
  // Rutyny techniczne (np. synchronizacja skrzynki co minutę) panel też chowa.
  const jobs = jobsRes.data.filter((j) => !j.routine);
  const recent = recentRes.ok ? recentRes.data : [];
  const lastRun = latestByJob(recent);

  if (jobs.length === 0) {
    renderEmpty(root, ctx);
    return;
  }

  renderDecide(root, decisionsFor(jobs, recent), {
    onOpen: (job) => ctx.navigate('routines', { jobId: job.id }),
  });

  const filter = ctx.state.filter || 'all';
  const counts = { all: jobs.length, on: jobs.filter((j) => j.enabled).length, off: jobs.filter((j) => !j.enabled).length };
  const bar = root.createDiv({ cls: 'puls-bar' });
  const chips = bar.createDiv({ cls: 'puls-chips' });
  for (const [value, label] of [['all', 'Wszystkie'], ['on', 'Aktywne'], ['off', 'Wyłączone']]) {
    ui.chip(chips, { label: `${label} ${counts[value]}`, active: filter === value, onClick: () => { ctx.state.filter = value; ctx.rerender(); } });
  }
  bar.createDiv({ cls: 'puls-spacer' });
  // W szerokim lista ma 360 px — „Nowa” to sam plus z podpowiedzią (Figma S1).
  ui.button(bar, { label: 'Nowa rutyna', shortLabel: isWide ? '' : 'Nowa', iconName: 'plus', variant: 'primary', onClick: () => ctx.navigate('routines', { jobId: 'new' }) });

  const list = ui.card(root, 'puls-list');
  const visible = jobs.filter((j) => filter === 'all' || (filter === 'on' ? j.enabled : !j.enabled));
  for (const job of visible) {
    const row = list.createDiv({ cls: `puls-routine-row${job.enabled ? '' : ' is-disabled'}${String(job.id) === String(selectedId) ? ' is-selected' : ''}` });
    ui.activate(row, () => ctx.navigate('routines', { jobId: job.id }));

    const text = row.createDiv({ cls: 'puls-routine-text' });
    const l1 = text.createDiv({ cls: 'puls-routine-l1' });
    l1.createSpan({ cls: 'puls-routine-name', text: job.name });
    l1.createSpan({ cls: 'puls-mono-small', text: skillLabel(job) });
    text.createDiv({ cls: 'puls-routine-l2', text: scheduleLine(job) });
    const r = lastRun.get(job.id);
    const l3 = text.createDiv({ cls: 'puls-routine-l3' });
    if (r) {
      const d = describeStatus(r.status);
      ui.icon(l3, d.icon, 15, `is-${d.tone}`);
      l3.createSpan({ cls: `puls-routine-result is-${d.tone}`, text: d.label });
      l3.createSpan({ cls: 'puls-routine-date', text: r.status === 'running' ? `od ${formatShortDate(r.started_at).replace('dziś, ', '')}` : formatShortDate(r.started_at || r.finished_at) });
    } else {
      l3.createSpan({ cls: 'puls-routine-date', text: job.next_run ? `Pierwszy przebieg: ${formatShortDate(job.next_run)}` : 'Jeszcze nie działała' });
    }

    ui.toggle(row, {
      on: Boolean(job.enabled),
      label: job.enabled ? 'Wyłącz rutynę' : 'Włącz rutynę',
      onChange: async () => {
        const res = await ctx.api.toggleJob(job.id);
        if (!res.ok) new Notice(`Nie przełączyłem rutyny: ${res.message}`);
        ctx.rerender();
      },
    });
    if (!isWide) ui.icon(row, 'arrowRight', 16, 'puls-faint');
  }
}

function renderEmpty(root, ctx) {
  const box = root.createDiv({ cls: 'puls-empty' });
  const circle = box.createDiv({ cls: 'puls-empty-circle' });
  ui.icon(circle, 'routines', 30);
  const text = box.createDiv({ cls: 'puls-empty-text' });
  text.createDiv({ cls: 'puls-empty-title', text: 'Nie masz jeszcze żadnej rutyny' });
  text.createDiv({ cls: 'puls-empty-desc', text: 'Rutyna to zadanie, które Puls wykonuje sam o wybranej porze, np. przegląd skrzynki w dni robocze o 8:30.' });
  ui.button(box, { label: 'Utwórz rutynę', iconName: 'plus', variant: 'primary', onClick: () => ctx.navigate('routines', { jobId: 'new' }) });
}

// === Szczegóły / edycja ===

// Czy formularz różni się od zapisanej rutyny. Porównujemy z odciskiem z chwili otwarcia,
// nie z odpowiedzi API: pola pomijane przez starszego Pulsa nie mogą udawać zmiany.
function isDirty(ctx, form) {
  return JSON.stringify([form, ctx.state.tab]) !== ctx.state.savedForm;
}

// Walidacja na żywo bez przerysowania: przyciski przygaszone, dopóki formularz jest
// niepoprawny (makiety 11a–11e), a błąd pola pojawia się dopiero po wyjściu z niego
// albo po próbie zapisu — kursant nie dostaje czerwieni przy pierwszej literze.
function createValidation(ctx, form) {
  if (!ctx.state.touched) ctx.state.touched = new Set();
  const slots = {};
  const gated = [];
  let unsaved = null;
  const refresh = () => {
    const out = formToPayload(form, { onSignal: ctx.state.tab === 'signal' });
    if (unsaved) unsaved.toggleClass('is-hidden', !isDirty(ctx, form));
    const errors = out.ok ? {} : out.errors;
    for (const [name, body] of Object.entries(slots)) {
      const isVisible = ctx.state.submitted || ctx.state.touched.has(name);
      ui.setFieldError(body, isVisible ? errors[name] : null);
    }
    for (const btn of gated) btn.toggleClass('is-dimmed', !out.ok);
    return out;
  };
  return {
    slot: (name, body) => { slots[name] = body; },
    gate: (btn) => { gated.push(btn); },
    unsavedHint: (el) => { unsaved = el; },
    blur: (name) => () => { ctx.state.touched.add(name); refresh(); },
    refresh,
  };
}

function renderDetailHead(root, ctx, { form, job, isNew, isWide, validation }) {
  const head = root.createDiv({ cls: 'puls-bar puls-detail-head' });
  if (!isWide) {
    ui.button(head, { label: 'Rutyny', iconName: 'arrowLeft', variant: 'quiet', onClick: () => { ctx.state.form = null; ctx.navigate('routines'); } });
  }
  head.createDiv({ cls: 'puls-spacer' });
  if (!isNew) {
    const active = head.createDiv({ cls: 'puls-inline' });
    active.createSpan({ cls: 'puls-label-inline', text: 'Aktywna' });
    ui.toggle(active, { on: form.enabled, label: 'Aktywna', onChange: (v) => { form.enabled = v; ctx.rerender(); } });
  }
  const test = ui.button(head, {
    label: 'Uruchom test', shortLabel: 'Test', iconName: 'play', disabled: isNew,
    title: isNew ? 'Zapisz rutynę, żeby ją przetestować' : undefined,
    onClick: async () => {
      const res = await ctx.api.triggerJob(job.id);
      const started = isDirty(ctx, form)
        ? 'Test ruszył na zapisanej wersji. Twoje zmiany nie są jeszcze zapisane.'
        : 'Test ruszył. Wynik zobaczysz w przebiegach poniżej.';
      new Notice(res.ok ? started : `Nie uruchomiłem testu: ${res.message}`);
      ctx.rerender();
    },
  });
  validation.gate(test);
  const save = ui.button(head, {
    label: 'Zapisz', variant: 'primary',
    onClick: async () => {
      ctx.state.submitted = true;
      const out = validation.refresh();
      if (!out.ok) return;
      const res = isNew ? await ctx.api.createJob(out.payload) : await ctx.api.updateJob(job.id, out.payload);
      if (!res.ok) { new Notice(`Nie zapisałem: ${res.message}`); return; }
      if (ctx.state.tab === 'signal' && !res.data.webhook_token) await ctx.api.createWebhook(res.data.id);
      resetForm(ctx);
      new Notice('Zapisano.');
      ctx.navigate('routines', { jobId: res.data.id });
    },
  });
  validation.gate(save);
}

function resetForm(ctx) {
  ctx.state.form = null;
  ctx.state.touched = new Set();
  ctx.state.submitted = false;
  ctx.state.customCron = false;
}

function renderWhat(root, ctx, { form, skillsRes, validation }) {
  if (form.type === 'script') {
    const cmd = ui.field(root, { label: 'Komenda', hint: 'Skrypt działa bez Claude, więc nie zużywa tokenów.' });
    ui.textInput(cmd, { value: form.command, mono: true, placeholder: 'scripts/backup-vault.mjs', onInput: (v) => { form.command = v; validation.refresh(); }, onBlur: validation.blur('command') });
    validation.slot('command', cmd);
    return;
  }
  // Bez pola Model (starszy Puls) Skill zajmuje całą szerokość — siatka auto-fit.
  const cols = root.createDiv({ cls: 'puls-cols' });
  const skillBody = ui.field(cols, { label: 'Skill' });
  const skills = skillsRes.ok ? skillsRes.data : [];
  const options = [{ value: '', label: '— bez skilla, tylko instrukcja —' },
    ...skills.map((s) => ({ value: s.dir_name, label: `/${s.dir_name}` }))];
  if (form.skill && !skills.some((s) => s.dir_name === form.skill)) options.push({ value: form.skill, label: `/${form.skill} (nie znaleziono)` });
  ui.select(skillBody, { options, value: form.skill, mono: true, onChange: (v) => { form.skill = v; validation.refresh(); } });
  if (ctx.has('jobs.model')) {
    const modelBody = ui.field(cols, { label: 'Model' });
    ui.select(modelBody, { options: modelOptions(form.model), value: form.model || '', onChange: (v) => { form.model = v; validation.refresh(); } });
  }

  const instr = ui.field(root, {
    label: 'Instrukcja',
    hint: 'Napisz, co ma zrobić i jak ma wyglądać wynik. Bez skilla instrukcja jest całym zadaniem.',
  });
  ui.textArea(instr, { value: form.instructions, rows: 4, onInput: (v) => { form.instructions = v; validation.refresh(); }, onBlur: validation.blur('instructions') });
  validation.slot('instructions', instr);
}

// Dozwolone narzędzia (Figma 10c). Przy sygnale treść przychodzi z zewnątrz, stąd podpowiedź.
function renderAllowedTools(root, ctx, { form, validation }) {
  if (form.type === 'script' || !ctx.has('jobs.allowed-tools')) return;
  const isLimited = typeof form.allowedTools === 'string';
  const hint = ctx.state.tab === 'signal'
    ? 'Treść sygnału przysyła ktoś z zewnątrz, więc daj rutynie tylko to, czego potrzebuje.'
    : isLimited ? 'Rutyna nie użyje niczego spoza listy. Po zmianie uruchom test.' : '';
  const body = ui.field(root, { label: 'Dozwolone narzędzia', hint });
  ui.chipGroup(body, {
    options: [{ value: false, label: 'Wszystkie' }, { value: true, label: 'Tylko wybrane' }],
    value: isLimited,
    onChange: (v) => { form.allowedTools = v ? form.allowedTools || '' : null; ctx.rerender(); },
  });
  if (!isLimited) return;
  ui.textInput(body, { value: form.allowedTools, mono: true, placeholder: 'Read, Edit, Bash(git *)', onInput: (v) => { form.allowedTools = v; validation.refresh(); }, onBlur: validation.blur('allowedTools') });
  validation.slot('allowedTools', body);
}

function renderPolicies(root, ctx, { form, validation }) {
  // Polityki: limit konta (krok 5) i wyłączony komputer (run_on_wake, jest od 1.x).
  const policies = root.createDiv({ cls: 'puls-cols' });
  if (form.type !== 'script' && ctx.has('jobs.limit-policy')) {
    const lim = ui.field(policies, { label: 'Gdy konto osiągnie limit' });
    ui.chipGroup(lim, { options: [{ value: 'wait', label: 'Zaczekaj do resetu i wznów' }, { value: 'skip', label: 'Pomiń' }], value: form.limitPolicy || 'wait', onChange: (v) => { form.limitPolicy = v; ctx.rerender(); } });
  }
  if (ctx.has('jobs.notify-mode')) renderNotify(policies, ctx, form);
  if (ctx.state.tab !== 'schedule') return;
  if (form.type !== 'script' && ctx.has('jobs.check-script')) renderCheckScript(policies, form, validation);
  const wake = ui.field(policies, { label: 'Gdy komputer był wyłączony', hint: 'Dotyczy wyłączenia. Po uśpieniu zaległy przebieg rusza zawsze.' });
  const cron = buildCron(form.schedule) || '';
  const current = form.runOnWake === null || form.runOnWake === undefined ? defaultRunOnWake(cron) : form.runOnWake;
  ui.chipGroup(wake, { options: [{ value: true, label: 'Uruchom po starcie' }, { value: false, label: 'Pomiń' }], value: current, onChange: (v) => { form.runOnWake = v; ctx.rerender(); } });
}

// Skrypt sprawdzający (#16): odpalany przed przebiegiem z harmonogramu. Ostatnia linia
// {"wakeAgent": false} = cichy wpis bez modelu, czyli rutyna „nic nowego” nie zużywa limitu.
function renderCheckScript(parent, form, validation) {
  const body = ui.field(parent, { label: 'Skrypt sprawdzający (opcjonalnie)', hint: 'Rusza przed zaplanowanym przebiegiem. Gdy wypisze na końcu {"wakeAgent": false}, Claude nie startuje.' });
  ui.textInput(body, { value: form.checkScript, mono: true, placeholder: 'scripts/sprawdz-skrzynke.mjs', onInput: (v) => { form.checkScript = v; validation.refresh(); }, onBlur: validation.blur('checkScript') });
  validation.slot('checkScript', body);
}

// Powiadomienia (krok 5, Figma: „Tylko o porażce / Zawsze / Nigdy”): kiedy pisać i którym
// kanałem. Adresy kanałów są w Ustawieniach, tu tylko wybór.
function renderNotify(parent, ctx, form) {
  const mode = form.notifyMode || defaultNotifyMode(form.type);
  const body = ui.field(parent, { label: 'Powiadomienia', hint: mode === 'never' ? '' : 'Adresy Discorda i Telegrama ustawiasz w Ustawieniach.' });
  ui.chipGroup(body, {
    options: [{ value: 'failure', label: 'Tylko o porażce' }, { value: 'always', label: 'Zawsze' }, { value: 'never', label: 'Nigdy' }],
    value: mode,
    onChange: (v) => { form.notifyMode = v; ctx.rerender(); },
  });
  if (mode === 'never') return;
  const channels = body.createDiv({ cls: 'puls-chips' });
  ui.chip(channels, { label: 'Discord', active: form.discord, onClick: () => { form.discord = !form.discord; ctx.rerender(); } });
  ui.chip(channels, { label: 'Telegram', active: form.telegram, onClick: () => { form.telegram = !form.telegram; ctx.rerender(); } });
}

function renderDeleteZone(root, ctx, job) {
  const danger = root.createDiv({ cls: 'puls-bar puls-danger-zone' });
  ui.button(danger, {
    label: 'Usuń rutynę', iconName: 'delete', variant: 'danger',
    onClick: () => new ConfirmModal(ctx.app, {
      title: `Usunąć „${job.name}”?`,
      body: 'Rutyna i jej historia przebiegów znikną. Tego nie da się cofnąć.',
      confirm: 'Usuń',
      onConfirm: async () => {
        const res = await ctx.api.deleteJob(job.id);
        if (!res.ok) { new Notice(`Nie usunąłem: ${res.message}`); return; }
        resetForm(ctx);
        ctx.navigate('routines');
      },
    }).open(),
  });
}

async function loadJob(root, ctx, jobId) {
  const res = await ctx.api.job(jobId);
  if (res.ok) return res.data;
  root.createDiv({ cls: 'puls-muted', text: res.kind === 'not_found' ? 'Tej rutyny już nie ma.' : `Nie pobrałem rutyny: ${res.message}` });
  ui.button(root, { label: 'Rutyny', iconName: 'arrowLeft', variant: 'quiet', onClick: () => ctx.navigate('routines') });
  return null;
}

async function renderDetail(root, ctx, jobId, { isWide = false } = {}) {
  const isNew = jobId === 'new';
  const job = isNew ? null : await loadJob(root, ctx, jobId);
  if (!isNew && !job) return;

  // Formularz żyje w stanie widoku, żeby przerysowanie (np. zmiana zakładki) nie gubiło edycji.
  const key = isNew ? 'new' : String(job.id);
  if (!ctx.state.form || ctx.state.formKey !== key) {
    resetForm(ctx);
    ctx.state.formKey = key;
    ctx.state.form = isNew ? emptyForm() : jobToForm(job);
    ctx.state.tab = !isNew && !job.cron_expr && job.webhook_token ? 'signal' : 'schedule';
    ctx.state.savedForm = JSON.stringify([ctx.state.form, ctx.state.tab]);
  }
  const form = ctx.state.form;
  // Wszystkie dane PRZED rysowaniem: formularz powstaje w jednym kroku, więc litery wpisane
  // w trakcie odświeżania nie giną między starą a nową wersją ekranu.
  const [skillsRes, envRes, runsRes] = await Promise.all([
    ctx.api.skills(), ctx.api.env(), isNew ? null : ctx.api.runs({ jobId: job.id, limit: 5 }),
  ]);
  if (!ctx.isCurrent()) return;
  const validation = createValidation(ctx, form);

  renderDetailHead(root, ctx, { form, job, isNew, isWide, validation });
  const title = root.createDiv({ cls: 'puls-title-row' });
  title.createDiv({ cls: 'puls-h1', text: isNew ? 'Nowa rutyna' : job.name });
  if (!isNew) validation.unsavedHint(title.createDiv({ cls: 'puls-muted', text: 'Niezapisane zmiany' }));

  const nameBody = ui.field(root, { label: 'Nazwa' });
  ui.textInput(nameBody, { value: form.name, placeholder: 'np. Przegląd skrzynki', onInput: (v) => { form.name = v; validation.refresh(); }, onBlur: validation.blur('name') });
  validation.slot('name', nameBody);

  const typeBody = ui.field(root, { label: 'Co uruchomić' });
  ui.chipGroup(typeBody, {
    options: [{ value: 'claude', label: 'Skill' }, { value: 'script', label: 'Skrypt' }],
    value: form.type,
    onChange: (v) => { form.type = v; ctx.rerender(); },
  });

  renderWhen(root, ctx, { form, job, validation, env: envRes.ok ? envRes.data : {} });
  renderWhat(root, ctx, { form, skillsRes, validation });
  renderAllowedTools(root, ctx, { form, validation });
  renderPolicies(root, ctx, { form, validation });
  validation.refresh();

  if (isNew) return;
  renderRecentRuns(root, ctx, job, runsRes);
  renderDeleteZone(root, ctx, job);
}

function renderWhen(root, ctx, { form, job, validation, env }) {
  const box = ui.card(root, 'puls-when');
  const head = box.createDiv({ cls: 'puls-bar' });
  head.createDiv({ cls: 'puls-h3', text: 'Kiedy uruchamiać' });
  head.createDiv({ cls: 'puls-spacer' });
  const tabs = head.createDiv({ cls: 'puls-tabs' });
  for (const [value, label, iconName] of [['schedule', 'Harmonogram', 'clock'], ['signal', 'Na sygnał', 'webhook']]) {
    const t = tabs.createEl('button', { cls: `puls-tab${ctx.state.tab === value ? ' is-active' : ''}` });
    ui.icon(t, iconName, 13);
    t.createSpan({ text: label });
    t.addEventListener('click', () => { ctx.state.tab = value; ctx.rerender(); });
  }

  if (ctx.state.tab === 'signal') {
    box.createDiv({ cls: 'puls-muted', text: 'Rutyna rusza, gdy inna aplikacja otworzy ten adres.' });
    // Samo zajrzenie po adres i „Zapisz” kasowałoby harmonogram bez uprzedzenia.
    if (job && job.cron_expr) box.createDiv({ cls: 'puls-muted', text: `Zapis z tej zakładki wyłączy harmonogram (${describeCron(job.cron_expr)}). Żeby działał dalej, wróć do zakładki „Harmonogram”.` });
    if (!job || !job.webhook_token) {
      box.createDiv({ cls: 'puls-muted', text: 'Adres powstanie po zapisaniu rutyny.' });
      return;
    }
    const base = env.webhook_base_url || ctx.baseUrl;
    const url = `${base.replace(/\/$/, '')}/webhook/${job.webhook_token}`;
    const fieldBody = ui.field(box, { label: 'Adres webhooka' });
    const row = fieldBody.createDiv({ cls: 'puls-bar' });
    row.createDiv({ cls: 'puls-input is-mono puls-grow', text: `${base.replace(/\/$/, '')}/webhook/••••••${job.webhook_token.slice(-4)}` });
    ui.button(row, { label: 'Kopiuj', iconName: 'copy', onClick: async () => { await navigator.clipboard.writeText(url); new Notice('Skopiowano adres webhooka.'); } });
    const regen = box.createDiv({ cls: 'puls-bar' });
    regen.createDiv({ cls: 'puls-hint', text: 'Po zmianie stary adres przestanie działać.' });
    regen.createDiv({ cls: 'puls-spacer' });
    ui.button(regen, { label: 'Wygeneruj nowy', iconName: 'resumed', onClick: async () => {
      const res = await ctx.api.createWebhook(job.id);
      new Notice(res.ok ? 'Nowy adres gotowy. Stary już nie działa.' : `Nie wygenerowałem: ${res.message}`);
      ctx.rerender();
    } });
    const warn = box.createDiv({ cls: 'puls-warning' });
    ui.icon(warn, 'attention', 16);
    warn.createDiv({ text: 'Samo otwarcie linku w przeglądarce (GET) też uruchamia rutynę. Nie wklejaj go na czacie ani w dokumentach.' });
    return;
  }

  const spec = form.schedule;
  const freq = box.createDiv({ cls: 'puls-bar' });
  const chips = freq.createDiv({ cls: 'puls-chips' });
  const time = spec.time || '8:30';
  const choices = [
    ['daily', 'Codziennie', { kind: 'daily', time }],
    ['weekdays', 'W dni robocze', { kind: 'weekdays', time }],
    ['weekly', 'Co tydzień', { kind: 'weekly', days: spec.days && spec.days.length ? spec.days : [1], time }],
    ['interval', 'Co N minut', { kind: 'interval', minutes: spec.minutes || 15 }],
  ];
  for (const [kind, label, next] of choices) {
    ui.chip(chips, { label, active: spec.kind === kind, onClick: () => { form.schedule = next; ctx.rerender(); } });
  }
  freq.createDiv({ cls: 'puls-spacer' });
  if (['daily', 'weekdays', 'weekly'].includes(spec.kind)) {
    const t = freq.createDiv({ cls: 'puls-time' });
    ui.icon(t, 'clock', 14);
    const input = t.createEl('input', { cls: 'puls-time-input', attr: { type: 'text', inputmode: 'numeric', 'aria-label': 'Godzina' } });
    input.value = time;
    input.addEventListener('change', () => { form.schedule = { ...spec, time: input.value.trim() }; ctx.rerender(); });
  }
  if (spec.kind === 'interval') {
    // Lista dzielników 60 zamiast wpisywania liczby (makieta 11c/11e).
    const t = freq.createDiv({ cls: 'puls-time' });
    t.createSpan({ text: 'co' });
    ui.select(t, {
      options: INTERVAL_MINUTES.map((n) => ({ value: String(n), label: `${n} min` })),
      value: String(spec.minutes || 15),
      onChange: (v) => { form.schedule = { kind: 'interval', minutes: Number(v) }; ctx.rerender(); },
    });
  }
  if (spec.kind === 'weekly') {
    const days = box.createDiv({ cls: 'puls-chips' });
    for (const d of WEEK_ORDER) {
      const on = spec.days.includes(d);
      ui.chip(days, { label: DAY_SHORT[d], active: on, onClick: () => {
        const next = on ? spec.days.filter((x) => x !== d) : [...spec.days, d];
        if (next.length) { form.schedule = { ...spec, days: next }; ctx.rerender(); }
      } });
    }
  }
  if (spec.kind === 'custom' || spec.kind === 'hourly' || ctx.state.customCron) {
    const body = ui.field(box, { label: 'Własny harmonogram (cron)', hint: 'Pięć pól: minuta, godzina, dzień miesiąca, miesiąc, dzień tygodnia.' });
    ui.textInput(body, {
      value: buildCron(spec) || spec.cron || '', mono: true, placeholder: '30 8 * * 1-5',
      onInput: (v) => { form.schedule = { kind: 'custom', cron: v }; validation.refresh(); },
      onBlur: validation.blur('schedule'),
    });
    validation.slot('schedule', body);
  } else {
    // Godzina w złym formacie albo brak dni — błąd pod całym blokiem „Kiedy”.
    const slot = ui.field(box, { cls: 'puls-field-bare' });
    validation.slot('schedule', slot);
    ctx.state.touched.add('schedule');
  }
  if (job && job.next_run && ctx.state.formKey === String(job.id)) {
    const next = parsePulsDate(job.next_run);
    if (next) box.createDiv({ cls: 'puls-muted', text: `Następny przebieg: ${formatShortDate(next)}` });
  }
  if (spec.kind !== 'custom' && !ctx.state.customCron) {
    const link = box.createEl('a', { cls: 'puls-link', text: 'Własny harmonogram' });
    link.addEventListener('click', () => { ctx.state.customCron = true; form.schedule = { kind: 'custom', cron: buildCron(spec) || '' }; ctx.rerender(); });
  }
}

function renderRecentRuns(root, ctx, job, res) {
  const head = root.createDiv({ cls: 'puls-bar puls-section-head' });
  head.createDiv({ cls: 'puls-h3', text: 'Ostatnie przebiegi' });
  head.createDiv({ cls: 'puls-spacer' });
  const all = head.createEl('a', { cls: 'puls-link', text: 'Cała historia' });
  all.addEventListener('click', () => ctx.navigate('history', { jobId: job.id }));

  const runs = res.ok ? res.data : [];
  if (!runs.length) {
    root.createDiv({ cls: 'puls-muted', text: res.ok ? 'Ta rutyna jeszcze nie działała. Sprawdź ją przyciskiem „Uruchom test”.' : `Nie pobrałem przebiegów: ${res.message}` });
    return;
  }
  const list = ui.card(root, 'puls-list');
  for (const run of runs) {
    const row = list.createDiv({ cls: 'puls-run-row is-clickable', attr: { role: 'button' } });
    ui.activate(row, () => ctx.navigate('history', { jobId: job.id, runId: run.id }));
    const text = row.createDiv({ cls: 'puls-run-text' });
    text.createDiv({ cls: 'puls-run-title', text: run.status === 'success' && !run.result_note ? TRIGGER_LABEL[run.trigger_type] || 'Przebieg' : runTitle(run) });
    text.createDiv({ cls: 'puls-run-meta', text: runMeta(run) });
    ui.status(row, run.status);
  }
}

async function renderRoutines(root, ctx) {
  const jobId = ctx.params && ctx.params.jobId;
  if (ctx.layout === 'wide') {
    // Szeroki (≥ 900 px, Figma S1): lista i szczegóły obok siebie. Każdy panel jest
    // osobnym kontenerem, więc szczegóły (~480 px) same biorą zasady kompaktowe.
    const split = root.createDiv({ cls: 'puls-split' });
    const left = split.createDiv({ cls: 'puls-pane puls-pane-list' });
    const right = split.createDiv({ cls: 'puls-pane puls-pane-detail' });
    if (!jobId) {
      resetForm(ctx);
      right.createDiv({ cls: 'puls-empty-desc puls-pane-placeholder', text: 'Wybierz rutynę z listy albo utwórz nową.' });
    }
    await Promise.all([
      renderList(left, ctx, { selectedId: jobId, isWide: true }),
      jobId ? renderDetail(right, ctx, jobId, { isWide: true }) : null,
    ]);
    return;
  }
  const pane = root.createDiv({ cls: 'puls-pane' });
  if (jobId) return renderDetail(pane, ctx, jobId);
  resetForm(ctx);
  return renderList(pane, ctx);
}

module.exports = { renderRoutines, scheduleLine, skillLabel };
