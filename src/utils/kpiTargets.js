// =============================================================
//  The three conversion targets of «المؤشرات» (قسم التحويل: تأهيل، معاينة، إغلاق) kept separately for
//  buyer clients and owner (seller) offers, since a listing is qualified and viewed and sold at a
//  different pace than a buyer is. Reasonable defaults ship out of the box; a lead manager can move them
//  from the KPI screen, saved as crm_kpi_targets/current (shape and access in firestore.rules).
//  Pure: tests/unit/kpi-targets.test.mjs
// =============================================================

/** The only targets a side can override: good (on target) and ok (amber line), both out of 100 */
export const CONVERSION_KEYS = ['qualifiedPct', 'visitPct', 'winRate'];

/** Reasonable starting point for owners offering a unit: a listing is simpler to qualify and view than
 *  a buyer is to convert, but fewer close (the market, the price, or the owner changing their mind). */
export const SELLER_CONVERSION_DEFAULTS = {
  qualifiedPct: { good: 50, ok: 30 },
  visitPct: { good: 40, ok: 20 },
  winRate: { good: 15, ok: 7 },
};

const num = (v) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
};

/** Only the known sides and keys, both good/ok present and numeric 0–100; anything else dropped */
export function normalizeKpiTargets(raw) {
  const out = {};
  for (const side of ['buyer', 'seller']) {
    const sideRaw = raw?.[side] || {};
    const sideOut = {};
    for (const key of CONVERSION_KEYS) {
      const good = num(sideRaw?.[key]?.good);
      const ok = num(sideRaw?.[key]?.ok);
      if (good !== null && ok !== null) sideOut[key] = { good, ok };
    }
    if (Object.keys(sideOut).length) out[side] = sideOut;
  }
  return out;
}

/** `base` (KPI_TARGETS or KPI_TARGETS_SELLER) with any saved override applied to the three conversion keys only */
export function applyKpiOverrides(base, overrides) {
  const out = { ...base };
  for (const key of CONVERSION_KEYS) {
    const o = overrides?.[key];
    if (o && Number.isFinite(o.good) && Number.isFinite(o.ok)) out[key] = { ...base[key], good: o.good, ok: o.ok };
  }
  return out;
}
