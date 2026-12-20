'use strict';

// Punkt wejścia budowany do main.js. Launcher terminala bez zmian, Puls dopięty po nim.
const ClaudeLauncher = require('./launcher');
const { registerPuls } = require('./puls');

module.exports = class ClaudeLauncherWithPuls extends ClaudeLauncher {
  async onload() {
    await super.onload();
    registerPuls(this);
  }
};
