'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ICONS, iconSvg, ribbonIconBody } = require('./icons');

test('każda ikona się składa (pakiet nie zmienił formatu)', () => {
  for (const name of Object.keys(ICONS)) {
    const svg = iconSvg(name);
    assert.match(svg, /^<svg [^>]*viewBox="0 0 24 24"[^>]*>.*<(path|circle|rect)/);
    assert.ok(!svg.includes('key='), `${name}: atrybut React „key” w SVG`);
    assert.ok(svg.includes('stroke-width='), `${name}: atrybuty camelCase nie zamienione`);
  }
});

test('ikona do paska Obsidiana w skali 100', () => {
  assert.match(ribbonIconBody('puls'), /^<g transform="scale\(4\.1667\)"/);
  assert.throws(() => iconSvg('nie-ma'), /Nieznana ikona/);
});
