// A client's budget as people read it. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { formatBudget } from '../../src/utils/crmLabels.js';

test('a plain number gets separators and the currency', () => {
  assert.equal(formatBudget(1300000), '1,300,000 ج.م');
  assert.equal(formatBudget('2,500,000 ج.م'), '2,500,000 ج.م');
  assert.equal(formatBudget('٣٥٠٠٠٠٠'), '3,500,000 ج.م');
  assert.equal(formatBudget(1300000, false), '1,300,000 EGP');
});

test('words and ranges are never turned into another amount', () => {
  for (const v of ['3.5 مليون', '2-3 مليون', '1.5M', 'أقل من 2 مليون']) assert.equal(formatBudget(v), v);
  assert.equal(formatBudget(''), '');
  assert.equal(formatBudget(null), '');
});
