import { test } from 'node:test';
import assert from 'node:assert/strict';
import { awaitingReplyMs, firstContactPatch, buildMergedLead, filterLeads } from '../../src/utils/crmLeadViews.js';
import { attentionOf } from '../../src/utils/dealSignals.js';
import { mergeFields } from '../../api/_merge-core.js';
import { phoneVariants } from '../../api/_assign-core.js';

const now = Date.parse('2026-12-25T12:00:00.000Z');
const ago = (h) => new Date(now - h * 3600000).toISOString();
const client = (over = {}) => ({ id: 'a', status: 'contacted', createdAt: ago(200), firstContactedAt: ago(100), lastContactedAt: ago(50), ...over });

test('a client who wrote after the last contact is waiting, until someone contacts them or logs a result', () => {
  const wrote = client({ lastWhatsAppAt: ago(2) });
  assert.equal(awaitingReplyMs(wrote, now), 2 * 3600000);
  assert.equal(awaitingReplyMs(client({ lastWhatsAppAt: ago(60) }), now), 0);
  assert.equal(awaitingReplyMs({ ...wrote, lastContactedAt: ago(1) }, now), 0);
  assert.equal(awaitingReplyMs({ ...wrote, outcomes: [{ id: 'answered', at: ago(1) }] }, now), 0);
  assert.equal(awaitingReplyMs({ ...wrote, isArchived: true }, now), 0);
  assert.equal(awaitingReplyMs(client(), now), 0);
});

test('a brand-new client is counted once, as waiting for the first reply', () => {
  assert.equal(awaitingReplyMs({ id: 'n', status: 'new', createdAt: ago(1), lastWhatsAppAt: ago(1) }, now), 0);
});

test('opening WhatsApp records the contact again only when an answer is owed', () => {
  assert.equal(firstContactPatch(client()), null);
  assert.ok(firstContactPatch(client({ lastWhatsAppAt: new Date().toISOString() })).lastContactedAt);
});

test('it comes before a missed follow-up in what needs a person, and the filter lists it', () => {
  const wrote = client({ lastWhatsAppAt: ago(2), lastActivityAt: ago(2), nextFollowUpAt: ago(72) });
  assert.equal(attentionOf(wrote, { now }).id, 'client_wrote');
  assert.deepEqual(filterLeads([wrote, client({ id: 'b' })], { leadFilter: 'replied', now, activeRole: 'super_admin' }).map((l) => l.id), ['a']);
});

test('merged records keep the last message and the total', () => {
  const m = buildMergedLead(client({ whatsappMessages: 2, lastWhatsAppAt: ago(9), lastWhatsAppMessage: 'قديم' }), [client({ id: 'b', whatsappMessages: 3, lastWhatsAppAt: ago(1), lastWhatsAppMessage: 'جديد' })]);
  assert.equal(m.whatsappMessages, 5);
  assert.equal(m.lastWhatsAppMessage, 'جديد');
  const s = mergeFields({ id: 'p', data: client() }, client({ whatsappMessages: 1, lastWhatsAppAt: ago(1), lastWhatsAppMessage: 'x' }), 'i').primary;
  assert.equal(s.whatsappMessages, 1);
  assert.equal(s.lastWhatsAppAt, ago(1));
});

test('a client abroad is found whichever way the number was typed', () => {
  assert.ok(phoneVariants('+966501234567').includes('00966501234567'));
  assert.ok(phoneVariants('00966501234567').includes('+966501234567'));
  assert.deepEqual(phoneVariants('+201012345678'), ['+201012345678', '201012345678', '01012345678', '1012345678']);
});
