import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitYear, cleanPlan, planProgress, yearActuals, sum } from '../../src/utils/yearPlan.js';

test('a year splits into whole months that add up exactly', () => {
  assert.deepEqual(splitYear(24), Array(12).fill(2));
  assert.equal(sum(splitYear(100)), 100);
  const shaped = splitYear(1000, [1, 1, 1, 1, 1, 1, 2, 2, 2, 3, 3, 3]);
  assert.equal(sum(shaped), 1000);
  assert.ok(shaped[11] > shaped[0]);
});

test('only real years, known numbers and twelve months are kept', () => {
  assert.deepEqual(cleanPlan({ x: {}, 2027: { closed: [1, '2'], junk: [1] } })['2027'].closed.slice(0, 3), [1, 2, 0]);
  assert.deepEqual(cleanPlan({ 2027: { closed: [] } }), {});
});

test('what is left and what each remaining month needs', () => {
  const p = planProgress(Array(12).fill(10), [4, 6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 2027, Date.parse('2027-03-10T10:00:00Z'));
  assert.deepEqual([p.target, p.done, p.left, p.monthsLeft, p.perMonth, p.dueSoFar, p.doneSoFar], [120, 10, 110, 10, 11, 20, 10]);
  assert.equal(planProgress(Array(12).fill(1), [], 2027, Date.parse('2026-12-28T10:00:00Z')).monthsLeft, 12);
});

test('actuals fall in the month they happened', () => {
  const a = yearActuals([{ id: 'x', status: 'closed', stageHistory: [{ s: 'closed', at: '2027-02-03T10:00:00Z' }], outcomes: [{ id: 'viewing_done', at: '2027-01-05T10:00:00Z', by: 'a' }] }], 2027);
  assert.equal(a.closed[1], 1);
  assert.equal(a.viewings[0], 1);
});
