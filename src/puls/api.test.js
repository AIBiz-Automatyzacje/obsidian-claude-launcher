'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createPulsApi } = require('./api');

// Proxy Pulsa samo dokłada „/api”: /api/vps/status → /api/status na serwerze. Podwójne
// „api” dawało 404 i ekran Ustawień zawsze pokazywał „brak połączenia”.
test('stan serwera idzie przez proxy pod właściwą ścieżką', () => {
  const paths = [];
  createPulsApi({ get: (p) => paths.push(p) }).serverStatus();
  assert.deepEqual(paths, ['/api/vps/status']);
});
