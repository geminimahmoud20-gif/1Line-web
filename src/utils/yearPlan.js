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

// Market seasonality (stronger spring/summer/year-end) and gradual growth ramp weights
export const SEASONAL_WEIGHTS = [8, 8, 10, 9, 9, 10, 11, 11, 10, 10, 10, 12];
export const RAMP_WEIGHTS = [6, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 13];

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

/** Sum 12 monthly values into 4 quarters [Q1, Q2, Q3, Q4] */
export function quarterlyTotals(months = []) {
  return [0, 1, 2, 3].map((q) => sum(months.slice(q * 3, q * 3 + 3)));
}

/** Pace & variance for a single month */
export function monthPace(target = 0, actual = 0, year, monthIndex, now = Date.now()) {
  const t = Math.max(0, Number(target) || 0);
  const a = Math.max(0, Number(actual) || 0);
  const today = dayOf(now);
  const thisYear = Number(today.slice(0, 4));
  const curMonth = Number(today.slice(5, 7)) - 1;
  const curDay = Number(today.slice(8, 10)) || 1;
  const isPast = Number(year) < thisYear || (Number(year) === thisYear && monthIndex < curMonth);
  const isCurrent = Number(year) === thisYear && monthIndex === curMonth;
  const isFuture = !isPast && !isCurrent;
  const variance = a - t;
  const pct = t > 0 ? Math.round((a / t) * 100) : (a > 0 ? 100 : 0);

  if (isFuture) {
    return { status: 'future', pct, variance, expectedByToday: 0, dailyNeeded: 0 };
  }
  if (a >= t && t > 0) {
    return { status: 'met', pct, variance, expectedByToday: t, dailyNeeded: 0 };
  }
  if (isPast) {
    return { status: t === 0 ? 'met' : 'behind', pct, variance, expectedByToday: t, dailyNeeded: 0 };
  }
  // Current month pace
  const daysInMonth = new Date(Number(year), monthIndex + 1, 0).getDate() || 30;
  const expectedByToday = t > 0 ? Math.round((t * curDay) / daysInMonth) : 0;
  const daysLeft = Math.max(1, daysInMonth - curDay + 1);
  const dailyNeeded = t > a ? Math.ceil((t - a) / daysLeft) : 0;
  const status = a >= expectedByToday ? 'on_pace' : 'behind';
  return { status, pct, variance, expectedByToday, dailyNeeded };
}

/**
 * Funnel math & logical consistency check for an annual plan:
 * estimates required new leads & viewings, implied average commission per deal, and catches contradictions.
 */
export function funnelCheck({ closedTarget = 0, viewingsTarget = 0, commissionTarget = 0 } = {}) {
  const closed = Math.max(0, Number(closedTarget) || 0);
  const viewings = Math.max(0, Number(viewingsTarget) || 0);
  const commission = Math.max(0, Number(commissionTarget) || 0);

  const VIEWINGS_PER_DEAL = 4;
  const LEADS_PER_VIEWING = 3;
  const recommendedViewings = closed * VIEWINGS_PER_DEAL;
  const baseViewings = viewings || recommendedViewings;
  const neededLeads = baseViewings * LEADS_PER_VIEWING;
  const impliedAvgCommission = closed > 0 && commission > 0 ? Math.round(commission / closed) : 0;

  const warnings = [];
  if (closed > 0 && viewings > 0 && viewings < closed) {
    warnings.push({
      id: 'viewings_below_deals',
      ar: `هدف المعاينات (${viewings}) أقل من هدف الصفقات (${closed}) — يُنصح بـ ${recommendedViewings} معاينة على الأقل.`,
      en: `Viewings target (${viewings}) is lower than deals (${closed}) — recommend at least ${recommendedViewings}.`
    });
  }
  if (commission > 0 && closed === 0) {
    warnings.push({
      id: 'commission_without_deals',
      ar: 'تم تحديد هدف عمولة بدون تحديد عدد الصفقات المستهدفة.',
      en: 'Commission target is set without a deals target.'
    });
  }

  return {
    recommendedViewings,
    neededLeads,
    neededLeadsPerMonth: Math.ceil(neededLeads / 12),
    impliedAvgCommission,
    warnings
  };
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
