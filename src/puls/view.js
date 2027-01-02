'use strict';

// Karta Pulsa w Obsidianie: pasek ikon z podpisami i licznikami, nagłówek z przełącznikiem
// serwera i główną akcją ekranu, treść ekranu. Makiety: Figma, strona „v4 × ux-playbook”.

const { Component, ItemView, Menu, Modal, Setting } = require('obsidian');
const ui = require('./ui');
const { checkServer } = require('./connection');
const { POLL_ACTIVE_MS, statusSignature, shouldPoll } = require('./live');
const { createResponseCache } = require('./cached-client');
const { swapBody, isEditing } = require('./swap');
const { addServer, removeServer, LOCAL_ID } = require('./servers');
const { createPulsApi } = require('./api');
const { layoutFor } = require('./layout');
const { DECIDE_RUNS, groupRoutines } = require('./decide');
const { plural } = require('./calendar');
const { renderRoutines } = require('./screens/routines');
const { renderSchedule } = require('./screens/schedule');
const { renderUsage } = require('./screens/usage');
const { renderHistory } = require('./screens/history');
const { renderInbox } = require('./screens/inbox');
const { readInbox, isInboxPath, inboxSignature } = require('./inbox-source');
const { openCount, markSeen } = require('./inbox-note');
const { ACTION_TIMEOUT_MS, hostFromState } = require('./inbox-host');
const { renderSettings } = require('./screens/settings');

const VIEW_TYPE = 'puls-view';
// Poniżej tego czasu wskaźnik ładowania tylko by mrugnął.
const LOADING_DELAY_MS = 200;
// Synchronizacja zapisuje notatkę w kawałkach; czytamy ją, gdy zapis ucichnie.
const INBOX_DELAY_MS = 300;

const SCREENS = [
  { id: 'routines', label: 'Rutyny', icon: 'routines', render: renderRoutines },
  { id: 'schedule', label: 'Kalendarz', icon: 'schedule', render: renderSchedule },
  { id: 'usage', label: 'Użycie', icon: 'usage', render: renderUsage },
  { id: 'history', label: 'Historia', icon: 'history', render: renderHistory },
  // Skrzynka czyta notatkę z vaulta, więc działa też bez Pulsa; ikona tylko, gdy notatka jest.
  { id: 'inbox', label: 'Skrzynka', icon: 'inbox', render: renderInbox, isLocal: true },
  { id: 'settings', label: 'Ustawienia', icon: 'settings', render: renderSettings },
];

const PHASE_LABEL = {
  checking: 'Łączę się…',
  online: 'Działa',
  offline: 'Brak połączenia',
  forbidden: 'Odmowa dostępu',
  error: 'Błąd Pulsa',
};

class AddServerModal extends Modal {
  constructor(app, onSubmit) {
    super(app);
    this.onSubmit = onSubmit;
    this.values = { name: 'Serwer', url: '', token: '' };
  }

  onOpen() {
    const { contentEl } = this;
    this.modalEl.addClass('puls-scope');
    contentEl.addClass('puls-ui');
    contentEl.createEl('h3', { text: 'Dodaj serwer Pulsa' });
    new Setting(contentEl).setName('Nazwa').addText((t) => t.setValue(this.values.name).onChange((v) => { this.values.name = v; }));
    new Setting(contentEl).setName('Adres').setDesc('Adres Tailscale serwera z portem, np. http://100.64.0.5:7777')
      .addText((t) => t.setPlaceholder('http://100.64.0.5:7777').onChange((v) => { this.values.url = v; }));
    new Setting(contentEl).setName('Token API').setDesc('Zostaw puste, jeśli serwer go nie wymaga.')
      .addText((t) => { t.inputEl.type = 'password'; t.onChange((v) => { this.values.token = v; }); });
    const error = contentEl.createDiv({ cls: 'puls-form-error' });
    new Setting(contentEl).addButton((b) => b.setButtonText('Dodaj').setCta().onClick(() => {
      const message = this.onSubmit(this.values);
      if (message) error.setText(message);
      else this.close();
    }));
  }

  onClose() {
    this.contentEl.empty();
  }
}

class PulsView extends ItemView {
  constructor(leaf, puls) {
    super(leaf);
    this.puls = puls;
    this.screen = 'routines';
    this.params = {};
    // Stan ekranów (filtr, formularz w edycji) przeżywa przerysowania i zmianę ekranu.
    this.screenState = {};
    this.state = { phase: 'checking' };
    this.layout = 'normal';
    this.checking = null;
    this.renderSeq = 0;
    this.responses = createResponseCache(Date.now, {
      // W trakcie pisania nie przerysowujemy — świeże dane są już w pamięci na następny raz.
      onFresh: () => { if (this.bodyEl && !isEditing(this.bodyEl)) this.render(); },
    });
    this.signature = null;
    this.lastCheckAt = 0;
    this.inbox = null;
    this.inboxSeq = 0;
    this.localState = null;
    this.bodyOwner = null;
    this.needsCount = 0;
  }

  getViewType() { return VIEW_TYPE; }
  getDisplayText() { return 'Puls'; }
  getIcon() { return 'puls-pulse'; }

  async onOpen() {
    const host = this.containerEl.children[1];
    host.empty();
    host.addClass('puls-host', 'puls-scope');
    this.root = host.createDiv({ cls: 'puls-view puls-ui' });
    this.layout = layoutFor(host.clientWidth);
    // Kompakt ↔ zwykły załatwia CSS; przerysowanie tylko przy przejściu przez próg
    // szerokiego, bo wtedy zmienia się struktura (dwie kolumny).
    const observer = new ResizeObserver(() => {
      // Schowana karta ma szerokość 0 — to nie zmiana układu. Po pokazaniu od razu świeży stan.
      if (!host.clientWidth) return;
      if (!this.lastCheckAt || shouldPoll({ status: this.state.status, sinceLastMs: Date.now() - this.lastCheckAt, isVisible: true })) this.refresh();
      const next = layoutFor(host.clientWidth);
      if ((next === 'wide') !== (this.layout === 'wide')) {
        this.layout = next;
        this.render();
      } else {
        this.layout = next;
      }
    });
    observer.observe(host);
    this.register(() => observer.disconnect());
    this.render();
    this.watchInbox();
    this.registerInterval(window.setInterval(() => {
      const isVisible = host.clientWidth > 0 && !host.ownerDocument.hidden;
      if (shouldPoll({ status: this.state.status, sinceLastMs: Date.now() - this.lastCheckAt, isVisible })) this.refresh();
    }, POLL_ACTIVE_MS));
    this.registerInterval(window.setInterval(() => ui.tickTimers(this.root), 1000));
    await this.refresh();
  }

  watchInbox() {
    const { vault, workspace } = this.app;
    let timer = null;
    const changed = (file, oldPath) => {
      if (!isInboxPath(file.path) && !(oldPath && isInboxPath(oldPath))) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => this.loadInbox(), INBOX_DELAY_MS);
    };
    this.register(() => window.clearTimeout(timer));
    // Przed gotowym układem vault zgłasza `create` dla każdego pliku.
    workspace.onLayoutReady(() => {
      for (const name of ['modify', 'create', 'delete', 'rename']) this.registerEvent(vault.on(name, changed));
      this.loadInbox();
    });
  }

  async loadInbox() {
    const seq = ++this.inboxSeq;
    let inbox;
    try {
      inbox = await readInbox(this.app.vault, this.inbox);
    } catch (err) {
      // Plik zniknął między listą a odczytem: zdarzenie `delete` uruchomi odczyt jeszcze raz.
      console.error('[puls] skrzynka', err);
      return;
    }
    if (seq !== this.inboxSeq) return;
    // Synchronizacja co minutę odświeża w notatce same „czeka 5 min”. Bez zmiany w sprawach
    // nie przerysowujemy, żeby nie przeszkadzać w pisaniu odpowiedzi.
    const isSame = inboxSignature(inbox) === inboxSignature(this.inbox);
    this.inbox = inbox;
    if (isSame) return;
    if (this.screen !== 'inbox') {
      this.renderChrome(this.activeServer());
      return;
    }
    if (!inbox) this.screen = 'routines';
    this.render();
  }

  activeServer() {
    const servers = this.puls.servers();
    return servers.find((s) => s.id === this.puls.settings().active) || servers[0];
  }

  // Skrzynka jest na tym komputerze, więc akcje idą zawsze do lokalnego Pulsa, także gdy
  // karta pokazuje inny serwer.
  localServer() {
    return this.puls.servers().find((s) => s.id === LOCAL_ID);
  }

  inboxHost() {
    return hostFromState(this.activeServer().id === LOCAL_ID ? this.state : this.localState);
  }

  async checkInboxHost() {
    if (this.screen !== 'inbox' || this.activeServer().id === LOCAL_ID) return;
    const server = this.localServer();
    const before = JSON.stringify(this.inboxHost());
    this.localState = await checkServer({ server, client: this.puls.clientFor(server), capabilityCache: this.puls.capabilities });
    if (this.screen === 'inbox' && JSON.stringify(this.inboxHost()) !== before && !isEditing(this.bodyEl)) this.render();
  }

  async refresh() {
    this.checkInboxHost();
    // Jedno sprawdzenie naraz: wolny serwer nie może nawarstwić zapytań z interwału.
    if (this.checking) return this.checking;
    this.lastCheckAt = Date.now();
    const server = this.activeServer();
    this.checking = checkServer({ server, client: this.puls.clientFor(server), capabilityCache: this.puls.capabilities })
      .then((state) => {
        // Odpowiedź dla serwera, z którego użytkownik zdążył się przełączyć, odrzucamy.
        if (state.serverId !== this.activeServer().id) return;
        const changed = state.phase !== this.state.phase;
        this.state = state;
        const signature = statusSignature(state.status);
        if (changed) {
          this.signature = signature;
          this.responses.clear();
          this.render();
          this.loadNeedsCount();
          return;
        }
        this.renderStatus();
        // Przebieg ruszył albo się skończył → świeże dane na ekranie. W trakcie pisania
        // czekamy: odcisk zostaje stary, więc odświeży następne sprawdzenie.
        if (signature === this.signature || isEditing(this.bodyEl)) return;
        this.signature = signature;
        this.responses.clear();
        this.render();
        this.loadNeedsCount();
      })
      .finally(() => { this.checking = null; });
    return this.checking;
  }

  // Licznik na ikonie Rutyn ma być prawdziwy także na innych ekranach, więc nie czeka na
  // wejście w listę. Te same zapytania ma lista, zwykle odpowiada na nie pamięć.
  async loadNeedsCount() {
    const server = this.activeServer();
    if (this.state.phase !== 'online') {
      this.setNeedsCount(0);
      return;
    }
    const api = createPulsApi(this.responses.wrap(this.puls.clientFor(server)));
    const [jobs, recent] = await Promise.all([api.jobs(), api.recentRuns(DECIDE_RUNS)]);
    if (!jobs.ok || !recent.ok || server.id !== this.activeServer().id) return;
    this.setNeedsCount(groupRoutines(jobs.data.filter((j) => !j.routine), recent.data).needs.length);
  }

  setNeedsCount(count) {
    if (count === this.needsCount) return;
    this.needsCount = count;
    if (this.badges) this.renderBadges();
  }

  async switchServer(id) {
    await this.puls.saveSettings({ ...this.puls.settings(), active: id });
    this.state = { phase: 'checking' };
    // Skrzynka nie zależy od serwera, a w jej stanie są niewysłane odpowiedzi.
    this.screenState = { inbox: this.screenState.inbox };
    this.params = {};
    this.signature = null;
    this.responses.clear();
    this.setNeedsCount(0);
    this.render();
    // Trwające sprawdzenie dotyczy poprzedniego serwera — jego wynik i tak odpada.
    this.checking = null;
    await this.refresh();
  }

  navigate(screen, params = {}) {
    this.screen = screen;
    this.params = params;
    this.responses.markStale();
    this.render();
    this.checkInboxHost();
  }

  openServerMenu(evt) {
    const menu = new Menu();
    const active = this.activeServer();
    for (const server of this.puls.servers()) {
      menu.addItem((item) => item
        .setTitle(server.name)
        .setIcon(server.kind === 'local' ? 'monitor' : 'server')
        .setChecked(server.id === active.id)
        .onClick(() => this.switchServer(server.id)));
    }
    menu.addSeparator();
    menu.addItem((item) => item.setTitle('Dodaj serwer…').setIcon('plus').onClick(() => {
      new AddServerModal(this.app, (values) => {
        const result = addServer(this.puls.settings(), values);
        if (!result.ok) return result.error;
        this.puls.saveSettings(result.settings).then(() => this.switchServer(result.server.id));
        return null;
      }).open();
    }));
    if (active.kind === 'remote') {
      menu.addItem((item) => item.setTitle(`Usuń „${active.name}”`).setIcon('trash').onClick(async () => {
        await this.puls.saveSettings(removeServer(this.puls.settings(), active.id));
        await this.switchServer(LOCAL_ID);
      }));
    }
    menu.showAtMouseEvent(evt);
  }

  // Pasek ikon i nagłówek przerysowujemy tylko, gdy zmienił się ekran albo serwer.
  renderChrome(server) {
    const key = JSON.stringify([this.screen, server.id, server.name, Boolean(this.inbox)]);
    this.root.toggleClass('is-wide', this.layout === 'wide');
    if (key === this.chromeKey) {
      this.renderBadges();
      this.renderStatus();
      return;
    }
    this.chromeKey = key;
    // Ikona Skrzynki pojawia się po odczycie notatki; treść ekranu ma to przeżyć.
    const body = this.bodyEl;
    const keepsBody = Boolean(body) && this.bodyScreen === this.screen;
    const actions = this.actionsEl;
    this.root.empty();
    this.renderRail();
    const main = this.root.createDiv({ cls: 'puls-main' });
    this.renderHeader(main);
    if (keepsBody) {
      this.actionsEl.replaceWith(actions);
      this.actionsEl = actions;
      main.appendChild(body);
    } else {
      this.bodyKey = null;
      this.root.removeClass('is-sub');
    }
    this.bodyEl = keepsBody ? body : main.createDiv({ cls: 'puls-body' });
  }

  renderRail() {
    const rail = this.root.createDiv({ cls: 'puls-rail' });
    this.badges = {};
    for (const screen of SCREENS) {
      if (screen.id === 'inbox' && !this.inbox) continue;
      const btn = rail.createEl('button', { cls: 'puls-rail-btn' });
      if (screen.id === this.screen) btn.addClass('is-active');
      ui.icon(btn, screen.icon, 20);
      btn.addEventListener('click', () => this.navigate(screen.id));
      btn.createSpan({ cls: 'puls-rail-label', text: screen.label });
      if (screen.id === 'inbox' || screen.id === 'routines') this.badges[screen.id] = { btn, label: screen.label, el: btn.createSpan({ cls: 'puls-badge' }) };
    }
    this.renderBadges();
  }

  renderBadges() {
    const inbox = openCount(this.inbox);
    const needs = this.needsCount;
    this.renderBadge('routines', needs, plural(needs, 'rutyna czeka', 'rutyny czekają', 'rutyn czeka'));
    this.renderBadge('inbox', inbox, plural(inbox, 'sprawa', 'sprawy', 'spraw'));
  }

  renderBadge(id, count, unit) {
    const badge = this.badges[id];
    if (!badge) return;
    badge.el.setText(count > 99 ? '99+' : String(count));
    badge.el.toggleClass('is-hidden', !count);
    // Bez licznika wystarcza widoczny podpis, a `aria-label` dokładałby dymek Obsidiana.
    if (count) badge.btn.setAttr('aria-label', `${badge.label}, ${count} ${unit}`);
    else badge.btn.removeAttribute('aria-label');
  }

  renderHeader(main) {
    const server = this.activeServer();
    const top = main.createDiv({ cls: 'puls-top' });
    const switcher = top.createEl('button', { cls: 'puls-switcher', attr: { 'aria-label': 'Przełącz serwer' } });
    this.dotEl = switcher.createSpan({ cls: 'puls-dot' });
    switcher.createSpan({ cls: 'puls-switcher-name', text: server.name });
    ui.icon(switcher, 'arrowDown', 14, 'puls-faint');
    switcher.addEventListener('click', (evt) => this.openServerMenu(evt));
    this.statusEl = top.createDiv({ cls: 'puls-conn' });
    top.createDiv({ cls: 'puls-spacer' });
    this.actionsEl = top.createDiv({ cls: 'puls-top-actions' });
    this.renderStatus();
  }

  renderStatus() {
    if (!this.statusEl) return;
    const { phase } = this.state;
    const label = PHASE_LABEL[phase] || phase;
    this.dotEl.className = `puls-dot is-${phase}`;
    this.dotEl.setAttr('aria-label', label);
    // Gdy wszystko działa, kropka wystarcza, a trwające przebiegi widać na liście rutyn.
    this.statusEl.setText(phase !== 'online' ? label : '');
  }

  render() {
    if (!this.root) return;
    const seq = ++this.renderSeq;
    const server = this.activeServer();
    this.renderChrome(server);
    const body = this.root.ownerDocument.createElement('div');
    body.className = 'puls-body';

    const screen = SCREENS.find((s) => s.id === this.screen) || SCREENS[0];
    if (this.state.phase === 'checking' && !screen.isLocal) {
      body.createDiv({ cls: 'puls-muted', text: 'Łączę się z Pulsem…' });
      this.showBody(body, null);
      return;
    }
    if (this.state.phase !== 'online' && !screen.isLocal) {
      this.renderProblem(body, server);
      this.showBody(body, null);
      return;
    }
    const key = JSON.stringify([server.id, screen.id, this.params]);
    const mounted = [];
    const owner = new Component();
    owner.load();
    const actions = this.root.ownerDocument.createElement('div');
    actions.className = 'puls-top-actions';
    const chrome = { actions, isSub: false };
    const ctx = this.screenContext(server, screen, seq, mounted, owner, chrome);
    // Nowy ekran na wolnym łączu: zamiast zamarłej starej treści napis. Ten sam ekran
    // zostaje na widoku, dopóki nie ma nowych danych.
    const loading = window.setTimeout(() => {
      if (seq !== this.renderSeq || key === this.bodyKey) return;
      this.bodyEl.empty();
      this.bodyEl.createDiv({ cls: 'puls-muted puls-pane-placeholder', text: 'Wczytuję…' });
      this.bodyKey = null;
      this.showActions(null);
    }, LOADING_DELAY_MS);
    screen.render(body, ctx).catch((err) => {
      // Ekran zwraca błędy API jako tekst; tu trafia tylko błąd programisty.
      console.error('[puls] ekran', screen.id, err);
      body.createDiv({ cls: 'puls-form-error', text: `Ekran się nie wyświetlił: ${err.message}` });
    }).then(() => {
      window.clearTimeout(loading);
      if (seq !== this.renderSeq) { owner.unload(); return; }
      this.showBody(body, key, owner, chrome);
      for (const fn of mounted) fn();
    });
  }

  // Nagłówek zmienia się razem z treścią: główna akcja ekranu, a na podekranie (szczegóły
  // rutyny, otwarta sprawa) cały znika, bo podekran ma własny pasek z powrotem.
  showActions(chrome) {
    this.root.toggleClass('is-sub', Boolean(chrome && chrome.isSub));
    if (!chrome) { this.actionsEl.empty(); return; }
    this.actionsEl.replaceWith(chrome.actions);
    this.actionsEl = chrome.actions;
  }

  showBody(body, key, owner = null, chrome = null) {
    if (this.bodyOwner) this.bodyOwner.unload();
    this.bodyOwner = owner;
    swapBody(this.bodyEl, body, { keepPosition: key !== null && key === this.bodyKey });
    this.bodyEl = body;
    this.bodyKey = key;
    this.bodyScreen = this.screen;
    this.showActions(chrome);
  }

  async onClose() {
    if (this.bodyOwner) this.bodyOwner.unload();
    this.bodyOwner = null;
  }

  screenContext(server, screen, seq, mounted, owner, chrome) {
    const capabilities = this.state.capabilities;
    if (!this.screenState[screen.id]) this.screenState[screen.id] = {};
    return {
      api: createPulsApi(this.responses.wrap(this.puls.clientFor(server))),
      has: (name) => Boolean(capabilities && capabilities.list.includes(name)),
      state: this.screenState[screen.id],
      params: this.params,
      layout: this.layout,
      // Miejsce w nagłówku na główną akcję ekranu.
      topActions: chrome.actions,
      // Podekran z własnym paskiem „‹ wstecz”: nagłówek karty znika.
      asSubscreen: () => { chrome.isSub = true; },
      app: this.app,
      inbox: this.inbox,
      inboxHost: this.inboxHost(),
      inboxAction: (body) => createPulsApi(this.puls.clientFor(this.localServer(), { timeoutMs: ACTION_TIMEOUT_MS })).inboxAction(body),
      inboxSeen: () => this.puls.settings().inboxSeen || [],
      markInboxSeen: (item) => {
        const settings = this.puls.settings();
        const inboxSeen = markSeen(settings.inboxSeen || [], item, this.inbox ? this.inbox.received : []);
        this.puls.saveSettings({ ...settings, inboxSeen }).catch((err) => console.error('[puls] zapis ustawień', err));
      },
      // Właściciel treści Markdown: znika razem z ekranem.
      markdownOwner: () => owner,
      baseUrl: server.baseUrl,
      serverKind: server.kind,
      status: this.state.status,
      // Ekran rysuje się asynchronicznie; po nowszym renderze stary nie dopisuje treści.
      isCurrent: () => seq === this.renderSeq,
      navigate: (id, params) => this.navigate(id, params),
      rerender: () => this.render(),
      // Fokus i przewijanie działają dopiero na elementach wpiętych w kartę.
      onMounted: (fn) => mounted.push(fn),
    };
  }

  renderProblem(body, server) {
    const box = body.createDiv({ cls: 'puls-empty' });
    const circle = box.createDiv({ cls: 'puls-empty-circle' });
    ui.icon(circle, 'offline', 30);
    const { phase, message } = this.state;
    const title = (text) => box.createDiv({ cls: 'puls-empty-title', text });
    const desc = (text) => box.createDiv({ cls: 'puls-empty-desc', text });
    if (phase === 'offline' && server.testInstance) {
      title('Instancja testowa nie odpowiada');
      desc('Uruchom ją w worktree: scripts/dev/test-instance.sh (port 7787).');
    } else if (phase === 'offline' && server.kind === 'local' && !server.installDir) {
      title('Puls nie jest zainstalowany na tym komputerze');
      desc('Puls odpala Twoje rutyny o wybranej porze, także przy zamkniętym Obsidianie.');
    } else if (phase === 'offline') {
      title(server.kind === 'local' ? 'Puls nie odpowiada na tym komputerze' : `Brak połączenia z „${server.name}”`);
      desc(server.kind === 'local'
        ? 'Autostart powinien go podnieść w ciągu kilku minut. Jeśli to nie pomoże, zainstaluj Pulsa ponownie.'
        : 'Sprawdź, czy Tailscale jest włączony i czy serwer działa.');
    } else if (phase === 'forbidden') {
      title('Puls odmówił dostępu');
      desc('Sprawdź token API w ustawieniach serwera.');
    } else {
      title('Puls odpowiedział błędem');
    }
    if (message) box.createDiv({ cls: 'puls-error-detail', text: message });
    const actions = box.createDiv({ cls: 'puls-actions' });
    ui.button(actions, { label: 'Spróbuj ponownie', onClick: () => this.refresh() });
    if (server.kind === 'local' && !server.testInstance && typeof this.puls.installPuls === 'function') {
      ui.button(actions, {
        label: server.installDir ? 'Zainstaluj ponownie' : 'Zainstaluj Pulsa',
        variant: 'primary',
        onClick: () => this.puls.installPuls(),
      });
    }
  }
}

module.exports = { PulsView, VIEW_TYPE, SCREENS };
