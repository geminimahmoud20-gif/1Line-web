import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizePublicLead, verifyTurnstile, LEAD_LIMITS } from '../../api/_lead-core.js';

const good = { name: 'أحمد علي', phone: '01001234567', type: 'buyer', notes: 'عايز شقة', details: { area: 'x', phone: '010' } };

test('a normal request keeps its fields and splits the contact off', () => {
  const r = sanitizePublicLead(good);
  assert.equal(r.ok, true);
  assert.deepEqual(r.contact, { phone: '01001234567' });
  assert.equal(r.lead.phone, undefined);
  assert.deepEqual(r.lead.details, { area: 'x' }, 'a phone copied into details is dropped');
  assert.equal(r.lead.type, 'buyer');
});

test('staff-only and server fields are stripped, not trusted', () => {
  const r = sanitizePublicLead({ ...good, id: 'x', ownerUid: 'u', createdAt: 1, isAdmin: true, role: 'admin', outcomes: [1], 'a/b': 1 });
  assert.equal(r.ok, true);
  for (const k of ['id', 'ownerUid', 'createdAt', 'isAdmin', 'role', 'outcomes', 'a/b']) assert.equal(k in r.lead, false, k);
});

test('rejects a bad name, no phone, a long note, an oversize body', () => {
  assert.equal(sanitizePublicLead({ ...good, name: 'أ' }).error, 'bad-name');
  assert.equal(sanitizePublicLead({ ...good, name: 'x'.repeat(101) }).error, 'bad-name');
  assert.equal(sanitizePublicLead({ name: 'محمد', notes: 'x' }).error, 'bad-phone');
  assert.equal(sanitizePublicLead({ ...good, phone: '123' }).error, 'bad-phone');
  assert.equal(sanitizePublicLead({ ...good, notes: 'x'.repeat(LEAD_LIMITS.textMax + 1) }).error, 'bad-text');
  assert.equal(sanitizePublicLead({ ...good, details: { blob: 'x'.repeat(LEAD_LIMITS.jsonMax) } }).error, 'too-large');
  assert.equal(sanitizePublicLead(null).error, 'bad-lead');
  assert.equal(sanitizePublicLead([]).error, 'bad-lead');
});

test('a gibberish name or an obviously fake phone is rejected even posted straight to the endpoint', () => {
  assert.equal(sanitizePublicLead({ ...good, name: 'Hujzzj hdjdi' }).error, 'bad-name');
  assert.equal(sanitizePublicLead({ ...good, phone: '01010101100' }).error, 'bad-phone');
  assert.equal(sanitizePublicLead({ name: 'عبدالرحمن خالد', whatsapp: '+96550101778' }).ok, true);
});

test('a name with any Latin letter is rejected even posted straight to the endpoint (customer-facing forms are Arabic-only)', () => {
  assert.equal(sanitizePublicLead({ ...good, name: 'Ahmed Ali' }).error, 'bad-name');
  assert.equal(sanitizePublicLead({ ...good, name: 'Abdelrahman Khaled' }).error, 'bad-name');
  assert.equal(sanitizePublicLead({ ...good, name: 'أحمد Ali' }).error, 'bad-name');
});

test('a budget below the team\'s floor is rejected even posted straight to the endpoint', () => {
  // installments: down >= 250,000, monthly >= 25,000 (and a multiple of it)
  assert.equal(sanitizePublicLead({ ...good, details: { ...good.details, down: '200000', monthly: '10000' } }).error, 'bad-budget');
  assert.equal(sanitizePublicLead({ ...good, details: { ...good.details, down: '250000', monthly: '25000' } }).ok, true);
  // cash: budget >= 1,000,000, in 100,000 increments
  assert.equal(sanitizePublicLead({ ...good, budget: '500000', details: { ...good.details, payment: 'cash' } }).error, 'bad-budget');
  assert.equal(sanitizePublicLead({ ...good, budget: '1000000', details: { ...good.details, payment: 'cash' } }).ok, true);
  // a form that carries no budget fields at all (e.g. a referral) is unaffected
  assert.equal(sanitizePublicLead(good).ok, true);
});

test('a WhatsApp number alone is enough; a bad email is dropped not fatal', () => {
  const r = sanitizePublicLead({ name: 'سارة', whatsapp: '+20 100 123 4567', email: 'not-an-email' });
  assert.equal(r.ok, true);
  assert.equal(r.contact.email, undefined);
  assert.equal(r.contact.whatsapp, '+20 100 123 4567');
});

const fakeFetch = (body, ok = true) => async () => ({ ok, json: async () => body });

test('Turnstile: no secret passes; with a secret the token must verify', async () => {
  assert.deepEqual(await verifyTurnstile({ secret: '', token: '' }), { ok: true, skipped: true });
  assert.equal((await verifyTurnstile({ secret: 's', token: '' }, fakeFetch({ success: true }))).error, 'captcha');
  assert.equal((await verifyTurnstile({ secret: 's', token: 't' }, fakeFetch({ success: true }))).ok, true);
  assert.equal((await verifyTurnstile({ secret: 's', token: 't' }, fakeFetch({ success: false }))).error, 'captcha');
  assert.equal((await verifyTurnstile({ secret: 's', token: 't' }, fakeFetch({}, false))).error, 'captcha-unavailable');
  assert.equal((await verifyTurnstile({ secret: 's', token: 't' }, async () => { throw new Error('net'); })).error, 'captcha-unavailable');
});

test('the team is the server\'s to choose: a desk or a routing reason from the form is dropped', () => {
  const r = sanitizePublicLead({ ...good, assignedTo: 'Dr. Mahmoud Elbaz', activities: [{ action: 'AUTO_ROUTED' }], routingReason_ar: 'x', autoAssigned: true });
  for (const k of ['assignedTo', 'activities', 'routingReason_ar', 'autoAssigned']) assert.equal(k in r.lead, false, k);
});
