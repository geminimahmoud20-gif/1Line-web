import test from 'node:test';
import assert from 'node:assert/strict';
import { findMatchingClientsForProperty, scoreForBuyer, MATCH_THRESHOLD } from '../../src/utils/matchingEngine.js';

const apartment = { id: 'p1', type: 'apartment', areaKey: 'new_sohag', price: 2000000 };
let n = 0;
const buyer = (details, extra = {}) => ({ id: `l${++n}`, name: `عميل ${n}`, status: 'new', type: 'buyer', phone: `0100000${String(n).padStart(4, '0')}`, details, ...extra });
const ids = (list) => list.map((m) => m.id);

test('the kind is compared by market class, so «residential» from the website fits an apartment', () => {
  const fromForm = buyer({ propertyType: 'residential', area: 'new_sohag', budget: 2000000 });
  const wrongKind = buyer({ propertyType: 'commercial', area: 'new_sohag', budget: 2000000 });
  const out = findMatchingClientsForProperty(apartment, [fromForm, wrongKind]);
  assert.deepEqual(ids(out), [fromForm.id]);
  assert.equal(out[0].score, 100);
});

test('a unit has to fit the budget: far above is dropped, a little above is shown lower, below is fine', () => {
  const room = buyer({ propertyType: 'apartment', area: 'new_sohag', budget: 1600000 });   // unit is 25% above
  const stretch = buyer({ propertyType: 'apartment', area: 'new_sohag', budget: 1800000 }); // 11% above
  const inside = buyer({ propertyType: 'apartment', area: 'new_sohag', budget: 2500000 });
  const rich = buyer({ propertyType: 'apartment', area: 'new_sohag', budget: 6000000 });
  const out = findMatchingClientsForProperty(apartment, [room, stretch, inside, rich]);
  assert.ok(!ids(out).includes(room.id));
  const score = (b) => out.find((m) => m.id === b.id).score;
  assert.equal(score(inside), 100);
  assert.ok(score(stretch) < score(inside));
  assert.ok(score(rich) < score(inside) && score(rich) >= MATCH_THRESHOLD);
});

test('a budget written in words or Arabic digits is read', () => {
  const words = buyer({ propertyType: 'apartment', area: 'new_sohag' }, { budget: '2 مليون' });
  const arabic = buyer({ propertyType: 'apartment', area: 'new_sohag', budget: '٢٠٠٠٠٠٠' });
  const tooLow = buyer({ propertyType: 'apartment', area: 'new_sohag', budget: '1 مليون' });
  const out = findMatchingClientsForProperty(apartment, [words, arabic, tooLow]);
  assert.deepEqual(ids(out).sort(), [words.id, arabic.id].sort());
  assert.ok(out.every((m) => m.score === 100));
});

test('the area counts, and a buyer with no area is open to any', () => {
  const elsewhere = buyer({ propertyType: 'apartment', area: 'akhmeem', budget: 2000000 });
  const open = buyer({ propertyType: 'apartment', budget: 2000000 });
  const out = findMatchingClientsForProperty(apartment, [elsewhere, open]);
  assert.deepEqual(ids(out), [open.id]);
});

test('lead.type is the kind of request, never the kind of property', () => {
  const l = buyer({ area: 'new_sohag', budget: 2000000 }, { type: 'buyer' });
  assert.equal(scoreForBuyer(apartment, l).score, 80);
  const out = findMatchingClientsForProperty(apartment, [l]);
  assert.equal(out.length, 1); // unknown kind is neutral, not a mismatch
  assert.equal(out[0].score, 80);
});

test('closed, lost, archived and seller leads are left out; so is anyone without a number', () => {
  const base = { propertyType: 'apartment', area: 'new_sohag', budget: 2000000 };
  const out = findMatchingClientsForProperty(apartment, [
    buyer(base, { status: 'closed' }), buyer(base, { status: 'lost' }), buyer(base, { isArchived: true }),
    buyer(base, { type: 'seller' }), buyer(base, { phone: '', whatsapp: '' })
  ]);
  assert.equal(out.length, 0);
});

test('the same person registered twice (lead and request) appears once with the best score', () => {
  const lead = buyer({ propertyType: 'apartment', area: 'new_sohag', budget: 2500000 }, { phone: '01011112222' });
  const demand = { id: 'd1', status: 'published', type: 'apartment', area: 'new_sohag', budget: 1900000, phone: '01011112222', clientName: 'نفس العميل' };
  const out = findMatchingClientsForProperty(apartment, [lead], [demand]);
  assert.equal(out.length, 1);
  assert.equal(out[0].score, 100);
});

test('results are best first', () => {
  const best = buyer({ propertyType: 'apartment', area: 'new_sohag', budget: 2200000 });
  const lower = buyer({ propertyType: 'apartment', area: 'new_sohag', budget: 1800000 });
  const out = findMatchingClientsForProperty(apartment, [lower, best]);
  assert.deepEqual(ids(out), [best.id, lower.id]);
});

// ── Buyers who answered «رشح لي عقاري»: their real answers are used ──
const answered = (matchAnswers, extra = {}) => buyer({ matchAnswers }, extra);
const flat = { id: 'p9', type: 'apartment', areaKey: 'new_sohag', price: 2000000, size: 120, bedrooms: 3, status: 'published' };

test('a buyer\'s answers drive the match: size, area and budget must fit', () => {
  const fits = answered({ kind: 'residential', areas: ['new_sohag'], payment: 'cash', budget: '2200000', minSize: '100' });
  const tooSmall = answered({ kind: 'residential', areas: ['new_sohag'], payment: 'cash', budget: '2200000', minSize: '200' });
  const overBudget = answered({ kind: 'residential', areas: ['new_sohag'], payment: 'cash', budget: '1000000' });
  const elsewhere = answered({ kind: 'residential', areas: ['akhmeem'], payment: 'cash', budget: '2200000' });
  const wrongKind = answered({ kind: 'commercial', areas: ['new_sohag'], payment: 'cash', budget: '2200000' });
  const out = findMatchingClientsForProperty(flat, [fits, tooSmall, overBudget, elsewhere, wrongKind]);
  assert.deepEqual(ids(out), [fits.id]);
  assert.ok(out[0].score >= MATCH_THRESHOLD);
});

test('an installment buyer is matched against the unit\'s plan, not left without a budget', () => {
  const withPlan = { ...flat, id: 'p10', paymentType: 'installment', downPayment: 200000, monthlyInstallment: 20000, installmentMonths: 90, installmentTotal: 2000000, installmentAmount: 20000, installmentEvery: 1 };
  const ok = answered({ kind: 'residential', areas: ['new_sohag'], payment: 'installments', down: '300000', monthly: '25000' });
  const broke = answered({ kind: 'residential', areas: ['new_sohag'], payment: 'installments', down: '20000', monthly: '2000' });
  const out = findMatchingClientsForProperty(withPlan, [ok, broke]);
  assert.ok(ids(out).includes(ok.id));
  assert.ok(!ids(out).includes(broke.id));
});

test('leads without answers still use the plain matching', () => {
  const plain = buyer({ propertyType: 'apartment', area: 'new_sohag', budget: 2000000 });
  assert.deepEqual(ids(findMatchingClientsForProperty(flat, [plain])), [plain.id]);
});

test('a unit far below the buyer’s budget is not a match (a typo in the budget must not match everything)', () => {
  const typo = buyer({ propertyType: 'apartment', area: 'new_sohag', budget: 50_000_000 }); // 25× the unit
  assert.ok(scoreForBuyer(apartment, typo).score < MATCH_THRESHOLD);
  assert.deepEqual(ids(findMatchingClientsForProperty(apartment, [typo])), []);
});

test('the screen gets one row per buyer with the best listings, and never a sold, sample or unpriced one', async () => {
  const { matchBuyersToProperties } = await import('../../src/utils/matchingEngine.js');
  const mk = (id, extra = {}) => ({ id, type: 'apartment', areaKey: 'new_sohag', price: 2_000_000, size: 120, status: 'published', ...extra });
  const props = [mk('a'), mk('b', { price: 2_400_000 }), mk('c', { price: 2_100_000 }), mk('d', { price: 2_050_000 }), mk('sold', { status: 'sold' }), mk('demo', { isDemo: true }), mk('free', { price: 0 })];
  const one = buyer({ propertyType: 'apartment', area: 'new_sohag', budget: 2_500_000 });
  const twin = buyer({ propertyType: 'apartment', area: 'new_sohag', budget: 2_500_000 }, { phone: one.phone }); // the same person again
  const closed = buyer({ propertyType: 'apartment', area: 'new_sohag', budget: 2_500_000 }, { status: 'closed' });
  const rows = matchBuyersToProperties([one, twin, closed], props);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].total, 4);
  assert.equal(rows[0].items.length, 3);
  assert.ok(rows[0].items.every((i) => !['sold', 'demo', 'free'].includes(i.property.id)));
  assert.ok(rows[0].items[0].score >= rows[0].items[2].score);
});

test('matchBuyersToProperties populates row.lead when a client has both a lead and a higher-scoring demand', async () => {
  const { matchBuyersToProperties } = await import('../../src/utils/matchingEngine.js');
  const prop = { id: 'p_lead', type: 'apartment', areaKey: 'new_sohag', price: 2_000_000, size: 120, status: 'published' };
  const clientLead = buyer({ propertyType: 'apartment', area: 'new_sohag', budget: 1_900_000 }, { phone: '01099887766' });
  const demand = { id: 'd_high', name: clientLead.name, phone: '01099887766', propertyType: 'apartment', area: 'new_sohag', budget: 2_000_000, size: 120, status: 'active' };
  const rows = matchBuyersToProperties([clientLead], [prop], [demand]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].lead?.id, clientLead.id);
});

test('requestOf and scoreForBuyer read propertyPrice fallback when budget is omitted', async () => {
  const { requestOf } = await import('../../src/utils/buyerRequest.js');
  const viewingLead = buyer({ propertyType: 'apartment', area: 'new_sohag', propertyPrice: 2_000_000 });
  const req = requestOf(viewingLead);
  assert.equal(req.answers.budget, '2000000');
  const res = scoreForBuyer(apartment, viewingLead);
  assert.ok(res.score >= MATCH_THRESHOLD);
});

test('deduplicates a client when phone and whatsapp differ across lead and demand, and when Arabic digits are used', async () => {
  const { matchBuyersToProperties } = await import('../../src/utils/matchingEngine.js');
  const prop = { id: 'p_dup', type: 'apartment', areaKey: 'new_sohag', price: 2_000_000, size: 120, status: 'published' };
  const lead = buyer({ propertyType: 'apartment', area: 'new_sohag', budget: 2_000_000 }, { phone: '٠١٠١١١١٢٢٢٢', whatsapp: '' });
  const demand = { id: 'd_dup', status: 'published', type: 'apartment', area: 'new_sohag', budget: 2_000_000, phone: '01011112222', whatsapp: '01122223333', clientName: 'نفس الشخص' };
  const rows = matchBuyersToProperties([lead], [prop], { demands: [demand] });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].lead?.id, lead.id);
});

test('masked phone numbers do not falsely collide into a single buyer', async () => {
  const { matchBuyersToProperties } = await import('../../src/utils/matchingEngine.js');
  const prop = { id: 'p_mask', type: 'apartment', areaKey: 'new_sohag', price: 2_000_000, size: 120, status: 'published' };
  const b1 = buyer({ propertyType: 'apartment', area: 'new_sohag', budget: 2_000_000 }, { phone: '010****1234', whatsapp: '' });
  const b2 = buyer({ propertyType: 'apartment', area: 'new_sohag', budget: 2_000_000 }, { phone: '010****1234', whatsapp: '' });
  const rows = matchBuyersToProperties([b1, b2], [prop]);
  assert.equal(rows.length, 2);
});

test('a buyer without any budget flags missing budget and reason clearly', () => {
  const noBudget = buyer({ propertyType: 'apartment', area: 'new_sohag' });
  const res = scoreForBuyer(apartment, noBudget);
  assert.ok(res.missing.includes('الميزانية'));
  assert.ok(res.reasons.some((r) => r.includes('الميزانية غير محددة')));
});

test('matchAlerts respects rejectedOptions and dislikedDeveloperIds', async () => {
  const { matchAlerts } = await import('../../src/utils/matchAlerts.js');
  const listing1 = { id: 'l_rej', type: 'apartment', areaKey: 'new_sohag', price: 2_000_000, status: 'published', developerId: 'dev_ok' };
  const listing2 = { id: 'l_dev', type: 'apartment', areaKey: 'new_sohag', price: 2_000_000, status: 'published', developerId: 'dev_bad' };
  const lead = buyer(
    { propertyType: 'apartment', area: 'new_sohag', budget: 2_000_000, rejectedOptions: [{ propertyId: 'l_rej' }], dislikedDeveloperIds: ['dev_bad'] },
    { ownerUid: 'u1' }
  );
  const alerts = matchAlerts([listing1, listing2], [lead]);
  assert.equal(alerts.size, 0);
});

