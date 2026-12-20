'use strict';

// Karta Pulsa w Obsidianie: pasek ikon bez podpisów (podpowiedź po najechaniu), nagłówek
// z przełącznikiem serwera i stanem, treść ekranu. Makiety: Figma, strona v3 (680 px) i
// sekcja „Układ kompaktowy 460”.

const { ItemView, Menu, Modal, Setting } = require('obsidian');
const ui = require('./ui');
const { checkServer, POLL_MS } = require('./connection');
const { addServer, removeServer, LOCAL_ID } = require('./servers');
const { createPulsApi } = require('./api');
const { layoutFor } = require('./layout');
const { renderRoutines } = require('./screens/routines');
const { renderSchedule } = require('./screens/schedule');
const { renderUsage } = require('./screens/usage');
const { renderHistory } = require('./screens/history');
const { renderSettings } = require('./screens/settings');

const VIEW_TYPE = 'puls-view';

const SCREENS = [
  { id: 'routines', label: 'Rutyny', icon: 'routines', render: renderRoutines },
  { id: 'schedule', label: 'Harmonogram', icon: 'schedule', render: renderSchedule },
  { id: 'usage', label: 'Użycie', icon: 'usage', render: renderUsage },
  { id: 'history', label: 'Historia', icon: 'history', render: renderHistory },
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
  }

  getViewType() { return VIEW_TYPE; }
  getDisplayText() { return 'Puls'; }
  getIcon() { return 'puls-pulse'; }

  async onOpen() {
    const host = this.containerEl.children[1];
    host.empty();
    host.addClass('puls-host');
    this.root = host.createDiv({ cls: 'puls-view' });
    this.layout = layoutFor(host.clientWidth);
    // Kompakt ↔ zwykły załatwia CSS; przerysowanie tylko przy przejściu przez próg
    // szerokiego, bo wtedy zmienia się struktura (dwie kolumny).
    const observer = new ResizeObserver(() => {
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
    this.registerInterval(window.setInterval(() => this.refresh(), POLL_MS));
    await this.refresh();
  }

  activeServer() {
    const servers = this.puls.servers();
    return servers.find((s) => s.id === this.puls.settings().active) || servers[0];
  }

  async refresh() {
    // Jedno sprawdzenie naraz: wolny serwer nie może nawarstwić zapytań z interwału.
    if (this.checking) return this.checking;
    const server = this.activeServer();
    this.checking = checkServer({ server, client: this.puls.clientFor(server), capabilityCache: this.puls.capabilities })
      .then((state) => {
        // Odpowiedź dla serwera, z którego użytkownik zdążył się przełączyć, odrzucamy.
        if (state.serverId !== this.activeServer().id) return;
        const changed = state.phase !== this.state.phase;
        this.state = state;
        // Sprawdzenie co 10 s nie może przerysować ekranu: zgubiłoby edycję formularza
        // i fokus. Przy tej samej fazie odświeżamy tylko kropkę stanu.
        if (changed) this.render();
        else this.renderStatus();
      })
      .finally(() => { this.checking = null; });
    return this.checking;
  }

  async switchServer(id) {
    await this.puls.saveSettings({ ...this.puls.settings(), active: id });
    this.state = { phase: 'checking' };
    this.screenState = {};
    this.params = {};
    this.render();
    await this.refresh();
  }

  navigate(screen, params = {}) {
    this.screen = screen;
    this.params = params;
    this.render();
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

  renderRail() {
    const rail = this.root.createDiv({ cls: 'puls-rail' });
    for (const screen of SCREENS) {
      const btn = rail.createEl('button', { cls: 'puls-rail-btn', attr: { 'aria-label': screen.label, 'data-tooltip-position': 'right' } });
      if (screen.id === this.screen) btn.addClass('is-active');
      ui.icon(btn, screen.icon, 22);
      btn.addEventListener('click', () => this.navigate(screen.id));
    }
  }

  renderHeader(main) {
    const server = this.activeServer();
    const top = main.createDiv({ cls: 'puls-top' });
    const switcher = top.createEl('button', { cls: 'puls-switcher', attr: { 'aria-label': 'Przełącz serwer' } });
    ui.icon(switcher, server.kind === 'local' ? 'local' : 'server', 16);
    switcher.createSpan({ cls: 'puls-switcher-name', text: server.name });
    ui.icon(switcher, 'arrowDown', 14, 'puls-faint');
    switcher.addEventListener('click', (evt) => this.openServerMenu(evt));
    const screen = SCREENS.find((s) => s.id === this.screen) || SCREENS[0];
    top.createDiv({ cls: 'puls-top-title', text: screen.label });
    top.createDiv({ cls: 'puls-spacer' });
    this.statusEl = top.createDiv({ cls: 'puls-conn' });
    this.renderStatus();
  }

  renderStatus() {
    if (!this.statusEl) return;
    const { phase } = this.state;
    this.statusEl.empty();
    // W kompakcie zostaje sama kropka, tekst idzie do podpowiedzi (Figma K1).
    this.statusEl.setAttr('aria-label', PHASE_LABEL[phase] || phase);
    this.statusEl.createSpan({ cls: `puls-dot is-${phase}` });
    this.statusEl.createSpan({ cls: 'puls-conn-text', text: PHASE_LABEL[phase] || phase });
  }

  render() {
    if (!this.root) return;
    const seq = ++this.renderSeq;
    this.root.empty();
    this.root.toggleClass('is-wide', this.layout === 'wide');
    this.renderRail();
    const main = this.root.createDiv({ cls: 'puls-main' });
    this.renderHeader(main);
    const body = main.createDiv({ cls: 'puls-body' });
    const server = this.activeServer();

    if (this.state.phase === 'checking') {
      body.createDiv({ cls: 'puls-muted', text: 'Łączę się z Pulsem…' });
      return;
    }
    if (this.state.phase !== 'online') {
      this.renderProblem(body, server);
      return;
    }
    const screen = SCREENS.find((s) => s.id === this.screen) || SCREENS[0];
    const ctx = this.screenContext(server, screen, seq);
    screen.render(body, ctx).catch((err) => {
      // Ekran zwraca błędy API jako tekst; tu trafia tylko błąd programisty.
      console.error('[puls] ekran', screen.id, err);
      if (seq === this.renderSeq) body.createDiv({ cls: 'puls-form-error', text: `Ekran się nie wyświetlił: ${err.message}` });
    });
  }

  screenContext(server, screen, seq) {
    const capabilities = this.state.capabilities;
    if (!this.screenState[screen.id]) this.screenState[screen.id] = {};
    return {
      api: createPulsApi(this.puls.clientFor(server)),
      has: (name) => Boolean(capabilities && capabilities.list.includes(name)),
      state: this.screenState[screen.id],
      params: this.params,
      layout: this.layout,
      app: this.app,
      baseUrl: server.baseUrl,
      serverKind: server.kind,
      // Ekran rysuje się asynchronicznie; po nowszym renderze stary nie dopisuje treści.
      isCurrent: () => seq === this.renderSeq,
      navigate: (id, params) => this.navigate(id, params),
      rerender: () => this.render(),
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
