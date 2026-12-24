import test from 'node:test';
import assert from 'node:assert/strict';
import { indexAccounts, accountStatus, buildAccountRows, withMoreLeads, filterAccountRows } from '../../src/utils/platformAccounts.js';
import { isAccountLead, leadShowsAccount, buildMergedLead } from '../../src/utils/crmLeadViews.js';
import { clientFileSummary } from '../../src/utils/clientFile.js';

const acc = (o = {}) => ({ id: 'client_1', name: 'منى سيد', whatsapp: '+201001234567', phone: '+201001234567', verifiedAt: '2026-12-01T10:00:00Z', createdAt: '2026-12-20T10:00:00Z', ...o });
const lead = (id, o = {}) => ({ id, name: 'منى', phone: '01001234567', status: 'new', type: 'buyer', source: 'website', createdAt: '2026-12-05T10:00:00Z', ...o });
const signup = (id, o = {}) => lead(id, { type: 'account', source: 'تسجيل حساب بالموقع', createdAt: '2026-12-01T10:00:00Z', ...o });

test('a number matches in every format it is written, Egyptian or not', () => {
  const index = indexAccounts([acc(), acc({ whatsapp: '+966501234567', phone: '+966501234567' })]);
  for (const phone of ['01001234567', '+201001234567', '201001234567', '00201001234567', '٠١٠٠١٢٣٤٥٦٧', '+966501234567', '966 50 123 4567']) {
    assert.equal(accountStatus({ phone }, index), 'yes', phone);
  }
  assert.equal(accountStatus({ phone: '', whatsapp: '01001234567' }, index), 'yes');
  assert.equal(accountStatus({ phone: '01111111111' }, index), 'no');
});

test('«no» is only said when the whole list was read', () => {
  assert.equal(accountStatus({ phone: '01111111111' }, null), 'unknown');
  assert.equal(accountStatus({ phone: '01111111111' }, indexAccounts([]), { complete: false }), 'unknown');
  assert.equal(accountStatus({ phone: '' }, indexAccounts([])), 'unknown');
  // the CRM's own record is enough for «yes» without the list
  assert.equal(accountStatus({ hasAccount: true }, null), 'yes');
  assert.equal(accountStatus(signup('l1'), null), 'yes');
});

test('a sign-up that sent a request is a request, and still shows its account', () => {
  for (const type of ['viewing_request', 'price_offer', 'reservation_request', 'buyer']) {
    const l = signup('l1', { type });
    assert.equal(isAccountLead(l), false, type);
    assert.equal(leadShowsAccount(l), true, type);
  }
  // «تسجيل» alone is not an account
  assert.equal(leadShowsAccount(lead('l2', { source: 'تسجيل طلب' })), false);
});

test('merging a sign-up with a request keeps the request type and the account', () => {
  const m = buildMergedLead(signup('l1'), [lead('l2', { type: 'viewing_request' })]);
  assert.equal(m.type, 'viewing_request');
  assert.equal(m.hasAccount, true);
  assert.equal(buildMergedLead(lead('a'), [lead('b')]).hasAccount, undefined);
  assert.equal(clientFileSummary(lead('a', { hasAccount: true }), []).hasAccount, true);
});

test('one row per person: requests without the sign-up, the registration date, the open file', () => {
  const [r, ...rest] = buildAccountRows({
    accounts: [acc()],
    leads: [signup('l1'), lead('l2'), lead('l3', { type: 'price_offer', createdAt: '2026-12-10T10:00:00Z' }), lead('other', { phone: '01111111111' })],
    demands: [{ id: 'd1', phone: '+201001234567', createdAt: '2026-12-06T10:00:00Z', text_ar: 'شقة' }],
    downloads: [{ id: 'x', clientPhone: '+201001234567', kind: 'property_brochure', itemTitle: 'شقة الشهيد', createdAt: '2026-12-11T10:00:00Z' }]
  });
  assert.equal(rest.length, 0);
  assert.equal(r.requests, 2);
  assert.equal(r.demands.length, 1);
  assert.equal(r.registeredAt, Date.parse('2026-12-01T10:00:00Z')); // not the later day it was copied to the server
  assert.equal(r.primary.id, 'l3');
  assert.deepEqual(r.events.map((e) => e.kind), ['download', 'request', 'demand', 'request', 'signup']);
});

test('merged records are counted once', () => {
  const kept = signup('l1', { type: 'buyer', hasAccount: true, requestCount: 2, mergedFrom: ['l2'] });
  const child = lead('l2', { isArchived: true, mergedInto: 'l1' });
  const [r] = buildAccountRows({ leads: [kept, child] });
  assert.equal(r.requests, 1);
  assert.equal(r.primary.id, 'l1');
  assert.equal(r.events.filter((e) => e.kind === 'request').length, 1);
  // the archived form alone (its file is not loaded yet) still counts
  assert.equal(buildAccountRows({ accounts: [acc()], leads: [child] })[0].requests, 1);
});

test('an account the server never got is listed from the CRM; an account with no file too', () => {
  assert.equal(buildAccountRows({ leads: [signup('l1')] }).length, 1);
  const [r] = buildAccountRows({ accounts: [acc()] });
  assert.equal(r.primary, null);
  assert.equal(r.requests, 0);
  const full = withMoreLeads(r, [lead('old', { createdAt: '2025-01-01T10:00:00Z' })]);
  assert.equal(full.requests, 1);
  assert.equal(full.primary.id, 'old');
  assert.equal(withMoreLeads(full, [lead('old')]), full);
});

test('views and search', () => {
  const rows = buildAccountRows({ accounts: [acc(), acc({ id: 'c2', name: 'أحمد', phone: '+201222222222', whatsapp: '+201222222222' })], leads: [lead('l1')] });
  const ids = (o) => filterAccountRows(rows, { now: Date.parse('2026-12-07T10:00:00Z'), ...o }).map((r) => r.name);
  assert.deepEqual(ids({ view: 'requests' }), ['منى سيد']);
  assert.deepEqual(ids({ view: 'idle' }), ['أحمد']);
  assert.deepEqual(ids({ view: 'no_file' }), ['أحمد']);
  assert.deepEqual(ids({ query: 'احمد' }), ['أحمد']);
  assert.deepEqual(ids({ query: '01001234' }), ['منى سيد']);
  assert.equal(ids({}).length, 2);
});
