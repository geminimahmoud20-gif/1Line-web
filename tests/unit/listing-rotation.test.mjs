import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ROTATION_HOURS,
  rotationBucket,
  rotateListings,
  pickRotatedHomepageProperties
} from '../../src/utils/listingRotation.js';

const HOUR = 60 * 60 * 1000;
const makeList = (n) => Array.from({ length: n }, (_, i) => ({ id: `prop-${i + 1}`, title: `Unit ${i + 1}` }));

test('same rotation window produces identical order and never mutates input', () => {
  const list = makeList(12);
  const before = list.map((p) => p.id);
  const t0 = Date.parse('2026-12-30T00:10:00Z');
  const t1 = t0 + 2 * HOUR;
  assert.equal(rotationBucket(t0), rotationBucket(t1));
  const a = rotateListings(list, t0).map((p) => p.id);
  const b = rotateListings(list, t1).map((p) => p.id);
  assert.deepEqual(a, b);
  assert.deepEqual(list.map((p) => p.id), before);
});

test('advancing past the rotation window changes the listing order', () => {
  const list = makeList(12);
  const t0 = Date.parse('2026-12-30T00:00:00Z');
  const orders = new Set();
  for (let w = 0; w < 6; w += 1) {
    const t = t0 + w * DEFAULT_ROTATION_HOURS * HOUR;
    orders.add(rotateListings(list, t).map((p) => p.id).join(','));
  }
  assert.ok(orders.size >= 4, `expected diverse orders across 6 windows, got ${orders.size}`);
});

test('pickRotatedHomepageProperties keeps featured first, skips homeExcluded, and rotates auto pool', () => {
  const all = makeList(18).map((p, i) => (i === 17 ? { ...p, homeExcluded: true } : p));
  const featured = [all[0], all[1]];
  const featuredIds = new Set(featured.map((p) => p.id));
  const seenAuto = new Set();
  const t0 = Date.parse('2026-12-30T00:00:00Z');
  for (let w = 0; w < 10; w += 1) {
    const picked = pickRotatedHomepageProperties(all, {
      featuredList: featured,
      limit: 6,
      now: t0 + w * DEFAULT_ROTATION_HOURS * HOUR
    });
    assert.equal(picked.length, 6);
    assert.ok(featuredIds.has(picked[0].id) && featuredIds.has(picked[1].id));
    assert.ok(picked.every((p) => p.id !== 'prop-18'));
    picked.slice(2).forEach((p) => seenAuto.add(p.id));
  }
  assert.ok(seenAuto.size > 6, `expected rotation across more than 6 auto listings, got ${seenAuto.size}`);
});
