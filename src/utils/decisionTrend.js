// «اتجاه مركز القرار»: مركز القرار نفسه بيوريك الوضع دلوقتي بس - مش بيقولك العجز بيكبر ولا بيصغر
// مع الوقت. الحل المعقول من غير بنية تخزين تاريخية تقيلة (مفيش cron في المشروع ده): لقطة واحدة في
// اليوم بتتكتب لما حد يفتح «مركز القرار» فعلاً (decision_snapshots/{dateKey})، بتتجدد طول نفس
// اليوم (آخر أرقام اليوم ده)، وتقعد ثابتة بمجرد ما اليوم يعدي.

/** Today's date key (local calendar day), what the snapshot doc is keyed by. */
export const dateKeyOf = (d = new Date()) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

/**
 * The day's reading, from numbers the panel already computed — nothing recomputed here, so a
 * snapshot can never disagree with what the panel showed that day.
 */
export function snapshotOf({ deptRows = [], shortfall = 0, budget = { planned: 0, actual: 0 } }) {
  return {
    shortfall,
    mediaBudgetPlanned: budget.planned,
    mediaBudgetActual: budget.actual,
    deptGaps: Object.fromEntries(deptRows.filter((r) => r.configured).map((r) => [r.id, r.gap])),
  };
}

/** Oldest → newest comparison across stored snapshots: is the total headcount shortfall rising or falling? */
export function shortfallTrend(snapshots = []) {
  const sorted = [...snapshots].filter((s) => s?.dateKey).sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  if (sorted.length < 2) return null;
  const first = sorted[0].shortfall || 0;
  const last = sorted[sorted.length - 1].shortfall || 0;
  const delta = last - first;
  return {
    direction: delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat',
    delta,
    first,
    last,
    days: sorted.length,
    points: sorted.map((s) => s.shortfall || 0),
  };
}
