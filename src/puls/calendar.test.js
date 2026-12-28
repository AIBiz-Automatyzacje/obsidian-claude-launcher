'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fc = require('fast-check');
const { monthGrid, monthLabel, longDayLabel, plural, parseDayKey, groupPlanned } = require('./calendar');

test('monthGrid: grudzień 2026 zaczyna się od pon 30.11 i ma 5 tygodni', () => {
  const grid = monthGrid(2026, 11);
  assert.equal(grid.from, '2026-11-30');
  assert.equal(grid.to, '2027-01-03');
  assert.equal(grid.weeks.length, 5);
  assert.deepEqual(grid.weeks[0][0], { key: '2026-11-30', day: 30, inMonth: false });
  assert.deepEqual(grid.weeks[0][1], { key: '2026-12-01', day: 1, inMonth: true });
});

test('monthGrid [Własność]: pełne tygodnie od poniedziałku, każdy dzień miesiąca raz, kolejne dni', async () => {
  await fc.assert(fc.property(fc.integer({ min: 1990, max: 2100 }), fc.integer({ min: 0, max: 11 }), (year, month) => {
    const { weeks } = monthGrid(year, month);
    assert.ok(weeks.length >= 4 && weeks.length <= 6);
    for (const w of weeks) assert.equal(w.length, 7);
    const flat = weeks.flat();
    assert.equal(parseDayKey(flat[0].key).getDay(), 1);
    assert.equal(flat.filter((d) => d.inMonth).length, new Date(year, month + 1, 0).getDate());
    for (let i = 1; i < flat.length; i++) {
      const prev = parseDayKey(flat[i - 1].key);
      const next = new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + 1);
      assert.equal(parseDayKey(flat[i].key).getTime(), next.getTime());
    }
  }));
});

test('etykiety: miesiąc, dzień panelu i odmiana', () => {
  assert.equal(monthLabel(2026, 11), 'Grudzień 2026');
  assert.equal(longDayLabel('2026-12-10'), 'Czwartek, 10 grudnia');
  assert.deepEqual([1, 2, 5, 12, 22, 25].map((n) => plural(n, 'przebieg', 'przebiegi', 'przebiegów')),
    ['przebieg', 'przebiegi', 'przebiegów', 'przebiegów', 'przebiegi', 'przebiegów']);
});

test('groupPlanned: jeden wiersz na rutynę z pierwszym terminem i liczbą', () => {
  const plan = [{ job_id: 1, name: 'A', at: '08:00' }, { job_id: 2, name: 'B', at: '08:15' }, { job_id: 1, name: 'A', at: '08:30' }];
  assert.deepEqual(groupPlanned(plan), [{ job_id: 1, name: 'A', at: '08:00', count: 2 }, { job_id: 2, name: 'B', at: '08:15', count: 1 }]);
  assert.deepEqual(groupPlanned([]), []);
});
