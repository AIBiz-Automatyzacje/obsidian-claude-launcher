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
});

test('describeCron: częste własne harmonogramy zdaniem, reszta surowym zapisem', () => {
  assert.equal(s.describeCron('0 9 1 * *'), '1. dnia miesiąca o 9:00');
  assert.equal(s.describeCron('0 9,17 * * *'), 'Codziennie o 9:00 i 17:00');
  assert.equal(s.describeCron('5 8,12,16 * * 1-5'), 'W dni robocze o 8:05, 12:05 i 16:05');
  assert.equal(s.describeCron('0 */2 * * *'), 'Co 2 godziny, o :00');
  assert.equal(s.describeCron('30 */6 * * *'), 'Co 6 godzin, o :30');
  // „Co 5 godzin” byłoby nieprawdą (20:00 → 0:00), a dzień miesiąca z dniem tygodnia to „albo”.
  for (const cron of ['0 */5 * * *', '0 9 1 * 1', '0 9 1 1 *', '0 9 * * 1-3', '*/7 * * * *']) {
    assert.equal(s.describeCron(cron), `Własny harmonogram: ${cron}`);
  }
});

test('domyślna polityka zaległych: częstsze niż co godzinę pomijają', () => {
  assert.equal(s.defaultRunOnWake('*/15 * * * *'), false);
  assert.equal(s.defaultRunOnWake('5 * * * *'), true);
  assert.equal(s.defaultRunOnWake('30 8 * * *'), true);
});

test('withFrequency: zachowuje godzinę, dni robocze i zapis cron', () => {
  const weekdays = { kind: 'weekdays', time: '7:15' };
  assert.deepEqual(s.withFrequency(weekdays, 'weekly'), { kind: 'weekly', days: [1, 2, 3, 4, 5], time: '7:15' });
  assert.deepEqual(s.withFrequency(weekdays, 'daily'), { kind: 'daily', time: '7:15' });
  assert.deepEqual(s.withFrequency(weekdays, 'custom'), { kind: 'custom', cron: '15 7 * * 1-5' });
  assert.equal(s.withFrequency(weekdays, 'weekdays'), weekdays);
  // Z każdej częstotliwości wybranej z listy wychodzi poprawny cron.
  for (const kind of s.FREQUENCIES) assert.ok(s.buildCron(s.withFrequency(weekdays, kind)), kind);
});
