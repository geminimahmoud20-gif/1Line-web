import test from 'node:test';
import assert from 'node:assert/strict';
import { CONVERSION_KEYS, SELLER_CONVERSION_DEFAULTS, normalizeKpiTargets, applyKpiOverrides } from '../../src/utils/kpiTargets.js';
import { KPI_TARGETS, KPI_TARGETS_SELLER } from '../../src/utils/kpiScorecard.js';

test('the three conversion keys and the seller defaults are defined and sane', () => {
  assert.deepEqual(CONVERSION_KEYS, ['qualifiedPct', 'visitPct', 'winRate']);
  for (const k of CONVERSION_KEYS) {
    assert.ok(SELLER_CONVERSION_DEFAULTS[k].good > SELLER_CONVERSION_DEFAULTS[k].ok);
    assert.ok(KPI_TARGETS_SELLER[k].good === SELLER_CONVERSION_DEFAULTS[k].good);
  }
  // Everything outside the three conversion keys is shared, unchanged
  assert.equal(KPI_TARGETS_SELLER.replyOnTime, KPI_TARGETS.replyOnTime);
  assert.equal(KPI_TARGETS_SELLER.latePct, KPI_TARGETS.latePct);
});

test('normalizeKpiTargets keeps only known sides and keys, both good/ok numeric 0-100', () => {
  assert.deepEqual(
    normalizeKpiTargets({
      buyer: { qualifiedPct: { good: 40, ok: 25 }, junk: { good: 1, ok: 1 } },
      seller: { visitPct: { good: '40', ok: 20 }, winRate: { good: 15 } }, // winRate missing ok: dropped
      other: { qualifiedPct: { good: 1, ok: 1 } }
    }),
    { buyer: { qualifiedPct: { good: 40, ok: 25 } }, seller: { visitPct: { good: 40, ok: 20 } } }
  );
  assert.deepEqual(normalizeKpiTargets(null), {});
  assert.deepEqual(normalizeKpiTargets({ buyer: { qualifiedPct: { good: 140, ok: 25 } } }), {});
});

test('applyKpiOverrides replaces only the keys with a saved override, keeping the base higher flag', () => {
  const out = applyKpiOverrides(KPI_TARGETS, { qualifiedPct: { good: 55, ok: 35 } });
  assert.deepEqual(out.qualifiedPct, { good: 55, ok: 35, higher: true });
  assert.equal(out.visitPct, KPI_TARGETS.visitPct); // untouched
  assert.equal(out.replyOnTime, KPI_TARGETS.replyOnTime);
});
