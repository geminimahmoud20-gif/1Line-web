import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buyerMessages, buyerMessageFor } from '../../src/utils/buyerMessages.js';

test('buyer messages are about buying, never about selling', () => {
  const lead = { name: 'سامي', budget: '2,500,000' };
  const all = buyerMessages(lead, { areaName: 'سوهاج الجديدة', propTypeName: 'شقة' });
  assert.deepEqual(all.map((m) => m.id), ['intro', 'shortlist', 'viewing', 'financing', 'negotiate', 'closing', 'thanks', 'followup']);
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

test('a lead gone quiet (lost / inactive / no status) gets a follow-up, not a mid-deal message', () => {
  assert.equal(buyerMessageFor({ name: 'س', status: 'lost' }).id, 'followup');
  assert.equal(buyerMessageFor({ name: 'س', status: 'inactive' }).id, 'followup');
});
