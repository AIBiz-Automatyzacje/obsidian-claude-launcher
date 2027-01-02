'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { describeStatus, hasStatusIcon } = require('./run-status');
const { ICONS } = require('./icons');

test('każdy status Pulsa ma etykietę i istniejącą ikonę', () => {
  for (const s of ['success', 'failed', 'timeout', 'killed', 'running', 'queued', 'quiet', 'skipped', 'attention']) {
    const d = describeStatus(s);
    assert.ok(d.label);
    assert.ok(ICONS[d.icon], `${s}: brak ikony ${d.icon}`);
  }
});

test('pigułka tylko dla problemów; nieznany status nie wywraca ekranu', () => {
  assert.equal(describeStatus('failed').tone, 'danger');
  assert.equal(describeStatus('attention').tone, 'attention');
  assert.equal(describeStatus('success').tone, 'calm');
  assert.deepEqual(describeStatus('nowy'), { label: 'nowy', icon: 'clock', tone: 'calm' });
});

test('hasStatusIcon: znak dostaje porażka, trwający i czekający, a udany nie', () => {
  for (const status of ['failed', 'timeout', 'running', 'queued', 'attention']) assert.ok(hasStatusIcon({ status }), status);
  for (const status of ['success', 'quiet', 'skipped']) assert.ok(!hasStatusIcon({ status }), status);
});
