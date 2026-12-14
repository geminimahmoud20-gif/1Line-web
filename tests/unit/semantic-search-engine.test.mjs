import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeArabicText, searchPropertiesSemantic } from '../../src/utils/semanticSearchEngine.js';

test('normalizeArabicText unifies the common Arabic spelling variants', () => {
  assert.equal(normalizeArabicText('مدرسة'), normalizeArabicText('مدرسه'));
  assert.equal(normalizeArabicText('أحمد'), normalizeArabicText('احمد'));
  assert.equal(normalizeArabicText('على'), normalizeArabicText('علي'));
});

test('keyword search matches a title spelled with a different variant than the query', () => {
  const properties = [
    { id: 'p1', title_ar: 'شقة قريبة من مدرسة النيل', price: 1000000 },
    { id: 'p2', title_ar: 'شقة في منطقة تانية خالص', price: 1000000 }
  ];
  // Query spelled with ه، the title with ة — must still match (this was broken: the haystack
  // was only .toLowerCase()'d, never run through normalizeArabicText like the query terms were)
  const results = searchPropertiesSemantic(properties, 'مدرسه');
  assert.ok(results.some((p) => p.id === 'p1'), 'the ة/ه spelling variant should still match');
});

test('the no-match fallback also normalizes, not just the scored path', () => {
  // A query with no recognized area/type/price tag and no keyword overlap under the scored path
  // falls back to a plain substring search — it must normalize there too.
  const properties = [{ id: 'p1', title_ar: 'كافيه حديث', price: 500000 }];
  const results = searchPropertiesSemantic(properties, 'كافيه');
  assert.ok(results.some((p) => p.id === 'p1'));
});
