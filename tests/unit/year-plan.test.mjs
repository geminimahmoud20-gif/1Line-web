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

import { SEASONAL_WEIGHTS, RAMP_WEIGHTS, quarterlyTotals, monthPace, funnelCheck } from '../../src/utils/yearPlan.js';

test('seasonal and ramp splits add up exactly to annual total', () => {
  assert.equal(sum(splitYear(120, SEASONAL_WEIGHTS)), 120);
  assert.equal(sum(splitYear(500000, RAMP_WEIGHTS)), 500000);
});

test('quarterlyTotals aggregates 12 months into 4 quarters', () => {
  assert.deepEqual(quarterlyTotals([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), [6, 15, 24, 33]);
});

test('monthPace detects met, on_pace, behind, and future months', () => {
  const now = Date.parse('2027-03-15T10:00:00Z');
  assert.equal(monthPace(10, 10, 2027, 0, now).status, 'met');
  assert.equal(monthPace(10, 6, 2027, 1, now).status, 'behind');
  const cur = monthPace(30, 15, 2027, 2, now);
  assert.equal(cur.status, 'on_pace');
  assert.equal(cur.dailyNeeded, 1);
  assert.equal(monthPace(10, 0, 2027, 5, now).status, 'future');
});

test('funnelCheck flags illogical targets and estimates required leads', () => {
  const bad = funnelCheck({ closedTarget: 10, viewingsTarget: 5, commissionTarget: 500000 });
  assert.equal(bad.warnings.length, 1);
  assert.equal(bad.warnings[0].id, 'viewings_below_deals');
  assert.equal(bad.impliedAvgCommission, 50000);
  const ok = funnelCheck({ closedTarget: 12, viewingsTarget: 48, commissionTarget: 600000 });
  assert.equal(ok.warnings.length, 0);
  assert.equal(ok.neededLeads, 144);
  assert.equal(ok.neededLeadsPerMonth, 12);
});
