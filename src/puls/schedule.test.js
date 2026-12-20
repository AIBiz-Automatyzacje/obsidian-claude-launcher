'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const s = require('./schedule');

test('buildCron ↔ parseCron dla każdego wyboru klikami', () => {
  const cases = [
    [{ kind: 'daily', time: '8:30' }, '30 8 * * *'],
    [{ kind: 'weekdays', time: '07:05' }, '5 7 * * 1-5'],
    [{ kind: 'weekly', days: [1], time: '9:00' }, '0 9 * * 1'],
    [{ kind: 'weekly', days: [1, 3, 5], time: '2:00' }, '0 2 * * 1,3,5'],
    [{ kind: 'interval', minutes: 15 }, '*/15 * * * *'],
    [{ kind: 'hourly', minute: 5 }, '5 * * * *'],
    [{ kind: 'manual' }, ''],
  ];
  for (const [spec, cron] of cases) {
    assert.equal(s.buildCron(spec), cron);
    const back = s.parseCron(cron);
    assert.equal(back.kind, spec.kind);
    assert.equal(s.buildCron(back), cron, `powrót z ${cron}`);
  }
});

test('złe wejście → null, nie zgadujemy', () => {
  assert.equal(s.buildCron({ kind: 'daily', time: '25:00' }), null);
  assert.equal(s.buildCron({ kind: 'weekly', days: [9], time: '9:00' }), null);
  assert.equal(s.buildCron({ kind: 'weekly', days: [], time: '9:00' }), null);
  assert.equal(s.buildCron({ kind: 'interval', minutes: 0 }), null);
  // Tylko dzielniki 60 (makieta 11c): co 7 min nie dzieli godziny równo.
  assert.equal(s.buildCron({ kind: 'interval', minutes: 7 }), null);
  assert.deepEqual(s.parseCron('*/7 * * * *'), { kind: 'custom', cron: '*/7 * * * *' });
  assert.equal(s.buildCron({ kind: 'nieznany' }), null);
});

test('cron spoza wyborów zostaje własnym, nieprzepisanym', () => {
  for (const cron of ['0 9 1 * *', '0 9,17 * * *', '0 9 * * 1-3', '* * * *']) {
    assert.deepEqual(s.parseCron(cron), { kind: 'custom', cron });
  }
  assert.deepEqual(s.parseCron('0 9 * * 7').days, [0]); // 7 = niedziela w cronie
});

test('describeCron: zdania po polsku', () => {
  assert.equal(s.describeCron('30 8 * * 1-5'), 'W dni robocze o 8:30');
  assert.equal(s.describeCron('0 21 * * *'), 'Codziennie o 21:00');
  assert.equal(s.describeCron('0 20 * * 0'), 'W niedziele o 20:00');
  assert.equal(s.describeCron('0 2 * * 1,3,5'), 'W poniedziałki, środy i piątki o 2:00');
  assert.equal(s.describeCron('30 13 * * 0,6'), 'W weekendy o 13:30');
  assert.equal(s.describeCron('*/15 * * * *'), 'Co 15 min');
  assert.equal(s.describeCron('*/1 * * * *'), 'Co minutę');
  assert.equal(s.describeCron('5 * * * *'), 'Co godzinę, o :05');
  assert.equal(s.describeCron(''), 'Tylko ręcznie albo webhookiem');
  assert.equal(s.describeCron('0 9 1 * *'), 'Własny harmonogram: 0 9 1 * *');
});

test('domyślna polityka zaległych: częstsze niż co godzinę pomijają', () => {
  assert.equal(s.defaultRunOnWake('*/15 * * * *'), false);
  assert.equal(s.defaultRunOnWake('5 * * * *'), true);
  assert.equal(s.defaultRunOnWake('30 8 * * *'), true);
});
