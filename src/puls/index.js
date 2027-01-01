'use strict';

// Wpięcie Pulsa w plugin: ikona w lewym pasku, komenda, widok karty, ustawienia serwerów.
// Ustawienia trzymamy pod kluczem `puls` w data.json pluginu, obok ustawień terminala.

const { addIcon, Modal, Notice } = require('obsidian');
const { installPuls } = require('./installer');
const { PulsView, VIEW_TYPE } = require('./view');
const { ribbonIconBody } = require('./icons');
const { createPulsClient } = require('./http-client');
const { createCapabilityCache } = require('./capabilities');
const { findLocalInstance } = require('./discovery');
const { readPulsSettings, buildServerList } = require('./servers');

// Okno z logiem instalacji: kursant widzi, co się dzieje, i ma czym się podzielić przy
// zgłoszeniu. Zamknięcie okna nie przerywa instalatora.
class InstallModal extends Modal {
  onOpen() {
    this.modalEl.addClass('puls-scope');
    this.contentEl.addClass('puls-ui');
    this.titleEl.setText('Instaluję Pulsa');
    this.status = this.contentEl.createDiv({ cls: 'puls-muted', text: 'To potrwa 1–3 minuty.' });
    this.log = this.contentEl.createEl('pre', { cls: 'puls-install-log' });
  }

  line(text) {
    this.log.appendText(`${text}\n`);
    this.log.scrollTop = this.log.scrollHeight;
  }

  done(result) {
    this.status.setText(result.message);
    this.status.toggleClass('puls-form-error', !result.ok);
  }
}

function registerPuls(plugin) {
  let installing = false;
  const puls = {
    capabilities: createCapabilityCache(),
    settings: () => readPulsSettings(plugin.settings.puls),
    async saveSettings(next) {
      plugin.settings.puls = readPulsSettings(next);
      await plugin.saveData(plugin.settings);
    },
    // Lokalny adres liczony przy każdym odczycie: port mógł się zmienić po reinstalacji.
    servers: () => buildServerList(readPulsSettings(plugin.settings.puls), findLocalInstance()),
    clientFor: (server, options = {}) => createPulsClient({ baseUrl: server.baseUrl, token: server.token, ...options }),
    async installPuls() {
      if (installing) return;
      installing = true;
      const modal = new InstallModal(plugin.app);
      modal.open();
      try {
        const result = await installPuls({ vaultPath: plugin.app.vault.adapter.getBasePath(), onLine: (l) => modal.line(l) });
        modal.done(result);
        new Notice(result.message);
        for (const leaf of plugin.app.workspace.getLeavesOfType(VIEW_TYPE)) leaf.view.refresh();
      } catch (err) {
        // Każda ścieżka installPuls zwraca komunikat; tu trafia tylko błąd programisty.
        console.error('[puls] instalacja', err);
        modal.done({ ok: false, message: `Instalacja przerwana: ${err.message}` });
      } finally {
        installing = false;
      }
    },
  };
  plugin.puls = puls;

  addIcon('puls-pulse', ribbonIconBody('puls'));
  plugin.registerView(VIEW_TYPE, (leaf) => new PulsView(leaf, puls));

  const open = async () => {
    const { workspace } = plugin.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (!leaf) {
      leaf = workspace.getRightLeaf(false) || workspace.getLeaf(true);
      await leaf.setViewState({ type: VIEW_TYPE, active: true });
    }
    workspace.revealLeaf(leaf);
  };
  plugin.addRibbonIcon('puls-pulse', 'Puls — rutyny', () => { open(); });
  plugin.addCommand({ id: 'open-puls', name: 'Otwórz Pulsa', callback: () => { open(); } });
}

module.exports = { registerPuls };
