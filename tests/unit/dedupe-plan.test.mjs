import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planDuplicateMerges, pickKeeper, requestLine, foldIncomingLead } from '../../src/utils/dedupePlan.js';

const L = (id, o = {}) => ({ id, name: 'محب عادل', phone: '01228919435', status: 'new', createdAt: `2026-11-1${id.slice(-1)}T10:00:00Z`, type: 'buyer', ...o });

test('two open requests with the same phone become one plan; the owned one stays', () => {
  const plans = planDuplicateMerges([L('a1'), L('a2', { ownerUid: 'u', ownerName: 'محمود' })]);
  assert.equal(plans.length, 1);
  assert.equal(plans[0].keep.id, 'a2');
  assert.deepEqual(plans[0].others.map((o) => o.id), ['a1']);
  assert.equal(plans[0].archive.isArchived, true);
  assert.equal(plans[0].archive.mergedInto, 'a2');
  assert.equal(plans[0].merged.requestCount, 2);
  assert.ok(plans[0].merged.activityLogs.some((l) => l.requestId === 'a1' && /طلب سابق/.test(l.action)));
});

test('without owners the oldest stays, and the furthest stage wins over age', () => {
  assert.equal(pickKeeper([L('a3'), L('a1')]).id, 'a1');
  assert.equal(pickKeeper([L('a1'), L('a2', { status: 'negotiating' })]).id, 'a2');
});

test('closed, lost, archived and already-merged requests are left alone', () => {
  assert.equal(planDuplicateMerges([L('a1'), L('a2', { status: 'closed' })]).length, 0);
  assert.equal(planDuplicateMerges([L('a1'), L('a2', { status: 'lost' })]).length, 0);
  assert.equal(planDuplicateMerges([L('a1'), L('a2', { isArchived: true })]).length, 0);
  assert.equal(planDuplicateMerges([L('a1'), L('a2', { mergedInto: 'a1' })]).length, 0);
});

test('a broker\'s own deals never merge, even with the same phone — several open at once is normal for him', () => {
  assert.equal(planDuplicateMerges([L('a1', { brokerId: 'B1' }), L('a2', { brokerId: 'B1' })]).length, 0);
  // Only one side flagged still blocks the merge: his number must never fold into a client's file either
  assert.equal(planDuplicateMerges([L('a1', { brokerId: 'B1' }), L('a2')]).length, 0);
});

test('different phones are different clients; three forms make one plan', () => {
  assert.equal(planDuplicateMerges([L('a1'), L('a2', { phone: '01000000001' })]).length, 0);
  const p = planDuplicateMerges([L('a1'), L('a2'), L('a3')]);
  assert.equal(p.length, 1);
  assert.equal(p[0].others.length, 2);
  assert.equal(p[0].merged.requestCount, 3);
});

test('a phone typed two ways is still the same person', () => {
  assert.equal(planDuplicateMerges([L('a1'), L('a2', { phone: '+201228919435' })]).length, 1);
});

test('the history line says when and what', () => {
  assert.match(requestLine(L('a1')), /2026-11-11/);
  assert.match(requestLine(L('a1')), /شراء/);
});

test('foldIncomingLead: a new request from a known, open phone folds into the existing file', () => {
  const previous = L('a1', { status: 'site_visit', assignedTo: 'agent_east' });
  const incoming = L('a2', { status: 'new' });
  const fold = foldIncomingLead(previous, incoming);
  assert.ok(fold);
  assert.equal(fold.lead.id, 'a1');
  assert.equal(fold.lead.status, 'site_visit'); // the further-along stage is kept, not reset to new
  assert.equal(fold.lead.requestCount, 2);
  assert.equal(fold.archivedOtherId, null); // nothing else needs archiving: a2 was never saved
  assert.ok(fold.lead.activityLogs.some((l) => l.requestId === 'a2'));
});

test('foldIncomingLead: nothing to fold with no previous lead, or a closed/lost/unresponsive one', () => {
  assert.equal(foldIncomingLead(null, L('a1')), null);
  assert.equal(foldIncomingLead(L('a1', { status: 'closed' }), L('a2')), null);
  assert.equal(foldIncomingLead(L('a1', { status: 'lost' }), L('a2')), null);
  assert.equal(foldIncomingLead(L('a1', { status: 'inactive' }), L('a2')), null);
});

test('foldIncomingLead: when the incoming request outranks the old one, it becomes the kept file', () => {
  // The old lead has no owner and is still at "new"; the incoming one already has an owner
  const previous = L('a1', { status: 'new' });
  const incoming = L('a2', { status: 'new', ownerUid: 'u', ownerName: 'محمود' });
  const fold = foldIncomingLead(previous, incoming);
  assert.equal(fold.lead.id, 'a2');
  assert.equal(fold.archivedOtherId, 'a1'); // the caller must archive a1's own existing document
});
