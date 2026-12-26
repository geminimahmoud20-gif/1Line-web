import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SOHAG_AREAS } from '../../src/utils/areasData.js';
import { swapArea } from '../../src/utils/areaLookup.js';
import { requestOf, missingInRequest, requestAreaText } from '../../src/utils/buyerRequest.js';
import { scoreForBuyer, findMatchingClientsForProperty } from '../../src/utils/matchingEngine.js';
import { explainGap } from '../../src/utils/matchGap.js';

const AREAS = [{ id: 'all', name_ar: 'كل المناطق' }, { id: 'new_sohag', name_ar: 'سوهاج الجديدة' }, { id: 'area_1', name_ar: 'ش الجمهورية' }];
const unit = (id, price, extra = {}) => ({ id, title_ar: `شقة ${id}`, type: 'apartment', areaKey: 'new_sohag', price, size: 110, bedrooms: 3, status: 'published', ...extra });
const flat = unit('p1', 1_250_000);
const lead = (matchAnswers, extra = {}) => ({ id: 'l1', name: 'عميل', type: 'buyer', details: matchAnswers ? { matchAnswers: { kind: 'residential', payment: 'cash', budget: '1500000', advisor: true, ...matchAnswers } } : {}, ...extra });
const score = (l, p = flat) => scoreForBuyer(p, l, AREAS)?.score ?? null;

test('a deleted area is «not known», not «nowhere»: listings still match and the request reads incomplete', () => {
  const gone = lead({ areas: ['old'] });
  const r = requestOf(gone, AREAS);
  assert.deepEqual([r.answers.areas, r.removedAreas], [[], ['old']]);
  assert.deepEqual(missingInRequest(r.answers), ['المنطقة']);
  assert.ok(score(gone) >= 70 && score(gone) < 100);
  assert.equal(requestAreaText(r, AREAS), 'اتشالت من القايمة');
  // the areas that are still there keep deciding
  assert.deepEqual(requestOf(lead({ areas: ['old', 'area_1'] }), AREAS).answers.areas, ['area_1']);
  assert.equal(score(lead({ areas: ['old', 'area_1'] })), null);
});

test('before the CRM list has loaded no area is called deleted', () => {
  const r = requestOf(lead({ areas: ['area_1'] }), DEFAULT_SOHAG_AREAS);
  assert.deepEqual([r.answers.areas, r.removedAreas], [['area_1'], []]);
});

test('«أي منطقة» is an answer: the old area on the card does not come back over it', () => {
  const any = lead({ areas: [], anyArea: true }, { area: 'area_1' });
  const r = requestOf(any, AREAS);
  assert.deepEqual([r.answers.areas, r.answers.anyArea, missingInRequest(r.answers)], [[], true, []]);
  assert.equal(score(any), 100);
  assert.equal(requestAreaText(r, AREAS), 'أي منطقة');
  assert.equal(requestOf(lead({ areas: ['area_1'], anyArea: true }), AREAS).answers.anyArea, false);
});

test('«سوهاج» or no area at all is not a place that excludes everything', () => {
  for (const area of ['سوهاج', 'undefined', undefined]) {
    const l = lead({ areas: [] }, { area });
    assert.deepEqual(requestOf(l, AREAS).removedAreas, []);
    assert.ok(score(l) >= 70, String(area));
  }
});

test('installments with only a total budget: the plan total has to fit it', () => {
  const plan = unit('p2', 2_600_000, { paymentType: 'installment', downPayment: 1_300_000, installmentAmount: 72_223, installmentMonths: 18, installmentEvery: 1 });
  const l = (budget) => lead({ areas: ['new_sohag'], payment: 'installments', budget });
  assert.equal(score(l('1000000'), plan), null);
  assert.ok(score(l('2700000'), plan) >= 90);
});

test('why there are none: the closest price and how far it is over', () => {
  const g = explainGap({ request: requestOf(lead({ areas: ['new_sohag'], budget: '1000000' }), AREAS), listings: [unit('p3', 2_000_000), unit('p4', 1_400_000), flat], areas: AREAS });
  assert.match(g.reasons[0], /1,250,000 ج\.م، أعلى من ميزانيته بـ25%/);
  assert.deepEqual(g.nearest.map((n) => n.property.id), ['p1', 'p4']); // 2,000,000 is twice his budget: not «close»
  assert.match(g.nearest[0].why, /25%/);
});

test('why there are none: other areas, set-aside listings, no such kind, nothing loaded', () => {
  const req = (m) => requestOf(lead(m), AREAS);
  const other = explainGap({ request: req({ areas: ['area_1'] }), listings: [flat], areas: AREAS });
  assert.match(other.reasons[0], /عقار واحد على قد ميزانيته، بس في منطقة تانية: سوهاج الجديدة/);
  const aside = explainGap({ request: req({ areas: ['new_sohag'] }), listings: [flat], areas: AREAS, dismissed: ['p1'] });
  assert.match(aside.reasons.join(), /مش مناسب/);
  assert.equal(aside.nearest.length, 0);
  assert.match(explainGap({ request: req({ kind: 'villa' }), listings: [flat], areas: AREAS }).reasons[0], /مفيش «فيلا أو بيت» منشور/);
  assert.equal(explainGap({ request: req({}), listings: [], areas: AREAS }).loaded, false);
});

test('why there are none on installments: the down payment gap in pounds, and cash-only listings', () => {
  const plan = unit('p2', 2_600_000, { paymentType: 'installment', downPayment: 1_300_000, installmentAmount: 25_000, installmentMonths: 52, installmentEvery: 1 });
  const request = requestOf(lead({ areas: ['new_sohag'], payment: 'installments', budget: '', down: '500000', monthly: '25000' }), AREAS);
  const g = explainGap({ request, listings: [flat, plan], areas: AREAS });
  assert.match(g.reasons[0], /المقدم 1,300,000 ج\.م، أعلى من اللي معاه بـ800,000/);
  assert.match(explainGap({ request, listings: [flat], areas: AREAS }).nearest[0].why, /كاش بس/);
});

test('deleting an area swaps it inside the client\'s list without repeats', () => {
  assert.deepEqual(swapArea(['old', 'b', 'c'], 'old', 'b'), ['b', 'c']);
});

test('a buyer who wants Cairo or a place we typed is not offered Sohag, and his wish is kept', () => {
  for (const [area, name] of [['cairo_zayed', 'الشيخ زايد'], ['مدينة ناصر', 'مدينة ناصر']]) {
    const l = lead(null, { area, propertyType: 'apartment', budget: 1_500_000, phone: '01012345678', status: 'new' });
    const r = requestOf(l, AREAS);
    assert.deepEqual([r.removedAreas, r.answers.areas.length], [[], 1]);
    assert.equal(score(l), null);
    assert.equal(findMatchingClientsForProperty(flat, [l], [], AREAS).length, 0);
    assert.equal(requestAreaText(r, AREAS), name);
    assert.match(explainGap({ request: r, listings: [flat], areas: AREAS }).reasons[0], new RegExp(`طالب ${name}، ومفيش عقارات عندنا هناك`));
  }
});
