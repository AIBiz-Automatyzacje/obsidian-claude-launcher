'use strict';

// Karta Pulsa w Obsidianie: wąski pasek ikon bez podpisów (podpowiedź po najechaniu),
// przełącznik Lokalny/Serwer w lewym górnym rogu i treść ekranu. Makiety: Figma, strona
// „v3 — z audytu”. Ekrany Rutyny/Harmonogram/Użycie/Historia/Ustawienia dochodzą w
// krokach 3–4; tu jest szkielet, stany połączenia i podsumowanie z /api/status.

const { ItemView, Menu, Modal, Setting, Notice } = require('obsidian');
const { iconSvg } = require('./icons');
const { checkServer, POLL_MS } = require('./connection');
const { addServer, removeServer, LOCAL_ID } = require('./servers');

const VIEW_TYPE = 'puls-view';

const SCREENS = [
  { id: 'routines', label: 'Rutyny', icon: 'routines' },
  { id: 'schedule', label: 'Harmonogram', icon: 'schedule' },
  { id: 'usage', label: 'Użycie', icon: 'usage' },
  { id: 'history', label: 'Historia', icon: 'history' },
  { id: 'settings', label: 'Ustawienia', icon: 'settings' },
];

function setIcon(el, name, size) {
  // Treść SVG pochodzi wyłącznie z pakietu ikon (stałe), nie z odpowiedzi serwera.
  el.innerHTML = iconSvg(name, size);
}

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
    this.state = { phase: 'checking' };
    this.checking = null;
  }

  getViewType() { return VIEW_TYPE; }
  getDisplayText() { return 'Puls'; }
  getIcon() { return 'puls-pulse'; }

  async onOpen() {
    this.containerEl.children[1].empty();
    this.root = this.containerEl.children[1].createDiv({ cls: 'puls-view' });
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
        if (state.serverId === this.activeServer().id) {
          this.state = state;
          this.render();
        }
      })
      .finally(() => { this.checking = null; });
    return this.checking;
  }

  async switchServer(id) {
    await this.puls.saveSettings({ ...this.puls.settings(), active: id });
    this.state = { phase: 'checking' };
    this.render();
    await this.refresh();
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

  render() {
    if (!this.root) return;
    this.root.empty();
    const rail = this.root.createDiv({ cls: 'puls-rail' });
    for (const screen of SCREENS) {
      const btn = rail.createEl('button', { cls: 'puls-rail-btn clickable-icon', attr: { 'aria-label': screen.label } });
      if (screen.id === this.screen) btn.addClass('is-active');
      setIcon(btn, screen.icon, 20);
      btn.addEventListener('click', () => { this.screen = screen.id; this.render(); });
    }

    const main = this.root.createDiv({ cls: 'puls-main' });
    const top = main.createDiv({ cls: 'puls-top' });
    const server = this.activeServer();
    const switcher = top.createEl('button', { cls: 'puls-switcher', attr: { 'aria-label': 'Przełącz serwer' } });
    const icon = switcher.createSpan({ cls: 'puls-switcher-icon' });
    setIcon(icon, server.kind === 'local' ? 'local' : 'server', 16);
    switcher.createSpan({ text: server.name });
    switcher.createSpan({ cls: `puls-dot is-${this.state.phase}` });
    switcher.addEventListener('click', (evt) => this.openServerMenu(evt));
    top.createDiv({ cls: 'puls-title', text: SCREENS.find((s) => s.id === this.screen).label });

    const body = main.createDiv({ cls: 'puls-body' });
    if (this.state.phase === 'checking') {
      body.createDiv({ cls: 'puls-muted', text: 'Łączę się z Pulsem…' });
    } else if (this.state.phase === 'online') {
      this.renderOnline(body);
    } else {
      this.renderProblem(body, server);
    }
  }

  renderProblem(body, server) {
    const box = body.createDiv({ cls: 'puls-empty' });
    setIcon(box.createDiv({ cls: 'puls-empty-icon' }), 'offline', 32);
    const { phase, message } = this.state;
    if (phase === 'offline' && server.kind === 'local' && !server.installDir) {
      box.createEl('h4', { text: 'Puls nie jest zainstalowany na tym komputerze' });
      box.createDiv({ cls: 'puls-muted', text: 'Puls odpala Twoje rutyny o wybranej porze, także przy zamkniętym Obsidianie.' });
    } else if (phase === 'offline') {
      box.createEl('h4', { text: server.kind === 'local' ? 'Puls nie odpowiada na tym komputerze' : `Brak połączenia z „${server.name}”` });
      box.createDiv({ cls: 'puls-muted', text: server.kind === 'local'
        ? 'Autostart powinien go podnieść w ciągu kilku minut. Jeśli to trwa dłużej, sprawdź log w ustawieniach.'
        : 'Sprawdź, czy Tailscale jest włączony i czy serwer działa.' });
    } else if (phase === 'forbidden') {
      box.createEl('h4', { text: 'Puls odmówił dostępu' });
      box.createDiv({ cls: 'puls-muted', text: 'Sprawdź token API w ustawieniach serwera.' });
    } else {
      box.createEl('h4', { text: 'Puls odpowiedział błędem' });
    }
    if (message) box.createDiv({ cls: 'puls-error-detail', text: message });
    const actions = box.createDiv({ cls: 'puls-actions' });
    const retry = actions.createEl('button', { text: 'Spróbuj ponownie' });
    retry.addEventListener('click', () => this.refresh());
    if (server.kind === 'local' && typeof this.puls.installPuls === 'function') {
      const install = actions.createEl('button', { cls: 'mod-cta', text: server.installDir ? 'Zainstaluj ponownie' : 'Zainstaluj Pulsa' });
      install.addEventListener('click', () => this.puls.installPuls());
    }
  }

  renderOnline(body) {
    const s = this.state.status;
    const stats = body.createDiv({ cls: 'puls-stats' });
    const stat = (label, value) => {
      const el = stats.createDiv({ cls: 'puls-stat' });
      el.createDiv({ cls: 'puls-stat-value', text: String(value) });
      el.createDiv({ cls: 'puls-stat-label', text: label });
    };
    stat('Aktywne rutyny', `${s.enabled_jobs ?? '–'} / ${s.total_jobs ?? '–'}`);
    stat('Dziś udane', s.today_success ?? '–');
    stat('Dziś nieudane', s.today_failed ?? '–');
    stat('Teraz pracuje', Array.isArray(s.current_runs) ? s.current_runs.length : (s.current_run ? 1 : 0));

    const meta = body.createDiv({ cls: 'puls-muted puls-meta' });
    const revision = s.version && s.version.revision ? String(s.version.revision).slice(0, 7) : 'nieznana';
    meta.setText(`Wersja ${revision} · API ${this.state.capabilities ? this.state.capabilities.apiVersion : 1}`);
    body.createDiv({ cls: 'puls-muted', text: 'Ten ekran powstaje — na razie zarządzaj rutynami w panelu Pulsa w przeglądarce.' });
  }
}

module.exports = { PulsView, VIEW_TYPE, SCREENS };
