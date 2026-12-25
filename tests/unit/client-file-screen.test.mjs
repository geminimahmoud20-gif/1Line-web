import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isSellerLead, leadBudget, parseMoney } from '../../src/utils/crmLeadViews.js';
import { validateStageTransition } from '../../src/services/stateMachineEngine.js';

const read = (f) => readFileSync(new URL(`../../src/components/crm/${f}`, import.meta.url), 'utf8');

test('a buyer who gave a type and a size is not an owner', () => {
  const buyer = { type: 'buyer', budget: '3.5 مليون', details: { propertyType: 'apartment', size: 160 } };
  assert.equal(isSellerLead(buyer), false);
  assert.equal(leadBudget(buyer), 3500000);
});

test('money written in millions comes out whole: a fraction left over became a giant number when saved', () => {
  assert.deepEqual(['4.1 مليون', '8.2M', '2.05 مليون', '٤٫١ مليون', '1.1 ألف'].map(parseMoney), [4100000, 8200000, 2050000, 4100000, 1100]);
  for (const f of ['lead-profile/LeadDrawerOverview.jsx', 'StageDeliverableModal.jsx']) {
    assert.doesNotMatch(read(f), /Number\(String\((inlinePriceInput|offerAmount|executedPrice)\)\.replace/, f);
  }
});

test('the client file asks the one shared rule who is an owner, and never reads money by its digits', () => {
  const work = read('lead-profile/LeadDrawerOverview.jsx');
  assert.match(work, /const isSeller = isSellerLead\(lead \|\| \{\}\);/);
  for (const f of ['lead-profile/LeadDrawerOverview.jsx', 'lead-profile/CustomerOverviewTab.jsx']) {
    assert.doesNotMatch(read(f), /budget[^\n]*replace\(\/\[\^0-9/, f);
  }
  assert.doesNotMatch(read('StageDeliverableModal.jsx'), /propertyPrice[^\n]*replace\(/);
});

test('the details form hides the numbers the way the rest of the file does, and logs opening them', () => {
  const form = read('lead-profile/CustomerOverviewTab.jsx');
  for (const f of ['phone', 'whatsapp', 'altPhone']) assert.ok(form.includes(`value={phoneValue(formData.${f})}`), f);
  assert.match(form, /masked && !isEditing \? maskDigits\(v\)/);
  assert.match(form, /auditPhoneReveal\(lead\?\.id, 'details'\)/);
});

test('a big deal written in words still waits for the founder', () => {
  const buyer = { type: 'buyer', status: 'site_visit', budget: '7.5 مليون', siteVisitReport: { completed: true }, details: { budget: '' } };
  assert.equal(validateStageTransition(buyer, 'negotiating', { userRole: 'sales_agent' }).deliverableKey, 'founder_high_value_approval');
  assert.equal(validateStageTransition({ ...buyer, budget: '3.5 مليون' }, 'negotiating', { userRole: 'sales_agent' }).allowed, true);
});

test('closing asks for the offer first and then the contract and the price, never one instead of the other', () => {
  const at = { type: 'buyer', status: 'negotiating', budget: 4100000 };
  assert.equal(validateStageTransition(at, 'closed', { userRole: 'super_admin' }).deliverableKey, 'gate2_and_written_offer');
  const offered = { ...at, gate2Passed: true, writtenOffer: { amount: 4100000 } };
  assert.equal(validateStageTransition(offered, 'closed', { userRole: 'super_admin' }).deliverableKey, 'gate3_and_executed_price');
  assert.equal(validateStageTransition({ ...offered, gate3Passed: true, executedPrice: 4100000 }, 'closed', { userRole: 'super_admin' }).allowed, true);
});
