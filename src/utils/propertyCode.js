// =============================================================
//  The one short code a unit is known by — to staff, brokers and clients alike.
//  Recorded as `unitCode` (set once, by hand on import or auto on creation); a unit
//  from before this existed falls back to a shortened id instead of the full,
//  unreadable timestamp-based one.
// =============================================================

/** The code to show for a unit, wherever one is shown. */
export const unitDisplayCode = (p) => {
  const code = String(p?.unitCode ?? '').trim();
  return code || String(p?.id ?? '').slice(0, 8).toUpperCase();
};

/**
 * The next free sequential code ("P-123") for a brand-new unit, worked out from the
 * codes already in use among `properties` (the full CRM list, already loaded client-side).
 * Two staff adding a unit in the same instant could in theory land on the same number —
 * cosmetic only, never a collision on the unit's real (Firestore) id — so no server
 * round trip is worth it here.
 */
export const nextUnitCode = (properties) => {
  let max = 0;
  for (const p of properties || []) {
    const m = /^P-(\d+)$/.exec(String(p?.unitCode ?? '').trim());
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return `P-${max + 1}`;
};
