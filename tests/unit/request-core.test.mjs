import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeRequest } from '../../api/_request-core.js';
import { requestDocId } from '../../src/utils/requestId.js';

const swap = { name: 'منى السيد', phone: '+201097531864', offerType: 'apartment', offerGovernorate: 'sohag', offerSize: 120, offerValue: 2000000, wantType: 'villa', diffMode: 'pay', diffAmount: 0, submittedAt: '2026-12-25T10:00:00.000Z' };
const video = { name: 'منى السيد', phone: '+966512345678', country: 'السعودية', coverage: ['inside'], vip: true };
const buyer = { clientName: 'منى السيد', phone: '01097531864', text_ar: 'شقة في سوهاج الجديدة', budget: 2000000, urgency: 'high' };

test('each request is stored at its first stage with the phone kept apart', () => {
  for (const [kind, input, status] of [['trade_ins', swap, 'new'], ['remote_inspections', video, 'new'], ['demands', buyer, 'pending']]) {
    const r = sanitizeRequest(kind, input);
    assert.equal(r.ok, true, `${kind} ${r.error}`);
    assert.equal(r.record.status, status);
    assert.equal(r.record.phone, undefined);
    assert.equal(r.contact.phone, input.phone);
  }
  assert.equal(sanitizeRequest('demands', buyer).record.name, 'منى السيد');
});

test('a visitor cannot publish, approve or hand out a request, or add fields of their own', () => {
  const d = sanitizeRequest('demands', { ...buyer, status: 'published', approvedAt: 'x', assignedTo: 'Sales Team A', ownerUid: 'u' }).record;
  assert.equal(d.status, 'pending');
  for (const k of ['approvedAt', 'assignedTo', 'ownerUid']) assert.equal(k in d, false, k);
  assert.equal('evil' in sanitizeRequest('trade_ins', { ...swap, evil: 1 }).record, false);
});

test('what is missing or too big is refused', () => {
  assert.equal(sanitizeRequest('leads', swap).ok, false);
  assert.equal(sanitizeRequest('trade_ins', { ...swap, phone: '' }).error, 'bad-phone');
  assert.equal(sanitizeRequest('trade_ins', { ...swap, diffMode: 'x' }).error, 'bad-fields');
  assert.equal(sanitizeRequest('remote_inspections', { ...video, coverage: [] }).error, 'bad-fields');
  assert.equal(sanitizeRequest('demands', { ...buyer, text_ar: 'x'.repeat(30000) }).error, 'too-large');
});

test('the same request has one id, and two people in the same moment have two', async () => {
  const lead = { id: 'lead-1766650000000', phone: '+201097531864', type: 'booking' };
  const a = await requestDocId(lead);
  assert.match(a, /^[0-9a-f]{20}$/);
  assert.equal(await requestDocId({ ...lead, phone: '01097531864', syncedFromOfflineQueue: true }), a);
  assert.notEqual(await requestDocId({ ...lead, phone: '01097531865' }), a);
  assert.notEqual(await requestDocId({ ...lead, type: 'account_registration' }), a);
  assert.equal(await requestDocId({ phone: '01097531864' }), '');
});
