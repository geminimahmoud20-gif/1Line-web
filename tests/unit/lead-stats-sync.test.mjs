import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newestChangeMs, mergeLeadChanges, nextStatsRead, checkCount, parseSync, FULL_RELOAD_MS, NO_INDEX_RELOAD_MS, RECOUNT_GAP_MS } from '../../src/utils/leadStatsSync.js';

const ts = (ms) => ({ toMillis: () => ms });

test('newest change uses created and updated times, any stored format', () => {
  assert.equal(newestChangeMs([]), 0);
  assert.equal(newestChangeMs([
    { createdAt: ts(1000), updatedAt: ts(5000) },
    { createdAt: { seconds: 7, nanoseconds: 0 } },
    { createdAt: '1970-01-01T00:00:03Z' },
  ]), 7000);
});

test('changed leads replace their old copy and new ones are added', () => {
  const merged = mergeLeadChanges(
    [{ id: 1, status: 'new' }, { id: 2, status: 'new' }],
    [{ id: '2', status: 'closed' }, { id: 3, status: 'new' }]
  );
  assert.equal(merged.length, 3);
  assert.equal(merged.find((l) => String(l.id) === '2').status, 'closed');
});

test('read plan: all of them once a day, only the changes in between; without the index a slow full read', () => {
  const now = 10 * FULL_RELOAD_MS;
  const plan = (o) => nextStatsRead({ hasData: true, fullAt: now - 1000, now, ...o });
  assert.equal(plan({ hasData: false }), 'full');
  assert.equal(plan({}), 'changes');
  assert.equal(plan({ fullAt: now - 60 * 60 * 1000 }), 'changes', 'an open tab no longer reads everyone each hour');
  assert.equal(plan({ fullAt: now - FULL_RELOAD_MS }), 'full');
  assert.equal(plan({ noIndex: true }), 'wait');
  assert.equal(plan({ noIndex: true, fullAt: now - NO_INDEX_RELOAD_MS }), 'full');
});

test('the server\'s count finds a deleted or missing client, and a count that failed proves nothing', () => {
  const now = 10 * FULL_RELOAD_MS;
  const check = (o) => checkCount({ held: 10, count: 10, fullAt: now - 1000, now, ...o });
  assert.equal(check({}), 'ok');
  assert.equal(check({ count: null }), 'ok');
  assert.equal(check({ count: 9, fresh: true }), 'full');
  assert.equal(check({ count: 9 }), 'ok', 'not on every tick');
  assert.equal(check({ count: 9, fullAt: now - RECOUNT_GAP_MS }), 'full');
});

test('the last sync is used only while it is under a day old and readable', () => {
  const now = 10 * FULL_RELOAD_MS;
  const text = (o) => JSON.stringify({ since: now - 5000, fullAt: now - 9000, ...o });
  assert.deepEqual(parseSync(text({}), now), { since: now - 5000, fullAt: now - 9000 });
  for (const bad of [null, 'x', text({ fullAt: now - FULL_RELOAD_MS }), text({ fullAt: now + 1 }), text({ since: 0 })]) assert.equal(parseSync(bad, now), null);
});
