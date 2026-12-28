'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fc = require('fast-check');
const { COLORS, ICON_NAMES, autoLook, parseLook, formatLook, lookFor } = require('./routine-look');
const { iconSvg } = require('./icons');

test('autoLook: dobór po nazwie, potem po skillu i komendzie', () => {
  const icon = (job) => autoLook(job).icon;
  assert.equal(icon({ name: 'Przegląd skrzynki' }), 'mail');
  assert.equal(icon({ name: 'Raport z Asany' }), 'chart');
  assert.equal(icon({ name: 'Kopia vaulta' }), 'backup');
  assert.equal(icon({ name: 'Poranek', skill_name: 'inbox-review' }), 'mail');
  assert.equal(icon({ name: 'Co noc', job_type: 'script', command: 'scripts/backup.mjs' }), 'backup');
  assert.equal(icon({ name: 'Pamięć', skill_name: 'inbox-review' }), 'memory');
  // Początek słowa, nie środek: „telegit” nie jest repozytorium.
  assert.equal(icon({ name: 'telegit' }), 'spark');
  assert.equal(icon({ name: 'x', job_type: 'script', command: 'a.mjs' }), 'code');
});

test('lookFor: wybór użytkownika wygrywa, nieznany zapis wraca do doboru', () => {
  assert.deepEqual(lookFor({ name: 'Skrzynka', look: 'video:teal' }), { icon: 'video', color: 'teal' });
  assert.deepEqual(lookFor({ name: 'Skrzynka', look: 'rakieta:teal' }), { icon: 'mail', color: 'blue' });
  assert.equal(parseLook(''), null);
});

test('każda ikona rutyny istnieje w zestawie ikon', () => {
  for (const name of ICON_NAMES) assert.match(iconSvg(`look-${name}`), /^<svg/);
});

test('[Własność] każda rutyna dostaje znaną ikonę i kolor, a zapis pasuje do kształtu z Pulsa', async () => {
  await fc.assert(fc.property(fc.string({ unit: 'grapheme' }), fc.string(), fc.string(), (name, skill, look) => {
    const got = lookFor({ name, skill_name: skill, look });
    assert.ok(ICON_NAMES.includes(got.icon) && COLORS.includes(got.color));
    assert.match(formatLook(got), /^[a-z]{1,20}:[a-z]{1,20}$/);
    assert.deepEqual(parseLook(formatLook(got)), got);
  }));
});
