// =============================================================
//  The year's targets, month by month, kept with the monthly goals (crm_goals/current → team.plan).
//  Months are whole numbers that add up to the year exactly. Pure: tests/unit/year-plan.test.mjs
// =============================================================
import { outcomeMs } from './stageHistory.js';
import { leadCommission } from './commission.js';
import { activityEvents } from './activityStats.js';
import { dayOf } from './reportPeriods.js';

export const PLAN_KEYS = [
  { id: 'closed', ar: 'صفقات', en: 'Deals' },
  { id: 'commission', ar: 'عمولة (ج)', en: 'Commission (EGP)' },
  { id: 'viewings', ar: 'معاينات اتعملت', en: 'Viewings done' }
];
const whole = (v) => { const n = Math.round(Number(String(v ?? '').replace(/[,،\s]/g, ''))); return Number.isFinite(n) && n > 0 ? n : 0; };
export const sum = (list = []) => list.reduce((a, b) => a + (Number(b) || 0), 0);

/** `total` over 12 months, equally or in the shape of `weights`; the leftovers go to the largest remainders */
export function splitYear(total, weights = null) {
  const t = whole(total);
  const w = Array.isArray(weights) && weights.length === 12 && sum(weights) > 0 ? weights.map((x) => Math.max(0, Number(x) || 0)) : Array(12).fill(1);
  const exact = w.map((x) => (t * x) / sum(w));
  const out = exact.map(Math.floor);
  const order = exact.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0, left = t - sum(out); k < left; k += 1) out[order[k][1]] += 1;
  return out;
}

/** { '2027': { closed: [12], … } } with only real years, known keys and whole numbers */
export function cleanPlan(raw) {
  const out = {};
  for (const [year, keys] of Object.entries(raw || {})) {
    if (!/^20\d\d$/.test(year)) continue;
    const y = {};
    for (const { id } of PLAN_KEYS) {
      const months = Array.from({ length: 12 }, (_, i) => whole(keys?.[id]?.[i]));
      if (sum(months)) y[id] = months;
    }
    if (Object.keys(y).length) out[year] = y;
  }
  return out;
}

/** What happened each month of one year: { closed: [12], commission: [12], viewings: [12] } */
export function yearActuals(leads = [], year) {
  const out = Object.fromEntries(PLAN_KEYS.map((k) => [k.id, Array(12).fill(0)]));
  const monthOf = (ms) => { const d = ms ? dayOf(ms) : ''; return d.startsWith(`${year}-`) ? Number(d.slice(5, 7)) - 1 : -1; };
  for (const l of leads) {
    if (!l || l.isArchived || l.status !== 'closed') continue;
    const m = monthOf(outcomeMs(l, 'closed'));
    if (m < 0) continue;
    out.closed[m] += 1;
    out.commission[m] += leadCommission(l).gross;
  }
  for (const e of activityEvents(leads)) {
    const m = e.id === 'viewing_done' ? monthOf(e.at) : -1;
    if (m >= 0) out.viewings[m] += 1;
  }
  return out;
}

/** How the year stands on one number: done so far, what is left, and what each month left has to bring */
export function planProgress(months = [], actual = [], year, now = Date.now()) {
  const today = dayOf(now);
  const thisYear = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7)) - 1;
  const current = thisYear === Number(year) ? m : thisYear > Number(year) ? 12 : -1;
  const target = sum(months);
  const done = sum(actual);
  const monthsLeft = current < 0 ? 12 : Math.max(0, 12 - current);
  const left = Math.max(0, target - done);
  return {
    target,
    done,
    left,
    monthsLeft,
    // what the finished months asked for, against what they brought
    dueSoFar: sum(months.slice(0, Math.max(0, current))),
    doneSoFar: sum(actual.slice(0, Math.max(0, current))),
    perMonth: monthsLeft ? Math.ceil(left / monthsLeft) : left,
    current
  };
}
