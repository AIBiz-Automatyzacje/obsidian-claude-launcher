'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { layoutFor } = require('./layout');

test('progi z makiet: 460 kompakt, 619/620 granica, 900 szeroki', () => {
  assert.deepEqual([460, 619, 620, 899, 900, 1400].map(layoutFor), ['compact', 'compact', 'normal', 'normal', 'wide', 'wide']);
});

test('karta jeszcze niezmierzona (0, NaN) dostaje zwykły układ', () => {
  assert.deepEqual([0, Number.NaN, undefined].map(layoutFor), ['normal', 'normal', 'normal']);
});
