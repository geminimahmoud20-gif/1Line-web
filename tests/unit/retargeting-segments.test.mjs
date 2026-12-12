import { test } from 'node:test';
import assert from 'node:assert/strict';
import { segmentLeads, inCooldown, daysSinceRetargeted, RETARGETING_COOLDOWN_DAYS } from '../../src/utils/retargetingSegments.js';

const NOW = Date.parse('2026-12-01T12:00:00Z');
const daysAgo = (n) => new Date(NOW - n * 86400000).toISOString();

test('owners and brokers never appear in the buyer-facing segments', () => {
  const leads = [
    { id: 'owner1', type: 'seller', budget: 5000000, status: 'new' },
    { id: 'broker1', type: 'broker', budget: 1000000, status: 'new' },
    { id: 'buyer1', type: 'buyer', budget: 5000000, status: 'new' }
  ];
  const seg = segmentLeads(leads, { now: NOW });
  assert.deepEqual(seg.vip_cash.map((l) => l.id), ['buyer1']);
  assert.deepEqual(seg.installment, []);
});

test('an investor is kept out of the broker bucket (a broker is a channel, not an investor)', () => {
  const leads = [
    { id: 'inv1', type: 'investor', status: 'new' },
    { id: 'broker1', type: 'broker', status: 'new' }
  ];
  const seg = segmentLeads(leads, { now: NOW });
  assert.deepEqual(seg.investors.map((l) => l.id), ['inv1']);
});

test('a lead deep in a live deal or already closed is off-limits for every buyer segment', () => {
  const leads = [
    { id: 'negotiating', type: 'buyer', budget: 5000000, status: 'negotiating' },
    { id: 'closing', type: 'buyer', budget: 5000000, status: 'closing' },
    { id: 'closed', type: 'buyer', budget: 5000000, status: 'closed' },
    { id: 'archived', type: 'buyer', budget: 5000000, status: 'new', isArchived: true },
    { id: 'open', type: 'buyer', budget: 5000000, status: 'new' }
  ];
  const seg = segmentLeads(leads, { now: NOW });
  assert.deepEqual(seg.vip_cash.map((l) => l.id), ['open']);
});

test('dormant: a lead simply at "contacted" does not qualify just for being contacted', () => {
  const leads = [
    // Actively worked right now — must not show up as "cold"
    { id: 'active', type: 'buyer', status: 'contacted', lastActivityAt: daysAgo(1) },
    // Contacted, but gone quiet for over a month
    { id: 'gone-quiet', type: 'buyer', status: 'contacted', lastActivityAt: daysAgo(40) },
    // Explicitly marked lost/unresponsive, even if recently touched
    { id: 'lost', type: 'buyer', status: 'lost', lastActivityAt: daysAgo(1) }
  ];
  const seg = segmentLeads(leads, { now: NOW });
  assert.deepEqual(seg.dormant.map((l) => l.id).sort(), ['gone-quiet', 'lost']);
});

test('dormant: a lead with no recorded activity at all is not wrongly treated as freshly new', () => {
  // No lastActivityAt/updatedAt/createdAt/timestamp at all used to default to epoch 0 — "30+ days old"
  // by accident. It should still land in dormant (nothing says otherwise), just for the right reason.
  const leads = [{ id: 'no-dates', type: 'buyer', status: 'new' }];
  const seg = segmentLeads(leads, { now: NOW });
  assert.deepEqual(seg.dormant.map((l) => l.id), ['no-dates']);
});

test('cooldown: a lead messaged recently cannot be targeted again until it elapses', () => {
  const justMessaged = { id: 'a', lastRetargeted: daysAgo(1) };
  const longAgo = { id: 'b', lastRetargeted: daysAgo(RETARGETING_COOLDOWN_DAYS + 1) };
  const neverMessaged = { id: 'c' };
  assert.equal(inCooldown(justMessaged, NOW), true);
  assert.equal(inCooldown(longAgo, NOW), false);
  assert.equal(inCooldown(neverMessaged, NOW), false);
  assert.equal(daysSinceRetargeted(justMessaged, NOW), 1);
  assert.equal(daysSinceRetargeted(neverMessaged, NOW), null);
});
