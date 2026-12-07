import test from 'node:test';
import assert from 'node:assert/strict';
import { dateKeyOf, snapshotOf, shortfallTrend } from '../../src/utils/decisionTrend.js';

test('dateKeyOf formats a local calendar day as YYYY-MM-DD', () => {
  assert.equal(dateKeyOf(new Date(2026, 0, 5)), '2026-01-05'); // month is 0-indexed
  assert.equal(dateKeyOf(new Date(2026, 11, 31)), '2026-12-31');
});

test('snapshotOf only records configured departments\' gaps, and the media-buying budget comparison', () => {
  const deptRows = [
    { id: 'photography', configured: true, gap: 3 },
    { id: 'social_media', configured: false, gap: 99 }, // unconfigured: never shows up in the snapshot
  ];
  const snap = snapshotOf({ deptRows, shortfall: 2, budget: { planned: 5000, actual: 6000 } });
  assert.deepEqual(snap.deptGaps, { photography: 3 });
  assert.equal(snap.shortfall, 2);
  assert.equal(snap.mediaBudgetPlanned, 5000);
  assert.equal(snap.mediaBudgetActual, 6000);
});

test('shortfallTrend needs at least two snapshots, and compares oldest to newest regardless of input order', () => {
  assert.equal(shortfallTrend([]), null);
  assert.equal(shortfallTrend([{ dateKey: '2026-01-01', shortfall: 2 }]), null);
  const trend = shortfallTrend([
    { dateKey: '2026-01-03', shortfall: 5 },
    { dateKey: '2026-01-01', shortfall: 2 },
    { dateKey: '2026-01-02', shortfall: 4 },
  ]);
  assert.equal(trend.first, 2);
  assert.equal(trend.last, 5);
  assert.equal(trend.delta, 3);
  assert.equal(trend.direction, 'up');
  assert.equal(trend.days, 3);
  assert.deepEqual(trend.points, [2, 4, 5]);
});

test('shortfallTrend reads a falling or flat shortfall correctly', () => {
  assert.equal(shortfallTrend([{ dateKey: '2026-01-01', shortfall: 5 }, { dateKey: '2026-01-02', shortfall: 2 }]).direction, 'down');
  assert.equal(shortfallTrend([{ dateKey: '2026-01-01', shortfall: 3 }, { dateKey: '2026-01-02', shortfall: 3 }]).direction, 'flat');
});
