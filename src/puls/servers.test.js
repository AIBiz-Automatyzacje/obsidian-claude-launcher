'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const s = require('./servers');

test('normalizeServerUrl: tylko http z hostem, zwraca origin', () => {
  assert.equal(s.normalizeServerUrl(' http://100.64.0.5:7777/api '), 'http://100.64.0.5:7777');
  assert.equal(s.normalizeServerUrl('https://x'), null);
  assert.equal(s.normalizeServerUrl('javascript:alert(1)'), null);
  assert.equal(s.normalizeServerUrl(''), null);
});

test('readPulsSettings: śmieci z data.json odrzucone, aktywny wraca na lokalny', () => {
  const out = s.readPulsSettings({
    servers: [{ id: 'a', name: ' VPS ', url: 'http://1.2.3.4:7777' }, { id: 'local', url: 'http://x:1' }, { id: 'b', url: 'ftp://x' }, {}],
    active: 'b',
  });
  assert.deepEqual(out, { servers: [{ id: 'a', name: 'VPS', url: 'http://1.2.3.4:7777', token: null }], active: 'local', localUrl: null });
  assert.deepEqual(s.readPulsSettings(null), s.defaultPulsSettings());
});

test('readPulsSettings: pamięć otwartych spraw Skrzynki przeżywa zapis ustawień', () => {
  assert.deepEqual(s.readPulsSettings({ inboxSeen: ['a:1', 5] }).inboxSeen, ['a:1']);
  assert.ok(!('inboxSeen' in s.readPulsSettings({ inboxSeen: 'x' })));
});

test('addServer / removeServer i lista z lokalnym na początku', () => {
  const bad = s.addServer(s.defaultPulsSettings(), { url: 'zly' });
  assert.equal(bad.ok, false);
  const added = s.addServer(s.defaultPulsSettings(), { name: '', url: 'http://100.64.0.5:7777', token: ' t ' }, () => 'srv-1');
  assert.deepEqual(added.server, { id: 'srv-1', name: 'Serwer', url: 'http://100.64.0.5:7777', token: 't' });
  assert.equal(added.settings.active, 'srv-1');
  const list = s.buildServerList(added.settings, { baseUrl: 'http://127.0.0.1:7777', installDir: '/i' });
  assert.deepEqual(list.map((x) => [x.id, x.kind]), [['local', 'local'], ['srv-1', 'remote']]);
  assert.deepEqual(s.removeServer(added.settings, 'srv-1'), { servers: [], active: 'local', localUrl: null });
  // Instancja testowa: usunięcie serwera nie może po cichu przełączyć „Lokalnego” na produkcję.
  const test = { ...added.settings, localUrl: 'http://127.0.0.1:7787' };
  assert.equal(s.removeServer(test, 'srv-1').localUrl, 'http://127.0.0.1:7787');
});

test('localUrl (przegląd na instancji testowej): „Lokalny” wskazuje 7787, bez instalatora', () => {
  const settings = s.readPulsSettings({ localUrl: 'http://127.0.0.1:7787/', servers: [] });
  assert.equal(settings.localUrl, 'http://127.0.0.1:7787');
  const [local] = s.buildServerList(settings, { baseUrl: 'http://127.0.0.1:7777', installDir: '/prod' });
  assert.deepEqual(local, { id: 'local', kind: 'local', name: 'Lokalny (test)', baseUrl: 'http://127.0.0.1:7787', token: null, installDir: null, testInstance: true });
  assert.equal(s.readPulsSettings({ localUrl: 'ftp://x' }).localUrl, null);
  assert.equal(s.buildServerList(s.readPulsSettings({}), { baseUrl: 'http://127.0.0.1:7777', installDir: '/prod' })[0].baseUrl, 'http://127.0.0.1:7777');
});
