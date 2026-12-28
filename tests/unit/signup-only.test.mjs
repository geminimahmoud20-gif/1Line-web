import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSignupOnly, isUnassigned, waitingMs, filterLeads, computeDashboardMetrics } from '../../src/utils/crmLeadViews.js';
import { eligible, needsReassign } from '../../api/_assign-core.js';
import { leadsNeedingCadence } from '../../src/utils/followUpCadence.js';
import { mergeFields } from '../../api/_merge-core.js';

const now = Date.now();
const at = (min) => new Date(now - min * 60000).toISOString();
const signup = (o = {}) => ({ id: 'a1', name: 'يوسف محمد', type: 'account', status: 'new', phone: '01023861259', createdAt: at(5), notes: 'سجّل حساب عميل على الموقع (المفضلة والمقارنات).', ...o });

test('a bare sign-up is not a client: no list, no salesperson, no timer, no task', () => {
  const s = signup();
  assert.equal(isSignupOnly(s), true);
  assert.equal(isUnassigned(s), false);
  assert.equal(waitingMs(s, now), 0);
  assert.equal(eligible(s, now), false);
  assert.equal(needsReassign({ ...s, autoAssigned: true, ownerUid: 'u', assignedAt: at(600) }, now), false);
  assert.deepEqual(leadsNeedingCadence([{ ...s, ownerUid: 'u' }], [], 'u', now), []);
  assert.equal(computeDashboardMetrics([s], [], { now }).openCount, 0);
  assert.deepEqual(filterLeads([s], { leadFilter: 'all' }), []);
  assert.equal(filterLeads([s], { leadFilter: 'account' }).length, 1, 'the accounts view still lists it');
  assert.equal(filterLeads([s], { leadFilter: 'all', searchQuery: '01023861259' }).length, 1, 'a search finds it');
});

test('asking to call or message, or anything after, makes them a client', () => {
  for (const o of [
    { notes: 'كان عايز يتصل بينا. سجّل حساب عميل على الموقع.' },
    { notes: 'كان عايز يكلمنا واتساب عن «شقة». سجّل حساب.' },
    { lastWhatsAppAt: at(1) }, { lastContactedAt: at(1) }, { requestCount: 2 }, { status: 'contacted' },
    { activityLogs: [{ agent: 'سارة', action: 'ملاحظة' }] }, { type: 'buyer' }
  ]) assert.equal(isSignupOnly(signup(o)), false, JSON.stringify(o));
  assert.equal(isSignupOnly(signup({ activityLogs: [{ agent: 'النظام', kind: 'assign' }] })), true);
});

test('a request sent later turns an old account into a client that gets a salesperson', () => {
  const old = signup({ createdAt: at(3 * 24 * 60) });
  const request = { type: 'buyer', status: 'new', createdAt: at(1), details: { area: 'new_sohag' } };
  const merged = { ...old, ...mergeFields({ id: 'a1', data: old }, request, 'r1', at(1)).primary };
  assert.equal(isSignupOnly(merged), false);
  assert.equal(eligible(merged, now), true);
});

test('a WhatsApp message from an old bare account makes them a client who gets a salesperson', () => {
  const wrote = signup({ createdAt: at(9 * 24 * 60), lastWhatsAppAt: at(1) });
  assert.equal(isSignupOnly(wrote), false);
  assert.equal(eligible(wrote, now), true);
});

test('calling later, from an account that was already open, joins the file and brings it back', () => {
  const old = signup({ createdAt: at(3 * 24 * 60) });
  const wish = { type: 'account', status: 'new', createdAt: at(1), notes: 'كان عايز يتصل بينا. عنده حساب على الموقع.' };
  assert.equal(isSignupOnly(wish), false);
  const merged = { ...old, ...mergeFields({ id: 'a1', data: old }, wish, 'r2', at(1)).primary };
  assert.equal(isSignupOnly(merged), false);
  assert.equal(eligible(merged, now), true);
});

test('registering again keeps an account an account; asking to talk or a request does not', () => {
  const primary = { id: 'a', data: { type: 'account', status: 'new', notes: 'سجّل حساب' } };
  const again = mergeFields(primary, { type: 'account', status: 'new', notes: 'سجّل حساب' }, 'b').primary;
  assert.equal(again.requestCount, undefined);
  assert.equal(isSignupOnly({ ...primary.data, ...again }), true);
  for (const incoming of [{ type: 'account', status: 'new', notes: 'كان عايز يتصل بينا' }, { type: 'buyer', status: 'new' }]) {
    const next = mergeFields(primary, incoming, 'c').primary;
    assert.equal(next.requestCount, 2);
    assert.equal(isSignupOnly({ ...primary.data, ...next }), false);
  }
});
