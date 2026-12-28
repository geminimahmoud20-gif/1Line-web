import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buyerMessages, buyerMessageFor } from '../../src/utils/buyerMessages.js';

test('buyer messages are about buying, never about selling', () => {
  const lead = { name: 'سامي', budget: '2,500,000' };
  const all = buyerMessages(lead, { areaName: 'سوهاج الجديدة', propTypeName: 'شقة' });
  assert.deepEqual(all.map((m) => m.id), ['intro', 'shortlist', 'viewing', 'negotiate', 'financing', 'closing', 'thanks', 'followup', 'checkin', 'reengage']);
  for (const m of all) {
    assert.ok(m.msg.includes('سامي'), m.id);
  }
  assert.match(all[0].msg, /2,500,000 ج\.م/);
});

test('no budget means no «بميزانية»', () => {
  const m = buyerMessages({ name: 'ك' })[0].msg;
  assert.ok(!m.includes('بميزانية'));
});

test('the default message follows the stage of the deal', () => {
  const at = (status) => buyerMessageFor({ name: 'س', status }).id;
  assert.equal(at('new'), 'intro');
  assert.equal(at('contacted'), 'shortlist');
  assert.equal(at('site_visit'), 'viewing');
  assert.equal(at('negotiating'), 'negotiate');
  assert.equal(at('closing'), 'closing');
  assert.equal(at('closed'), 'thanks');
});

test('a lead gone quiet (lost / inactive / no status) is written to again, not a mid-deal message', () => {
  assert.equal(buyerMessageFor({ name: 'س', status: 'lost' }).id, 'reengage');
  assert.equal(buyerMessageFor({ name: 'س', status: 'inactive' }).id, 'reengage');
});

test('a sign-up with no request is welcomed, and is never told about a request they did not make', () => {
  const lead = { name: 'منى حسن', type: 'account', status: 'new', notes: 'سجّل حساب عميل على الموقع.' };
  const all = buyerMessages(lead);
  assert.deepEqual(all.map((m) => m.id), ['welcome', 'wish', 'discover', 'followup', 'checkin']);
  assert.equal(buyerMessageFor(lead).id, 'welcome');
  assert.match(buyerMessageFor(lead).msg, /يا منى/);
  for (const m of all) assert.ok(!m.msg.includes('طلبك'), m.id);
});

test('one who signed up to talk, one who asked about a unit, no answer, and a quiet week each get their own', () => {
  const now = Date.parse('2026-12-28T10:00:00Z');
  const at = (lead) => buyerMessageFor(lead, {}, now);
  const wish = at({ type: 'account', status: 'new', notes: 'كان عايز يكلمنا واتساب عن «شقة الكوثر». عنده حساب على الموقع.' });
  assert.equal(wish.id, 'wish');
  assert.match(wish.msg, /«شقة الكوثر»/);
  assert.equal(at({ status: 'new', propertyTitle: 'محل شارع 15' }).id, 'unit');
  assert.equal(at({ status: 'contacted', outcomes: [{ id: 'no_answer', at: '2026-12-27T10:00:00Z' }] }).id, 'followup');
  assert.equal(at({ status: 'contacted', lastContactedAt: '2026-12-10T10:00:00Z' }).id, 'checkin');
  assert.equal(at({ status: 'contacted', lastContactedAt: '2026-12-27T10:00:00Z' }).id, 'shortlist');
});

test('the sender signs with an Arabic name, never a login taken from an e-mail', () => {
  assert.match(buyerMessages({ name: 'عبد الرحمن علي', type: 'account' }, { agentName: 'سارة' })[0].msg, /يا عبد الرحمن.*[\s\S]*أنا سارة من فريق 1Line/);
  assert.ok(!buyerMessages({ type: 'account' }, { agentName: 'sara.team22' })[0].msg.includes('sara'));
});

test('titles stay with their name, and a placeholder is not a name', () => {
  const hello = (name) => buyerMessages({ name })[0].msg.split('،')[0].replace(' 🌿', '');
  assert.match(hello('د. محمود الباز'), /يا د\. محمود/);
  assert.match(hello('الحاج محمد علي'), /يا الحاج محمد/);
  assert.match(hello('م/ أحمد'), /يا م\/ أحمد/);
  assert.match(hello('عميل واتساب'), /^أهلاً بحضرتك$/);
});

test('a viewing ahead is confirmed; a client who wrote back is not treated as silent', () => {
  const now = Date.parse('2026-12-28T10:00:00Z');
  const at = (lead) => buyerMessageFor(lead, {}, now).id;
  assert.equal(at({ type: 'viewing_request', status: 'new', details: { visitDate: '2026-12-30' } }), 'confirm');
  assert.equal(at({ type: 'viewing_request', status: 'negotiating' }), 'negotiate');
  assert.equal(at({ status: 'contacted', outcomes: [{ id: 'no_answer', at: '2026-12-26T10:00:00Z' }], lastWhatsAppAt: '2026-12-27T10:00:00Z' }), 'shortlist');
  assert.equal(at({ type: 'account', status: 'new', lastWhatsAppAt: '2026-12-27T10:00:00Z' }), 'wish');
  assert.match(buyerMessageFor({ type: 'investor', status: 'new' }, {}, now).msg, /عائد إيجار/);
});
