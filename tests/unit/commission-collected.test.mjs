import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPayment, collectionOf, collectionSummary, cairoDay, livePayments } from '../../src/utils/commissionCollected.js';
import { dealValue, leadCommission } from '../../src/utils/commission.js';

const now = Date.parse('2026-12-25T09:00:00Z');
const lead = { id: 'c1', name: 'خالد', type: 'buyer', status: 'closed', budget: 4100000, executedPrice: 3900000, assignedTo: 'Sales Team A', ownerUid: 'u1', ownerName: 'سارة' };
const actor = { uid: 'fin', name: 'المحاسب' };
const pay = (o = {}) => buildPayment({ lead, amount: '20,000', method: 'cash', paidAt: '2026-12-24', actor, ...o }, now);

test("a won deal's commission is on the contract's price, an open one's on what is known so far", () => {
  assert.equal(dealValue(lead), 3900000);
  assert.equal(leadCommission(lead).commission, 58500);
  assert.equal(dealValue({ ...lead, dealValue: 5000000 }), 3900000);
  assert.equal(dealValue({ ...lead, status: 'negotiating' }), 4100000);
  assert.equal(dealValue({ status: 'closed', budget: 1000000 }), 1000000);
});

test('a payment needs an amount, a day that has come, and a method', () => {
  assert.equal(pay().record.amount, 20000);
  for (const bad of [{ amount: '' }, { amount: '0' }, { amount: 2e9 }, { paidAt: '' }, { paidAt: '2026-12-26' }, { method: 'x' }, { actor: {} }, { lead: {} }]) assert.ok(pay(bad).error, JSON.stringify(bad));
  assert.equal(pay({ amount: '1.1 ألف' }).record.amount, 1100);
  // 23:30 UTC on the 24th is already the 25th in Cairo
  assert.equal(cairoDay(Date.parse('2026-12-24T23:30:00Z')), '2026-12-25');
});

test('due, collected and remaining; nothing recorded is not the same as nothing paid', () => {
  const p1 = { ...pay().record, id: 'p1' };
  const p2 = { ...pay({ amount: 38500, paidAt: '2026-11-30' }).record, id: 'p2' };
  assert.deepEqual((({ due, collected, remaining, status }) => ({ due, collected, remaining, status }))(collectionOf(lead, [])), { due: 58500, collected: 0, remaining: 58500, status: 'none' });
  assert.equal(collectionOf(lead, [p1]).remaining, 38500);
  assert.equal(collectionOf(lead, [p1, p2]).status, 'full');
  assert.equal(collectionOf(lead, [p1, { ...p2, voidedAt: 1 }]).collected, 20000);
  assert.equal(collectionOf(lead, [{ ...p1, leadId: 'other' }]).status, 'none');
  const other = { id: 'c2', status: 'closed', budget: 1000000 };
  const s = collectionSummary([lead, other, { ...other, id: 'c3', isArchived: true }], [p1, p2], { now });
  assert.deepEqual([s.due, s.collected, s.thisMonth, s.remaining, s.unrecorded], [73500, 58500, 20000, 0, 1]);
});

test('handing the client over later does not move what was already collected', () => {
  const p1 = { ...pay().record, id: 'p1' };
  const moved = { ...lead, assignedTo: 'Sales Team B', ownerUid: 'u2' };
  const s = collectionSummary([moved], [p1], { now });
  assert.equal(s.byDesk.get('Sales Team A'), 20000);
  assert.equal(s.byDesk.get('Sales Team B'), undefined);
});

test('a reservation receipt is not commission', () => {
  assert.equal(livePayments([{ leadId: 'c1', amount: 50000 }, { type: 'reservation', leadId: 'c1', amount: 50000 }]).length, 0);
});

test('a payment follows the client when their duplicate file is merged away', () => {
  const p1 = { ...pay().record, id: 'p1' }; // recorded on c1
  const kept = { ...lead, id: 'keep', mergedFrom: ['c1'] };
  assert.equal(collectionOf(kept, [p1]).collected, 20000);
  const s = collectionSummary([kept, { ...lead, isArchived: true, mergedInto: 'keep' }], [p1], { now });
  assert.deepEqual([s.due, s.collected, s.remaining, s.unrecorded], [58500, 20000, 38500, 0]);
});
