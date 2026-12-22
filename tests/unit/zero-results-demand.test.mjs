import test from 'node:test';
import assert from 'node:assert/strict';
import { buildZeroResultsDemandLead } from '../../src/utils/zeroResultsDemand.js';

test('builds a saveable lead even with no search context', () => {
  const lead = buildZeroResultsDemandLead({ phone: '201012345678', note: '', searchContext: null, isAr: true });
  assert.equal(lead.phone, '201012345678');
  assert.equal(lead.whatsapp, '201012345678');
  assert.equal(lead.type, 'custom_demand');
  assert.ok(lead.name);
  assert.ok(lead.createdAt);
  assert.equal(lead.propertyType, undefined);
  assert.equal(lead.area, undefined);
});

test('carries the active search filters so the demand counts toward an area\'s gap', () => {
  const lead = buildZeroResultsDemandLead({
    phone: '201099998888',
    note: 'شقة بإطلالة نيلية',
    searchContext: { type: 'apartment', area: 'kawthar', minPrice: 2000000, maxPrice: 4000000, bedrooms: '3', paymentPlan: 'installments' },
    isAr: true
  });
  assert.equal(lead.propertyType, 'apartment');
  assert.equal(lead.area, 'kawthar');
  assert.equal(lead.details.minPrice, 2000000);
  assert.equal(lead.details.maxPrice, 4000000);
  assert.equal(lead.details.bedrooms, '3');
  assert.equal(lead.details.paymentPlan, 'installments');
  assert.equal(lead.details.note, 'شقة بإطلالة نيلية');
  assert.match(lead.notes, /شقة بإطلالة نيلية/);
});

test('"all" filter values are not carried as real criteria', () => {
  const lead = buildZeroResultsDemandLead({
    phone: '201000000000',
    note: '',
    searchContext: { type: 'all', area: 'all', bedrooms: 'all', paymentPlan: 'all' },
    isAr: true
  });
  assert.equal(lead.propertyType, undefined);
  assert.equal(lead.area, undefined);
  assert.equal(lead.details.bedrooms, undefined);
  assert.equal(lead.details.paymentPlan, undefined);
});
