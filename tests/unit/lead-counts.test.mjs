import test from 'node:test';
import assert from 'node:assert/strict';
import { bucketOfLead, bucketsFrom, moveBuckets, totalsOf, parseSaved } from '../../src/utils/leadCounts.js';

const T = Date.parse('2026-12-25T10:00:00Z');
const old = (id, o = {}) => ({ id, createdAt: { seconds: T / 1000 - 900 }, ...o });
const base = () => bucketsFrom({ all: 220, archived: 20, sides: { lost: { all: 18, archived: 2 }, closed: { all: 10, archived: 0 }, inactive: { all: 6, archived: 1 } } });

test('each client is counted once, and one with no stage is an active one', () => {
  assert.deepEqual(base(), { archived: 20, lost: 16, closed: 10, inactive: 5, active: 169 });
  assert.deepEqual(totalsOf(base()), { open: 184, lost: 16, won: 10, inactive: 5, archived: 20 });
  assert.equal(bucketOfLead({}), 'active');
  assert.equal(bucketOfLead({ status: 'lost', isArchived: true }), 'archived');
  assert.equal(totalsOf(null), null);
});

test('what changes on screen moves the total without a new count', () => {
  const seen = new Map();
  let b = moveBuckets(base(), seen, [old('a'), old('b', { status: 'closed' })], T);
  assert.deepEqual(b, base()); // already in the server's count
  b = moveBuckets(b, seen, [old('a', { status: 'lost' }), old('b', { status: 'closed' })], T);
  assert.deepEqual(totalsOf(b), { open: 183, lost: 17, won: 10, inactive: 5, archived: 20 });
  b = moveBuckets(b, seen, [{ id: 'n', createdAt: new Date(T + 1000).toISOString() }], T); // a new client pushes two out of the window
  assert.equal(totalsOf(b).open, 184);
  b = moveBuckets(b, seen, [old('z'), old('y', { isArchived: true })], T); // «حمّل أقدم»
  assert.equal(totalsOf(b).open, 184);
  b = moveBuckets(b, seen, [{ id: 'n', createdAt: new Date(T + 1000).toISOString(), isArchived: true }], T);
  assert.deepEqual([totalsOf(b).open, totalsOf(b).archived], [183, 21]);
});

test('the count kept on the device comes back as it was; anything else is ignored', () => {
  const buckets = base();
  assert.deepEqual(parseSaved(JSON.stringify({ buckets, countedAt: T })), { buckets, countedAt: T });
  // Opened later: a client added since the count is on top of it, the older loaded ones are already in it
  const { buckets: kept, countedAt } = parseSaved(JSON.stringify({ buckets, countedAt: T }));
  const later = moveBuckets(kept, new Map(), [old('a'), { id: 'b', createdAt: { seconds: T / 1000 + 60 } }], countedAt);
  assert.equal(totalsOf(later).open, 185);
  for (const bad of [null, '', '{', '{}', JSON.stringify({ buckets }), JSON.stringify({ buckets: { ...buckets, active: 'x' }, countedAt: T })]) assert.equal(parseSaved(bad), null);
});
