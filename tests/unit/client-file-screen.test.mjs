import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isSellerLead, leadBudget } from '../../src/utils/crmLeadViews.js';

const read = (f) => readFileSync(new URL(`../../src/components/crm/${f}`, import.meta.url), 'utf8');

test('a buyer who gave a type and a size is not an owner', () => {
  const buyer = { type: 'buyer', budget: '3.5 مليون', details: { propertyType: 'apartment', size: 160 } };
  assert.equal(isSellerLead(buyer), false);
  assert.equal(leadBudget(buyer), 3500000);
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
