'use strict';

// Ekran Rutyny: lista w grupach (czekają na Ciebie, pracują, aktywne, wyłączone),
// szczegóły = edycja, szeroki układ z obiema częściami obok siebie.
// Nowa rutyna to ten sam ekran szczegółów z pustymi polami. Pola, których starszy Puls
// nie obsługuje (model, polityka limitu, powiadomienia, skrypt sprawdzający), pokazujemy
// tylko, gdy /api/status zgłasza odpowiednią możliwość.

const { Menu, Modal, Notice } = require('obsidian');
const ui = require('../ui');
const { describeCron, buildCron, DAY_SHORT, WEEK_ORDER, INTERVAL_MINUTES, defaultRunOnWake, frequencyLabel, withFrequency, FREQUENCIES } = require('../schedule');
const { emptyForm, jobToForm, formToPayload, defaultNotifyMode, modelOptions } = require('../routine-form');
const { describeStatus, hasStatusIcon } = require('../run-status');
const { DECIDE_RUNS, decisionTitle, groupRoutines } = require('../decide');
const { plural } = require('../calendar');
const { formatShortDate, shortDateParts } = require('../format');
const { runTitle } = require('../run-text');
const { COLORS, COLOR_LABEL, KINDS, lookFor, formatLook } = require('../routine-look');

const TRIGGER_LABEL = {
  scheduled: 'Z harmonogramu',
  manual: 'Test ręczny',
  webhook: 'Na sygnał',
  wake: 'Po wybudzeniu',
  retry: 'Ponowienie',
  resume: 'Dokończony po starcie',
};

// Kolumna przed przełącznikiem: kiedy rutyna ruszy. Dwie linie jak po lewej (godzina przy
// nazwie, dzień przy wyniku), żeby przełącznik stał równo pośrodku; stan bez terminu ma jedną.
function renderNext(row, job, run) {
  const next = row.createDiv({ cls: 'puls-item-next' });
  if (run && run.status === 'running') {
    ui.timer(next, run.started_at);
    next.createDiv({ cls: 'puls-item-when', text: 'teraz' });
    return;
  }
  const parts = job.enabled && job.next_run ? shortDateParts(job.next_run) : null;
  if (parts) {
    next.createDiv({ cls: 'puls-item-time', text: parts.time });
    next.createDiv({ cls: 'puls-item-when', text: parts.day });
    return;
  }
  const label = !job.enabled ? 'wyłączona' : job.webhook_token ? 'na sygnał' : 'ręcznie';
  next.createDiv({ cls: 'puls-item-when', text: label });
}

class ConfirmModal extends Modal {
  constructor(app, { title, body, confirm, onConfirm }) {
    super(app);
    Object.assign(this, { title, body, confirmLabel: confirm, onConfirm });
  }

  onOpen() {
    this.modalEl.addClass('puls-scope');
    this.contentEl.addClass('puls-ui');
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
  if (jobs.length === 0) {
    renderEmpty(root, ctx);
    return;
  }

  // W szerokim obok listy jest formularz z pomarańczowym „Zapisz”, więc „Nowa” jest szara.
  ui.button(ctx.topActions, { label: 'Nowa', iconName: 'plus', variant: isWide ? 'secondary' : 'primary', onClick: () => ctx.navigate('routines', { jobId: 'new' }) });

  const groups = groupRoutines(jobs, recentRes.ok ? recentRes.data : []);
  const isSelected = ({ job }) => String(job.id) === String(selectedId);
  const rows = (parent, items, opts) => {
    const list = ui.card(parent, 'puls-list');
    for (const item of items) renderRoutineRow(list, ctx, item, { ...opts, isSelected: isSelected(item) });
  };
  const labeled = (label, items) => {
    if (!items.length) return;
    const box = root.createDiv({ cls: 'puls-group' });
    box.createDiv({ cls: 'puls-group-label', text: label });
    rows(box, items);
  };
  if (groups.needs.length) {
    const n = groups.needs.length;
    const box = root.createDiv({ cls: 'puls-group' });
    box.createDiv({ cls: 'puls-h1', text: `${n} ${plural(n, 'rutyna czeka', 'rutyny czekają', 'rutyn czeka')} na Ciebie` });
    rows(box, groups.needs, { needsYou: true });
  }
  labeled('Pracuje', groups.running);
  labeled('Aktywne', groups.active);
  if (!groups.off.length) return;
  // Wyłączone są zwinięte, chyba że nie ma nic innego albo właśnie jedna z nich jest otwarta.
  const isForced = groups.off.length === jobs.length || groups.off.some(isSelected);
  const isOpen = isForced || Boolean(ctx.state.offOpen);
  const box = root.createDiv({ cls: 'puls-group' });
  ui.foldRow(box, { label: 'Wyłączone', count: groups.off.length, isOpen, onClick: () => { ctx.state.offOpen = !isOpen; ctx.rerender(); } });
  if (isOpen) rows(box, groups.off);
}

function renderRoutineRow(list, ctx, { job, run }, { isSelected, needsYou = false }) {
  const row = list.createDiv({ cls: `puls-item is-routine${job.enabled ? '' : ' is-disabled'}${isSelected ? ' is-selected' : ''}` });
  ui.activate(row, () => ctx.navigate('routines', { jobId: job.id }));
  ui.tile(row, lookFor(job));
  const isRunning = Boolean(run && run.status === 'running');
  const text = row.createDiv({ cls: 'puls-item-text' });
  text.createDiv({ cls: 'puls-item-name', text: job.name });
  const l2 = text.createDiv({ cls: 'puls-item-result' });
  if (run) {
    const { tone } = describeStatus(run.status);
    ui.runIcon(l2, run.status, 14);
    l2.createSpan({ cls: `is-${isRunning ? 'running' : tone}`, text: needsYou && !isRunning ? decisionTitle(run) : runTitle(run) });
  } else {
    l2.createSpan({ text: 'Jeszcze nie działała' });
  }
  renderNext(row, job, run);

  ui.toggle(row, {
    on: Boolean(job.enabled),
    label: job.enabled ? 'Wyłącz rutynę' : 'Włącz rutynę',
    onChange: async () => {
      const res = await ctx.api.toggleJob(job.id);
      if (!res.ok) new Notice(`Nie przełączyłem rutyny: ${res.message}`);
      ctx.rerender();
    },
  });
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
  const listeners = [];
  let saveBar = null;
  const refresh = () => {
    const out = formToPayload(form, { onSignal: ctx.state.tab === 'signal' });
    if (saveBar) saveBar.toggleClass('is-hidden', !isDirty(ctx, form));
    const errors = out.ok ? {} : out.errors;
    for (const [name, body] of Object.entries(slots)) {
      const isVisible = ctx.state.submitted || ctx.state.touched.has(name);
      ui.setFieldError(body, isVisible ? errors[name] : null);
    }
    for (const btn of gated) btn.toggleClass('is-dimmed', !out.ok);
    for (const fn of listeners) fn();
    return out;
  };
  return {
    slot: (name, body) => { slots[name] = body; },
    gate: (btn) => { gated.push(btn); },
    onRefresh: (fn) => { listeners.push(fn); },
    saveBar: (el) => { saveBar = el; },
    blur: (name) => () => { ctx.state.touched.add(name); refresh(); },
    refresh,
  };
}

function renderDetailHead(root, ctx, { form, job, isNew, isWide, validation }) {
  if (isNew && isWide) return;
  const head = root.createDiv({ cls: 'puls-bar puls-sub-bar' });
  if (!isWide) ui.backButton(head, 'Rutyny', () => { ctx.state.form = null; ctx.navigate('routines'); });
  head.createDiv({ cls: 'puls-spacer' });
  if (isNew) return;
  ui.toggle(head, { on: form.enabled, label: 'Aktywna', onChange: (v) => { form.enabled = v; ctx.rerender(); } });
  validation.gate(ui.button(head, {
    label: 'Test', iconName: 'play',
    onClick: async () => {
      const res = await ctx.api.triggerJob(job.id);
      const started = isDirty(ctx, form)
        ? 'Test ruszył na zapisanej wersji. Twoje zmiany nie są jeszcze zapisane.'
        : 'Test ruszył. Wynik zobaczysz w przebiegach poniżej.';
      new Notice(res.ok ? started : `Nie uruchomiłem testu: ${res.message}`);
      ctx.rerender();
    },
  }));
  ui.button(head, { iconName: 'more', title: 'Więcej', variant: 'quiet', onClick: (evt) => {
    const menu = new Menu();
    menu.addItem((item) => item.setTitle('Usuń rutynę').setIcon('trash').setWarning(true).onClick(() => confirmDelete(ctx, job)));
    const at = evt.currentTarget.getBoundingClientRect();
    menu.showAtPosition({ x: at.left, y: at.bottom + 4 }, evt.currentTarget.ownerDocument);
  } });
}

// Pasek na dole ekranu. W istniejącej rutynie pojawia się dopiero po zmianie.
function renderSaveBar(root, ctx, { form, job, isNew, validation }) {
  const bar = root.createDiv({ cls: 'puls-save-bar' });
  bar.createDiv({ cls: 'puls-muted puls-grow', text: isNew ? 'Nowa rutyna' : 'Niezapisane zmiany' });
  if (!isNew) validation.saveBar(bar);
  validation.gate(ui.button(bar, {
    label: 'Zapisz', variant: 'primary',
    onClick: async () => {
      ctx.state.submitted = true;
      const out = validation.refresh();
      if (!out.ok) {
        // Błąd w zwiniętych ustawieniach byłby niewidoczny, a „Zapisz” wyglądałby na zepsute.
        if (MORE_FIELDS.some((name) => out.errors[name]) && !ctx.state.moreOpen) { ctx.state.moreOpen = true; ctx.rerender(); }
        return;
      }
      const res = isNew ? await ctx.api.createJob(out.payload) : await ctx.api.updateJob(job.id, out.payload);
      if (!res.ok) { new Notice(`Nie zapisałem: ${res.message}`); return; }
      if (ctx.state.tab === 'signal' && !res.data.webhook_token) await ctx.api.createWebhook(res.data.id);
      resetForm(ctx);
      new Notice('Zapisano.');
      ctx.navigate('routines', { jobId: res.data.id });
    },
  }));
}

function resetForm(ctx) {
  ctx.state.pop = null;
  ctx.state.form = null;
  ctx.state.touched = new Set();
  ctx.state.submitted = false;
  ctx.state.customCron = false;
  ctx.state.moreOpen = false;
}

// Termin z Pulsa dotyczy zapisanej wersji, więc znika, gdy formularz mówi już co innego.
function nextText(job) {
  if (!job.enabled) return 'Wyłączona';
  if (job.next_run) return `Następny przebieg ${formatShortDate(job.next_run)}`;
  return job.webhook_token ? 'Rusza na sygnał' : 'Uruchamiana ręcznie';
}

// Tytuł z kafelkiem; nazwę zmienia się wprost w nim. Klik w kafelek otwiera wybór ikony
// i koloru, o ile Puls umie je zapisać; bez tego kafelek jest tylko obrazkiem.
function renderTitle(root, ctx, { form, job, isNew, validation }) {
  const head = root.createDiv({ cls: 'puls-title' });
  const asJob = { name: form.name, skill_name: form.skill, command: form.command, job_type: form.type, look: form.look };
  const look = lookFor(asJob);
  if (ctx.has('jobs.look')) {
    const btn = head.createEl('button', { cls: 'puls-title-tile', attr: { 'aria-label': 'Zmień ikonę i kolor' } });
    ui.tile(btn, look, 'l');
    ui.popTrigger(btn, ctx, 'look');
  } else {
    ui.tile(head, look, 'l');
  }
  const text = head.createDiv({ cls: 'puls-item-text' });
  const name = ui.field(text, {});
  ui.titleInput(name, ctx, { value: form.name, placeholder: 'Nazwa rutyny', onInput: (v) => { form.name = v; validation.refresh(); }, onBlur: validation.blur('name') });
  validation.slot('name', name);
  if (!isNew) {
    const next = text.createDiv({ cls: 'puls-muted', text: nextText(job) });
    validation.onRefresh(() => next.toggleClass('is-hidden', job.enabled !== form.enabled || (buildCron(form.schedule) || '') !== (job.cron_expr || '')));
  }
  if (ctx.state.pop !== 'look') return;

  const pop = ui.popover(head, ctx, { cls: 'is-look' });
  const pick = (next) => { form.look = formatLook({ ...look, ...next }); ctx.rerender(); };
  const colors = pop.createDiv({ cls: 'puls-look-colors' });
  for (const color of COLORS) {
    const dot = colors.createEl('button', { cls: `puls-look-color is-${color}`, attr: { 'aria-label': COLOR_LABEL[color], 'aria-pressed': String(color === look.color) } });
    dot.addEventListener('click', () => pick({ color }));
  }
  const icons = pop.createDiv({ cls: 'puls-look-icons' });
  for (const kind of KINDS) {
    const isActive = kind.icon === look.icon;
    const btn = icons.createEl('button', { cls: `puls-look-icon${isActive ? ` is-${look.color}` : ''}`, attr: { 'aria-label': kind.label, 'aria-pressed': String(isActive) } });
    ui.icon(btn, `look-${kind.icon}`, 20);
    btn.addEventListener('click', () => pick({ icon: kind.icon }));
  }
  if (form.look) ui.button(pop, { label: 'Dobierz automatycznie', variant: 'quiet', onClick: () => { form.look = ''; ctx.rerender(); } });
}

function renderWhat(root, form, validation) {
  const isScript = form.type === 'script';
  const [label, name] = isScript ? ['Komenda', 'command'] : ['Instrukcja', 'instructions'];
  const body = ui.field(root, {
    label, cls: 'is-section',
    hint: isScript ? 'Skrypt działa bez Claude, więc nie zużywa tokenów.' : '',
  });
  const onInput = (v) => { form[name] = v; validation.refresh(); };
  if (isScript) ui.textInput(body, { value: form.command, mono: true, placeholder: 'scripts/backup-vault.mjs', onInput, onBlur: validation.blur(name) });
  else ui.textArea(body, { value: form.instructions, rows: 4, placeholder: 'Napisz, co ma zrobić i jak ma wyglądać wynik.', onInput, onBlur: validation.blur(name) });
  validation.slot(name, body);
}

function skillOptions(form, skillsRes) {
  const skills = skillsRes.ok ? skillsRes.data : [];
  const options = [{ value: '', label: 'Brak, tylko instrukcja' }, ...skills.map((s) => ({ value: s.dir_name, label: `/${s.dir_name}` }))];
  if (form.skill && !skills.some((s) => s.dir_name === form.skill)) options.push({ value: form.skill, label: `/${form.skill} (nie znaleziono)` });
  return options;
}

// Pola pod „Więcej ustawień”, które walidacja może odrzucić.
const MORE_FIELDS = ['allowedTools', 'checkScript'];

// Ustawienia rutyny jako wiersze etykieta–wartość: skill i model od razu, rzadsze pod
// „Więcej ustawień”. Wiersz pokazujemy tylko, gdy ta instancja Pulsa zna pole.
function renderOptions(root, ctx, { form, skillsRes, isNew, validation }) {
  const card = ui.card(root, 'puls-rows');
  const isScript = form.type === 'script';
  const isSignal = ctx.state.tab === 'signal';
  const change = (key, map = (v) => v) => (v) => { form[key] = map(v); ctx.rerender(); };
  const pickRow = (row, { options, value, onChange, mono }) => ui.select(ui.row(card, row), { options, value, mono, cls: 'is-inline', ariaLabel: row.label, onChange });
  const inputRow = (key, row, { placeholder, mono = true }) => {
    const body = ui.row(card, row);
    const el = ui.textInput(body, { value: form[key], mono, placeholder, onInput: (v) => { form[key] = v; validation.refresh(); }, onBlur: validation.blur(key) });
    el.setAttr('aria-label', row.label);
    validation.slot(key, body);
  };

  const typeRow = () => pickRow({ label: 'Co uruchomić' }, { options: [{ value: 'claude', label: 'Claude' }, { value: 'script', label: 'Skrypt' }], value: form.type, onChange: change('type') });
  const toolsRow = () => {
    if (isScript || !ctx.has('jobs.allowed-tools')) return;
    const isLimited = typeof form.allowedTools === 'string';
    const note = isSignal ? 'Treść sygnału przysyła ktoś z zewnątrz, więc daj rutynie tylko to, czego potrzebuje.' : '';
    pickRow({ label: 'Dozwolone narzędzia', note }, { options: [{ value: 'all', label: 'Wszystkie' }, { value: 'some', label: 'Tylko wybrane' }], value: isLimited ? 'some' : 'all', onChange: change('allowedTools', (v) => (v === 'some' ? form.allowedTools || '' : null)) });
    if (isLimited) inputRow('allowedTools', { label: 'Lista narzędzi', hint: 'Rutyna nie użyje niczego spoza listy. Po zmianie uruchom test.' }, { placeholder: 'Read, Edit, Bash(git *)' });
  };

  // W nowej rutynie i w skrypcie to pierwszy wybór, a nie rzadkie ustawienie.
  const isTypeFirst = isNew || isScript;
  if (isTypeFirst) typeRow();
  if (!isScript) {
    pickRow({ label: 'Skill' }, { options: skillOptions(form, skillsRes), value: form.skill, mono: Boolean(form.skill), onChange: change('skill') });
    if (ctx.has('jobs.model')) pickRow({ label: 'Model' }, { options: modelOptions(form.model), value: form.model || '', onChange: change('model') });
  }
  // Przy sygnale ostrzeżenie o treści z zewnątrz ma być widoczne bez rozwijania.
  if (isSignal) toolsRow();

  const isOpen = Boolean(ctx.state.moreOpen);
  ui.foldRow(card, { label: 'Więcej ustawień', isOpen, onClick: () => { ctx.state.moreOpen = !isOpen; ctx.rerender(); } });
  if (!isOpen) return;
  if (!isTypeFirst) typeRow();
  if (!isSignal) toolsRow();
  if (!isScript && ctx.has('jobs.limit-policy')) {
    pickRow({ label: 'Po osiągnięciu limitu', hint: 'Co zrobić, gdy konto Claude wyczerpie limit.' }, { options: [{ value: 'wait', label: 'Zaczekaj i wznów' }, { value: 'skip', label: 'Pomiń' }], value: form.limitPolicy || 'wait', onChange: change('limitPolicy') });
  }
  if (ctx.has('jobs.notify-mode')) renderNotify(card, ctx, form, pickRow);
  if (isSignal) return;
  const current = form.runOnWake === null || form.runOnWake === undefined ? defaultRunOnWake(buildCron(form.schedule) || '') : form.runOnWake;
  pickRow({ label: 'Gdy komputer był wyłączony', hint: 'Dotyczy wyłączenia. Po uśpieniu zaległy przebieg rusza zawsze.' }, { options: [{ value: 'run', label: 'Uruchom po starcie' }, { value: 'skip', label: 'Pomiń' }], value: current ? 'run' : 'skip', onChange: change('runOnWake', (v) => v === 'run') });
  // Skrypt sprawdzający (#16): odpalany przed przebiegiem z harmonogramu. Ostatnia linia
  // {"wakeAgent": false} = cichy wpis bez modelu, czyli rutyna „nic nowego” nie zużywa limitu.
  if (!isScript && ctx.has('jobs.check-script')) inputRow('checkScript', { label: 'Skrypt sprawdzający', hint: 'Rusza przed zaplanowanym przebiegiem. Gdy wypisze na końcu {"wakeAgent": false}, Claude nie startuje.' }, { placeholder: 'Brak' });
}

// Powiadomienia (krok 5): kiedy pisać i którym kanałem. Adresy kanałów są w Ustawieniach.
function renderNotify(card, ctx, form, pickRow) {
  const mode = form.notifyMode || defaultNotifyMode(form.type);
  pickRow({ label: 'Powiadomienia', hint: 'Adresy Discorda i Telegrama ustawiasz w Ustawieniach.' }, {
    options: [{ value: 'always', label: 'Zawsze' }, { value: 'failure', label: 'Tylko o porażce' }, { value: 'never', label: 'Nigdy' }],
    value: mode, onChange: (v) => { form.notifyMode = v; ctx.rerender(); },
  });
  if (mode === 'never') return;
  const channels = ui.row(card, { label: 'Kanały' }).createDiv({ cls: 'puls-chips' });
  for (const [key, label] of [['discord', 'Discord'], ['telegram', 'Telegram']]) {
    ui.chip(channels, { label, active: form[key], onClick: () => { form[key] = !form[key]; ctx.rerender(); } });
  }
}

function confirmDelete(ctx, job) {
  new ConfirmModal(ctx.app, {
    title: `Usunąć „${job.name}”?`,
    body: 'Rutyna i jej historia przebiegów znikną. Tego nie da się cofnąć.',
    confirm: 'Usuń',
    onConfirm: async () => {
      const res = await ctx.api.deleteJob(job.id);
      if (!res.ok) { new Notice(`Nie usunąłem: ${res.message}`); return; }
      resetForm(ctx);
      ctx.navigate('routines');
    },
  }).open();
}

async function loadJob(root, ctx, jobId) {
  const res = await ctx.api.job(jobId);
  if (res.ok) return res.data;
  root.createDiv({ cls: 'puls-muted', text: res.kind === 'not_found' ? 'Tej rutyny już nie ma.' : `Nie pobrałem rutyny: ${res.message}` });
  ui.backButton(root, 'Rutyny', () => ctx.navigate('routines'));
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
    ctx.api.skills(), ctx.api.env(), isNew ? null : ctx.api.runs({ jobId: job.id, limit: 3 }),
  ]);
  if (!ctx.isCurrent()) return;
  const validation = createValidation(ctx, form);

  renderDetailHead(root, ctx, { form, job, isNew, isWide, validation });
  renderTitle(root, ctx, { form, job, isNew, validation });
  renderWhen(root, ctx, { form, job, validation, env: envRes.ok ? envRes.data : {} });
  renderWhat(root, form, validation);
  renderOptions(root, ctx, { form, skillsRes, isNew, validation });
  if (!isNew) renderRecentRuns(root, ctx, job, runsRes);
  renderSaveBar(root, ctx, { form, job, isNew, validation });
  validation.refresh();
}

function renderWhen(root, ctx, { form, job, validation, env }) {
  const box = ui.card(root, 'puls-when');
  const head = box.createDiv({ cls: 'puls-bar' });
  head.createDiv({ cls: 'puls-h3 puls-grow', text: 'Kiedy' });
  ui.segmented(head, {
    options: [{ value: 'schedule', label: 'Harmonogram', iconName: 'clock' }, { value: 'signal', label: 'Na sygnał', iconName: 'webhook' }],
    value: ctx.state.tab,
    onChange: (v) => { ctx.state.tab = v; ctx.state.pop = null; ctx.rerender(); },
  });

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
    row.createDiv({ cls: 'puls-input is-mono puls-readonly puls-grow', text: `${base.replace(/\/$/, '')}/webhook/••••••${job.webhook_token.slice(-4)}` });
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

  const onEdit = validation.refresh;
  renderSentence(box, ctx, form, { onEdit, onBlur: validation.blur('schedule') });
  const isCustom = form.schedule.kind === 'custom';
  const body = ui.field(box, { cls: isCustom ? '' : 'is-bare', hint: isCustom ? 'Pięć pól: minuta, godzina, dzień miesiąca, miesiąc, dzień tygodnia.' : '' });
  if (isCustom) {
    ui.textInput(body, {
      value: form.schedule.cron || '', mono: true, placeholder: '30 8 * * 1-5',
      onInput: (v) => { form.schedule = { kind: 'custom', cron: v }; onEdit(); },
      onBlur: validation.blur('schedule'),
    }).setAttr('aria-label', 'Zapis cron');
  }
  validation.slot('schedule', body);
}

// Harmonogram jako zdanie z klikalnymi słowami (M3): „Co tydzień w pon, śr, pt o 8:30”.
// onEdit: zmiana wpisywana z klawiatury. Nie przerysowuje ekranu, bo klik w „Zapisz” prosto
// z pola trafiałby w przycisk podmieniony między wciśnięciem a puszczeniem myszy.
function renderSentence(box, ctx, form, { onEdit, onBlur }) {
  const spec = form.schedule;
  const set = (next) => { form.schedule = next; ctx.rerender(); };
  const line = box.createDiv({ cls: 'puls-sentence' });
  const word = (text, name) => ui.popTrigger(line.createEl('button', { cls: 'puls-word', text }), ctx, name);
  const join = (text) => line.createSpan({ cls: 'puls-sentence-join', text });
  const input = (value, label, onChange) => {
    const el = line.createEl('input', { cls: 'puls-word is-input', attr: { type: 'text', inputmode: 'numeric', 'aria-label': label } });
    el.value = value;
    el.addEventListener('input', () => { form.schedule = onChange(el.value.trim()); onEdit(); });
    el.addEventListener('blur', onBlur);
  };

  word(frequencyLabel(spec), 'freq');
  if (spec.kind === 'weekly') {
    join('w');
    word(WEEK_ORDER.filter((d) => spec.days.includes(d)).map((d) => DAY_SHORT[d].toLowerCase()).join(', '), 'days');
  }
  if (['daily', 'weekdays', 'weekly'].includes(spec.kind)) {
    join('o');
    input(spec.time, 'Godzina', (time) => ({ ...form.schedule, time }));
  }
  if (spec.kind === 'interval') {
    // Lista dzielników 60 zamiast wpisywania liczby (makieta 11c/11e).
    join('co');
    ui.select(line, { options: INTERVAL_MINUTES.map((n) => ({ value: String(n), label: `${n} min` })), value: String(spec.minutes), cls: 'is-word', ariaLabel: 'Co ile minut', onChange: (v) => set({ kind: 'interval', minutes: Number(v) }) });
  }
  if (spec.kind === 'hourly') {
    join('w minucie');
    input(String(spec.minute ?? ''), 'Minuta', (minute) => ({ kind: 'hourly', minute: /^\d+$/.test(minute) ? Number(minute) : null }));
  }

  if (ctx.state.pop === 'freq') {
    const pop = ui.popover(line, ctx, { cls: 'is-menu' });
    for (const kind of FREQUENCIES) {
      const isActive = kind === spec.kind;
      const item = pop.createEl('button', { cls: 'puls-menu-item', attr: { 'aria-pressed': String(isActive) } });
      item.createSpan({ cls: 'puls-grow', text: frequencyLabel({ kind }) });
      if (isActive) ui.icon(item, 'tick', 16);
      item.addEventListener('click', () => { ctx.state.pop = null; set(withFrequency(form.schedule, kind)); });
    }
  }
  if (ctx.state.pop === 'days' && spec.kind === 'weekly') {
    const pop = ui.popover(line, ctx, { cls: 'is-days' });
    for (const d of WEEK_ORDER) {
      const on = spec.days.includes(d);
      const btn = pop.createEl('button', { cls: 'puls-day-dot', text: DAY_SHORT[d].toLowerCase(), attr: { 'aria-pressed': String(on) } });
      btn.addEventListener('click', () => {
        const days = on ? spec.days.filter((x) => x !== d) : [...spec.days, d];
        // Ostatniego dnia nie da się odznaczyć: „co tydzień w nic” nie znaczy nic.
        if (days.length) set({ ...form.schedule, days });
      });
    }
  }
}

function renderRecentRuns(root, ctx, job, res) {
  const head = root.createDiv({ cls: 'puls-bar' });
  head.createDiv({ cls: 'puls-h3', text: 'Ostatnie przebiegi' });
  head.createDiv({ cls: 'puls-spacer' });
  ui.button(head, { label: 'Wszystkie', iconName: 'arrowRight', variant: 'quiet', onClick: () => ctx.navigate('history', { jobId: job.id }) }).addClass('is-icon-last');

  const runs = res.ok ? res.data : [];
  if (!runs.length) {
    root.createDiv({ cls: 'puls-muted', text: res.ok ? 'Ta rutyna jeszcze nie działała. Sprawdź ją przyciskiem „Test”.' : `Nie pobrałem przebiegów: ${res.message}` });
    return;
  }
  const list = ui.card(root, 'puls-list');
  for (const run of runs) {
    const row = list.createDiv({ cls: 'puls-item is-run', attr: { role: 'button' } });
    ui.activate(row, () => ctx.navigate('history', { jobId: job.id, runId: run.id }));
    if (hasStatusIcon(run)) ui.runIcon(row, run.status);
    const { tone } = describeStatus(run.status);
    row.createDiv({ cls: `puls-item-title puls-grow is-${run.status === 'quiet' ? 'quiet' : tone}`, text: run.status === 'success' && !run.result_note ? TRIGGER_LABEL[run.trigger_type] || 'Przebieg' : runTitle(run) });
    if (run.status === 'running') ui.timer(row, run.started_at);
    else row.createDiv({ cls: 'puls-item-when', text: formatShortDate(run.started_at || run.queued_at) });
  }
}

async function renderRoutines(root, ctx) {
  const jobId = ctx.params && ctx.params.jobId;
  if (ctx.layout === 'wide') {
    // Szeroki (≥ 900 px, Figma S1): lista i szczegóły obok siebie. Każdy panel jest
    // osobnym kontenerem, więc szczegóły (~480 px) same biorą zasady kompaktowe.
    const split = root.createDiv({ cls: 'puls-split' });
    const left = split.createDiv({ cls: 'puls-pane' });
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
  if (jobId) {
    ctx.asSubscreen();
    pane.addClass('is-sub');
    return renderDetail(pane, ctx, jobId);
  }
  resetForm(ctx);
  return renderList(pane, ctx);
}

module.exports = { renderRoutines };
