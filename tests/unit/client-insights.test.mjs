import test from 'node:test';
import assert from 'node:assert/strict';
import { clientInsights } from '../../src/utils/clientInsights.js';
import { personActivity } from '../../src/utils/platformAccounts.js';

const view = (id, propertyId, price, o = {}) => ({ id, eventType: 'property_view', timestamp: '2026-12-01T10:00:00Z', metadata: { propertyId, title: `عقار ${propertyId}`, price }, ...o });
const lead = (o = {}) => ({ id: 'l1', phone: '01001234567', type: 'buyer', budget: '2000000', createdAt: '2026-12-02T10:00:00Z', ...o });

test('the listings a client keeps opening, saved ones first, each step counted once', () => {
  const journey = [view('e1', 'a', 2000000), view('e2', 'a', 2000000), view('e3', 'b', 4000000), view('e4', 'b', 0, { eventType: 'favorite_added' })];
  const a = lead({ digitalJourney: journey });
  const again = lead({ id: 'l2', digitalJourney: journey });
  const r = clientInsights(a, { leads: [a, again] }, [{ id: 'a', title_ar: 'شقة الشهيد', price: 2200000 }]);
  assert.deepEqual(r.viewed.map((v) => [v.id, v.views, v.saved, v.price]), [['b', 1, true, 4000000], ['a', 2, false, 2200000]]);
  assert.equal(r.viewed[1].title, 'شقة الشهيد');
  assert.equal(r.favorites, 1);
  assert.equal(r.gapPct, 55); // (3.1m - 2m) / 2m
});

test('no budget gap when it cannot be said', () => {
  const two = [view('1', 'a', 3000000), view('2', 'b', 3000000)];
  const gap = (o) => { const l = lead(o); return clientInsights(l, { leads: [l] }).gapPct; };
  assert.equal(gap({ digitalJourney: two }), 50);
  assert.equal(gap({ digitalJourney: two, budget: '' }), null);
  assert.equal(gap({ digitalJourney: two.slice(0, 1) }), null);
  assert.equal(gap({ digitalJourney: two, budget: '2900000' }), null);
  assert.equal(gap({ digitalJourney: two, type: 'seller', askingPrice: 9000000 }), null);
  assert.equal(gap({}), null);
});

test('a file gathers the person’s other requests; a hidden number still shows its own', () => {
  const others = [lead(), lead({ id: 'l2', phone: '+201001234567', type: 'price_offer' }), lead({ id: 'x', phone: '01111111111' })];
  assert.equal(personActivity(lead(), { leads: others }).requests, 2);
  const masked = lead({ phone: '010****67' });
  const r = personActivity(masked, { leads: [masked, ...others.slice(1)] });
  assert.equal(r.requests || r.leads.length, 1);
  assert.equal(r.events.length, 1);
});
