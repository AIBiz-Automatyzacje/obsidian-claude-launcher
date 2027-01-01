'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { hostFromState, actionError } = require('./inbox-host');

test('akcje tylko, gdy lokalny Puls działa i je umie', () => {
  const online = (list) => hostFromState({ phase: 'online', capabilities: { list } });
  assert.equal(online(['jobs', 'inbox.actions']).canAct, true);
  assert.match(online(['jobs']).message, /Zaktualizuj/);
  assert.match(hostFromState({ phase: 'offline' }).message, /nie odpowiada/);
  assert.deepEqual(hostFromState(null), { canAct: false, message: '' });
});

test('zerwane połączenie nie udaje, że odpowiedź nie wyszła', () => {
  assert.match(actionError({ kind: 'timeout', message: 'x' }, 'reply'), /nie wiem, czy/);
  assert.match(actionError({ kind: 'offline', message: 'socket hang up' }, 'reply'), /nie wiem, czy/);
  assert.match(actionError({ kind: 'offline', message: 'connect ECONNREFUSED' }, 'reply'), /nie odpowiada/);
  assert.equal(actionError({ kind: 'http', message: 'Hub odmówił' }, 'reply'), 'Hub odmówił');
});
