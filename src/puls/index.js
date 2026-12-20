'use strict';

// Wpięcie Pulsa w plugin: ikona w lewym pasku, komenda, widok karty, ustawienia serwerów.
// Ustawienia trzymamy pod kluczem `puls` w data.json pluginu, obok ustawień terminala.

const { addIcon } = require('obsidian');
const { PulsView, VIEW_TYPE } = require('./view');
const { ribbonIconBody } = require('./icons');
const { createPulsClient } = require('./http-client');
const { createCapabilityCache } = require('./capabilities');
const { findLocalInstance } = require('./discovery');
const { readPulsSettings, buildServerList } = require('./servers');

function registerPuls(plugin) {
  const puls = {
    capabilities: createCapabilityCache(),
    settings: () => readPulsSettings(plugin.settings.puls),
    async saveSettings(next) {
      plugin.settings.puls = readPulsSettings(next);
      await plugin.saveData(plugin.settings);
    },
    // Lokalny adres liczony przy każdym odczycie: port mógł się zmienić po reinstalacji.
    servers: () => buildServerList(readPulsSettings(plugin.settings.puls), findLocalInstance()),
    clientFor: (server) => createPulsClient({ baseUrl: server.baseUrl, token: server.token }),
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
