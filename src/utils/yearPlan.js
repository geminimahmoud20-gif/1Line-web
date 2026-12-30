// =============================================================
//  The year's targets, month by month, kept with the monthly goals (crm_goals/current → team.plan).
//  Months are whole numbers that add up to the year exactly. Pure: tests/unit/year-plan.test.mjs
// =============================================================
import { outcomeMs } from './stageHistory.js';
import { leadCommission } from './commission.js';
import { activityEvents } from './activityStats.js';
import { dayOf } from './reportPeriods.js';
import { isSellerLead, leadCreatedMs } from './crmLeadViews.js';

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

const matchesSide = (lead, side = 'all') => {
  if (!lead || lead.isArchived) return false;
  if (side === 'buyer') return !isSellerLead(lead);
  if (side === 'seller') return isSellerLead(lead);
  return true;
};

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
export function yearActuals(leads = [], year, side = 'all') {
  const out = Object.fromEntries(PLAN_KEYS.map((k) => [k.id, Array(12).fill(0)]));
  const filtered = leads.filter((l) => matchesSide(l, side));
  const monthOf = (ms) => { const d = ms ? dayOf(ms) : ''; return d.startsWith(`${year}-`) ? Number(d.slice(5, 7)) - 1 : -1; };
  for (const l of filtered) {
    // an archived file is a test or a repeated request: the sales reports leave it out too
    if (l.status !== 'closed' || l.isArchived) continue;
    const m = monthOf(outcomeMs(l, 'closed'));
    if (m < 0) continue;
    out.closed[m] += 1;
    out.commission[m] += leadCommission(l).gross;
  }
  for (const e of activityEvents(filtered)) {
    const m = e.id === 'viewing_done' ? monthOf(e.at) : -1;
    if (m >= 0) out.viewings[m] += 1;
  }
  return out;
}

/** One year month by month for the sales tab: who arrived, plus yearActuals for the whole team */
export function salesByMonth(leads = [], year) {
  const actual = yearActuals(leads, year);
  const newLeads = Array(12).fill(0);
  for (const l of leads) {
    if (!l || l.isArchived) continue;
    const d = dayOf(leadCreatedMs(l));
    if (d.startsWith(`${year}-`)) newLeads[Number(d.slice(5, 7)) - 1] += 1;
  }
  return { newLeads, ...actual };
}

/** The years that have a client or a closed deal, newest first, this year always among them */
export function salesYears(leads = [], now = Date.now()) {
  const years = new Set([Number(dayOf(now).slice(0, 4))]);
  for (const l of leads) {
    if (!l || l.isArchived) continue;
    for (const ms of [leadCreatedMs(l), l.status === 'closed' ? outcomeMs(l, 'closed') : 0]) {
      const y = Number(dayOf(ms).slice(0, 4));
      if (y) years.add(y);
    }
  }
  return [...years].sort((a, b) => b - a);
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

/**
 * Seasonality-aware year-end forecast, YTD pace, and required acceleration for one KPI.
 * Respects monthly weights so seasonal/ramp plans are judged against their true YTD curve.
 */
export function yearForecast(months = [], actual = [], year, now = Date.now()) {
  const today = dayOf(now);
  const thisYear = Number(today.slice(0, 4));
  const curMonth = Number(today.slice(5, 7)) - 1;
  const curDay = Number(today.slice(8, 10)) || 1;
  const y = Number(year);
  const target = sum(months);
  const done = sum(actual);
  const pct = target > 0 ? Math.round((done / target) * 100) : (done > 0 ? 100 : 0);

  if (y > thisYear) {
    return {
      status: 'future',
      target,
      done,
      pct,
      expectedYtd: 0,
      ytdPct: 0,
      ytdGap: 0,
      projectedTotal: 0,
      projectedPct: 0,
      projectedGap: -target,
      currentMonthlyRate: 0,
      requiredMonthlyRate: target > 0 ? Math.ceil(target / 12) : 0,
      accelerationPct: 0,
      elapsedMonths: 0,
      remainingMonths: 12
    };
  }

  if (y < thisYear) {
    const status = target === 0 ? 'future' : done >= target ? 'ahead' : pct >= 85 ? 'on_track' : 'critical';
    return {
      status,
      target,
      done,
      pct,
      expectedYtd: target,
      ytdPct: pct,
      ytdGap: done - target,
      projectedTotal: done,
      projectedPct: pct,
      projectedGap: done - target,
      currentMonthlyRate: Math.round(done / 12),
      requiredMonthlyRate: 0,
      accelerationPct: 0,
      elapsedMonths: 12,
      remainingMonths: 0
    };
  }

  const daysInCurMonth = new Date(thisYear, curMonth + 1, 0).getDate() || 30;
  const monthFraction = Math.min(1, curDay / daysInCurMonth);
  const elapsedMonths = curMonth + monthFraction;
  const remainingMonths = Math.max(0, 12 - elapsedMonths);
  const expectedYtd = Math.round(sum(months.slice(0, curMonth)) + (Number(months[curMonth]) || 0) * monthFraction);
  const ytdGap = done - expectedYtd;
  const ytdPct = expectedYtd > 0 ? Math.round((done / expectedYtd) * 100) : (done > 0 ? 100 : 0);
  const currentMonthlyRate = elapsedMonths > 0 ? done / elapsedMonths : 0;

  // Weight-aware projection: scales annual target by YTD attainment against the weighted curve
  const projectedTotal = expectedYtd > 0 && target > 0
    ? Math.round((done / expectedYtd) * target)
    : Math.round(currentMonthlyRate * 12);
  const projectedPct = target > 0 ? Math.round((projectedTotal / target) * 100) : 0;
  const projectedGap = projectedTotal - target;

  const left = Math.max(0, target - done);
  const requiredMonthlyRate = remainingMonths > 0 ? left / remainingMonths : left;
  const accelerationPct = left <= 0
    ? 0
    : currentMonthlyRate > 0
      ? Math.round(((requiredMonthlyRate - currentMonthlyRate) / currentMonthlyRate) * 100)
      : 100;

  let status;
  if (target <= 0) status = 'future';
  else if (done >= target || ytdPct >= 105) status = 'ahead';
  else if (ytdPct >= 90) status = 'on_track';
  else if (ytdPct >= 70) status = 'at_risk';
  else status = 'critical';

  return {
    status,
    target,
    done,
    pct,
    expectedYtd,
    ytdPct,
    ytdGap,
    projectedTotal,
    projectedPct,
    projectedGap,
    currentMonthlyRate: Math.round(currentMonthlyRate),
    requiredMonthlyRate: Math.ceil(requiredMonthlyRate),
    accelerationPct,
    elapsedMonths: Number(elapsedMonths.toFixed(2)),
    remainingMonths: Number(remainingMonths.toFixed(2))
  };
}

/** Year-over-Year comparison on the exact same YTD window + full-year plan vs prior year actual */
export function yearOverYear(curActual = [], prevActual = [], months = [], year, now = Date.now()) {
  const today = dayOf(now);
  const thisYear = Number(today.slice(0, 4));
  const curMonth = Number(today.slice(5, 7)) - 1;
  const y = Number(year);
  const limitMonth = y < thisYear ? 11 : y === thisYear ? curMonth : -1;

  const curYtd = limitMonth >= 0 ? sum(curActual.slice(0, limitMonth + 1)) : 0;
  const prevYtd = limitMonth >= 0 ? sum(prevActual.slice(0, limitMonth + 1)) : 0;
  const yoyDelta = curYtd - prevYtd;
  const yoyPct = prevYtd > 0 ? Math.round((yoyDelta / prevYtd) * 100) : null;
  const prevFullYear = sum(prevActual);
  const planTotal = sum(months);
  const planVsPrevPct = prevFullYear > 0 && planTotal > 0 ? Math.round(((planTotal - prevFullYear) / prevFullYear) * 100) : null;

  return { curYtd, prevYtd, yoyDelta, yoyPct, prevFullYear, planTotal, planVsPrevPct };
}

/** Detailed Q1-Q4 breakdown with share of year, variance, and quarter-level pace status */
export function quarterlyBreakdown(months = [], actual = [], year, now = Date.now()) {
  const today = dayOf(now);
  const thisYear = Number(today.slice(0, 4));
  const curMonth = Number(today.slice(5, 7)) - 1;
  const curDay = Number(today.slice(8, 10)) || 1;
  const y = Number(year);
  const annualTarget = sum(months);

  return [0, 1, 2, 3].map((q) => {
    const start = q * 3;
    const end = start + 2;
    const qMonths = months.slice(start, end + 1);
    const qActuals = actual.slice(start, end + 1);
    const target = sum(qMonths);
    const act = sum(qActuals);
    const pct = target > 0 ? Math.round((act / target) * 100) : (act > 0 ? 100 : 0);
    const variance = act - target;
    const shareOfYear = annualTarget > 0 ? Math.round((target / annualTarget) * 100) : 0;

    const isPastQ = y < thisYear || (y === thisYear && end < curMonth);
    const isCurrentQ = y === thisYear && curMonth >= start && curMonth <= end;

    let status = 'future';
    if (isPastQ) {
      status = target === 0 || act >= target ? 'met' : 'behind';
    } else if (isCurrentQ) {
      if (target > 0 && act >= target) {
        status = 'met';
      } else {
        const offset = curMonth - start;
        const daysInCur = new Date(thisYear, curMonth + 1, 0).getDate() || 30;
        const expectedInQ = sum(qMonths.slice(0, offset)) + (Number(qMonths[offset]) || 0) * Math.min(1, curDay / daysInCur);
        status = act >= Math.round(expectedInQ) ? 'on_pace' : 'behind';
      }
    }

    return {
      q,
      code: `Q${q + 1}`,
      target,
      actual: act,
      pct,
      variance,
      shareOfYear,
      status
    };
  });
}

/**
 * Mid-year catch-up rebalancer: locks finished months to their actuals and redistributes
 * the remaining annual target proportionally across the current + future months.
 */
export function rebalanceRemaining(months = [], actual = [], year, now = Date.now()) {
  const today = dayOf(now);
  const thisYear = Number(today.slice(0, 4));
  const curMonth = Number(today.slice(5, 7)) - 1;
  const base = Array.from({ length: 12 }, (_, i) => whole(months[i]));
  if (Number(year) !== thisYear || curMonth <= 0) return base;

  const target = sum(base);
  const locked = Array.from({ length: curMonth }, (_, i) => whole(actual[i]));
  const remainingTarget = Math.max(0, target - sum(locked));
  const remCount = 12 - curMonth;
  if (remCount <= 0) return locked;

  const remWeights = base.slice(curMonth);
  const weightSum = sum(remWeights);
  const w = weightSum > 0 ? remWeights : Array(remCount).fill(1);
  const totalW = sum(w);
  const exact = w.map((x) => (remainingTarget * x) / totalW);
  const out = exact.map(Math.floor);
  const order = exact.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0, left = remainingTarget - sum(out); k < left; k += 1) out[order[k][1]] += 1;

  return [...locked, ...out];
}

/** Automated executive diagnostics for the active year plan */
export function smartRiskAlerts({ plan = {}, actual = {}, peopleMonthly = {}, year, now = Date.now() } = {}) {
  const alerts = [];
  const today = dayOf(now);
  const thisYear = Number(today.slice(0, 4));
  const curMonth = Number(today.slice(5, 7)) - 1;
  const activeKeys = PLAN_KEYS.filter((k) => sum(plan[k.id]) > 0);
  if (!activeKeys.length) return alerts;

  let allHealthy = true;

  for (const k of activeKeys) {
    const fc = yearForecast(plan[k.id], actual[k.id], year, now);
    if (fc.status === 'critical' || fc.status === 'at_risk') {
      allHealthy = false;
      const gapAbs = Math.abs(fc.projectedGap).toLocaleString('en-US');
      const accel = fc.accelerationPct > 0 ? ` (+${fc.accelerationPct}%)` : '';
      alerts.push({
        id: `pace_${k.id}`,
        severity: fc.status === 'critical' ? 'danger' : 'warning',
        ar: `${k.ar}: بالإيقاع الحالي متوقع عجز ${gapAbs} بنهاية السنة — مطلوب تسريع الأداء${accel} إلى ${fc.requiredMonthlyRate.toLocaleString('en-US')}/شهر.`,
        en: `${k.en}: At current pace, projected year-end gap is ${gapAbs} — need ${fc.requiredMonthlyRate.toLocaleString('en-US')}/mo${accel}.`
      });
    }

    // Q4 hockey-stick concentration check (> 38% of annual target in Q4)
    const q4Share = quarterlyBreakdown(plan[k.id], actual[k.id], year, now)[3]?.shareOfYear || 0;
    if (q4Share > 38) {
      alerts.push({
        id: `q4_heavy_${k.id}`,
        severity: 'warning',
        ar: `${k.ar}: الربع الرابع (Q4) يتحمل ${q4Share}% من هدف السنة بالكامل — توزيع عالي المخاطرة في نهاية العام.`,
        en: `${k.en}: Q4 carries ${q4Share}% of the annual target — high year-end concentration risk.`
      });
    }

    // Team quota vs plan gap for current month
    if (Number(year) === thisYear && curMonth >= 0 && curMonth < 12) {
      const teamSum = Number(peopleMonthly[k.id]) || 0;
      const monthTarget = Number(plan[k.id]?.[curMonth]) || 0;
      if (teamSum > 0 && monthTarget > 0 && teamSum < monthTarget) {
        alerts.push({
          id: `quota_gap_${k.id}`,
          severity: 'warning',
          ar: `${k.ar}: مجموع أهداف الفريق الشهرية (${teamSum.toLocaleString('en-US')}) أقل من خطة الشهر (${monthTarget.toLocaleString('en-US')}) بفجوة ${(monthTarget - teamSum).toLocaleString('en-US')}.`,
          en: `${k.en}: Team monthly goals (${teamSum.toLocaleString('en-US')}) fall short of this month's plan (${monthTarget.toLocaleString('en-US')}).`
        });
      }
    }
  }

  // Conversion efficiency drift: actual viewings/deal vs planned viewings/deal
  const actClosed = sum(actual.closed);
  const actViewings = sum(actual.viewings);
  const planClosed = sum(plan.closed);
  const planViewings = sum(plan.viewings);
  if (actClosed >= 2 && actViewings > 0 && planClosed > 0 && planViewings > 0) {
    const actualRatio = actViewings / actClosed;
    const plannedRatio = planViewings / planClosed;
    if (actualRatio > plannedRatio * 1.35) {
      alerts.push({
        id: 'conversion_drift',
        severity: 'warning',
        ar: `كفاءة التحويل: الصفقة تستهلك فعلياً ${actualRatio.toFixed(1)} معاينة مقابل ${plannedRatio.toFixed(1)} في الخطة — راجع جودة التأهيل.`,
        en: `Conversion drift: averaging ${actualRatio.toFixed(1)} viewings/deal vs ${plannedRatio.toFixed(1)} planned.`
      });
    } else if (actualRatio < plannedRatio * 0.75) {
      alerts.push({
        id: 'conversion_strong',
        severity: 'success',
        ar: `كفاءة تحويل ممتازة: إغلاق صفقة كل ${actualRatio.toFixed(1)} معاينة فقط (أفضل من الخطة ${plannedRatio.toFixed(1)}).`,
        en: `Strong conversion: closing 1 deal every ${actualRatio.toFixed(1)} viewings (beating ${plannedRatio.toFixed(1)} plan).`
      });
    }
  }

  if (allHealthy && Number(year) <= thisYear && !alerts.some((a) => a.severity === 'danger' || a.severity === 'warning')) {
    alerts.push({
      id: 'all_on_track',
      severity: 'success',
      ar: 'ممتاز — جميع مؤشرات الخطة تسير على المسار المستهدف أو تتجاوزه بنجاح.',
      en: 'All plan KPIs are currently on track or ahead of pace.'
    });
  }

  return alerts;
}

/** Build a UTF-8 BOM CSV export of the annual plan, actuals, variance & quarterly subtotals */
export function buildPlanCsv(plan = {}, actual = {}, year, lang = 'ar') {
  const isAr = lang !== 'en';
  const monthsAr = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  const monthsEn = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const active = PLAN_KEYS.filter((k) => sum(plan[k.id]) > 0 || sum(actual[k.id]) > 0);
  const cols = active.length ? active : PLAN_KEYS;

  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const header = [isAr ? `الفترة (${year})` : `Period (${year})`];
  for (const k of cols) {
    const label = isAr ? k.ar : k.en;
    header.push(
      isAr ? `${label} - المستهدف` : `${label} - Target`,
      isAr ? `${label} - الفعلي` : `${label} - Actual`,
      isAr ? `${label} - الفرق` : `${label} - Variance`,
      isAr ? `${label} - النسبة %` : `${label} - %`
    );
  }

  const rows = [header.map(esc).join(',')];
  for (let q = 0; q < 4; q += 1) {
    for (let offset = 0; offset < 3; offset += 1) {
      const m = q * 3 + offset;
      const line = [isAr ? monthsAr[m] : monthsEn[m]];
      for (const k of cols) {
        const t = Number(plan[k.id]?.[m]) || 0;
        const a = Number(actual[k.id]?.[m]) || 0;
        const pct = t > 0 ? Math.round((a / t) * 100) : 0;
        line.push(t, a, a - t, `${pct}%`);
      }
      rows.push(line.map(esc).join(','));
    }
    const qLine = [isAr ? `إجمالي Q${q + 1}` : `Q${q + 1} Subtotal`];
    for (const k of cols) {
      const t = quarterlyTotals(plan[k.id])[q];
      const a = quarterlyTotals(actual[k.id])[q];
      const pct = t > 0 ? Math.round((a / t) * 100) : 0;
      qLine.push(t, a, a - t, `${pct}%`);
    }
    rows.push(qLine.map(esc).join(','));
  }

  const totalLine = [isAr ? `إجمالي ${year}` : `${year} Total`];
  for (const k of cols) {
    const t = sum(plan[k.id]);
    const a = sum(actual[k.id]);
    const pct = t > 0 ? Math.round((a / t) * 100) : 0;
    totalLine.push(t, a, a - t, `${pct}%`);
  }
  rows.push(totalLine.map(esc).join(','));

  return `\uFEFF${rows.join('\n')}`;
}

/**
 * Exact list of leads behind any YearPlan KPI (closed / commission / viewings),
 * for either one month (0..11) or the entire year (monthIndex = null).
 */
export function planLeadsFor(leads = [], year, key, monthIndex = null, side = 'all') {
  const filtered = leads.filter((l) => matchesSide(l, side));
  const monthOf = (ms) => {
    const d = ms ? dayOf(ms) : '';
    return d.startsWith(`${year}-`) ? Number(d.slice(5, 7)) - 1 : -1;
  };
  const matchesMonth = (m) => m >= 0 && (monthIndex === null || monthIndex === undefined || m === monthIndex);

  if (key === 'viewings') {
    const leadIds = new Set();
    for (const e of activityEvents(filtered)) {
      const lid = e.lead?.id ?? e.leadId;
      if (e.id === 'viewing_done' && matchesMonth(monthOf(e.at)) && lid) {
        leadIds.add(String(lid));
      }
    }
    return filtered.filter((l) => leadIds.has(String(l.id)));
  }

  return filtered.filter((l) => l.status === 'closed' && !l.isArchived && matchesMonth(monthOf(outcomeMs(l, 'closed'))));
}

const ACTIVE_PIPELINE_STAGES = new Set(['site_visit', 'negotiating', 'closing']);

/**
 * Connects the live active pipeline (site_visit / negotiating / closing) to the remaining annual plan gap,
 * using the exact system-wide stage-weighted commission model (utils/commission.js).
 */
export function pipelineCoverage(leads = [], remaining = {}, side = 'all') {
  const open = [];
  let closingCount = 0;
  let negotiatingCount = 0;
  let visitCount = 0;
  let rawCommission = 0;
  let weightedCommission = 0;
  let weightedDeals = 0;
  const stages = {
    site_visit: { count: 0, rawCommission: 0, weightedCommission: 0 },
    negotiating: { count: 0, rawCommission: 0, weightedCommission: 0 },
    closing: { count: 0, rawCommission: 0, weightedCommission: 0 }
  };

  for (const l of leads) {
    if (!matchesSide(l, side) || !ACTIVE_PIPELINE_STAGES.has(l.status)) continue;
    const c = leadCommission(l);
    open.push({ lead: l, weighted: c.weighted, gross: c.gross, probability: c.probability });
    const st = stages[l.status];
    st.count += 1;
    st.rawCommission += c.gross;
    st.weightedCommission += c.weighted;
    if (l.status === 'closing') closingCount += 1;
    else if (l.status === 'negotiating') negotiatingCount += 1;
    else visitCount += 1;
    rawCommission += c.gross;
    weightedCommission += c.weighted;
    weightedDeals += c.probability;
  }

  open.sort((a, b) => b.weighted - a.weighted || b.gross - a.gross);
  const remComm = Math.max(0, Number(remaining.commission) || 0);
  const remDeals = Math.max(0, Number(remaining.closed) || 0);
  const weightedDealsRounded = Math.round(weightedDeals * 10) / 10;

  return {
    openCount: open.length,
    closingCount,
    negotiatingCount,
    visitCount,
    rawCommission,
    weightedCommission,
    weightedDeals: weightedDealsRounded,
    remainingCommission: remComm,
    remainingDeals: remDeals,
    commissionGap: Math.max(0, remComm - weightedCommission),
    stages,
    topDeals: open.slice(0, 5).map(({ lead: l, weighted, gross, probability }) => ({
      id: l.id,
      name: l.name || l.phone || '',
      status: l.status,
      gross,
      weighted,
      probability,
      ownerName: l.assignedToName || l.ownerName || '',
      lead: l
    })),
    commissionCoveragePct: remComm > 0 ? Math.round((weightedCommission / remComm) * 100) : (weightedCommission > 0 ? 100 : 0),
    dealsCoveragePct: remDeals > 0 ? Math.round((weightedDeals / remDeals) * 100) : (weightedDeals > 0 ? 100 : 0),
    leads: open.map((x) => x.lead)
  };
}

/**
 * Per-advisor contribution to the selected year's plan: closed deals, commission, viewings,
 * active weighted pipeline, and % share of the annual target.
 */
export function teamPlanContribution(leads = [], members = [], year, plan = {}, side = 'all') {
  const filtered = leads.filter((l) => matchesSide(l, side));
  const monthOf = (ms) => {
    const d = ms ? dayOf(ms) : '';
    return d.startsWith(`${year}-`) ? Number(d.slice(5, 7)) - 1 : -1;
  };

  const memberNames = new Map();
  for (const m of members || []) {
    const uid = m?.uid || m?.id;
    if (uid) memberNames.set(String(uid), m.name || m.displayName || m.email || '');
  }

  const byUid = new Map();
  const ensure = (uid, fallbackName = '') => {
    const key = String(uid || 'unassigned');
    if (!byUid.has(key)) {
      byUid.set(key, {
        uid: key,
        name: memberNames.get(key) || fallbackName || '',
        closed: 0,
        commission: 0,
        viewings: 0,
        openWeighted: 0,
        leads: []
      });
    } else if (!byUid.get(key).name && fallbackName) {
      byUid.get(key).name = fallbackName;
    }
    return byUid.get(key);
  };

  for (const l of filtered) {
    const uid = l.ownerUid || l.claimedByUid || '';
    const fallbackName = l.ownerName || l.claimedBy || '';
    if (l.status === 'closed' && !l.isArchived && monthOf(outcomeMs(l, 'closed')) >= 0) {
      const row = ensure(uid, fallbackName);
      row.closed += 1;
      row.commission += leadCommission(l).gross;
      row.leads.push(l);
    } else if (ACTIVE_PIPELINE_STAGES.has(l.status)) {
      const c = leadCommission(l);
      if (c.weighted > 0) {
        const row = ensure(uid, fallbackName);
        row.openWeighted += c.weighted;
      }
    }
  }

  for (const e of activityEvents(filtered)) {
    if (e.id === 'viewing_done' && monthOf(e.at) >= 0) {
      const row = ensure(e.by || '', e.byName || '');
      row.viewings += 1;
    }
  }

  const planComm = sum(plan.commission);
  const planClosed = sum(plan.closed);
  const planViewings = sum(plan.viewings);

  return [...byUid.values()]
    .filter((r) => r.closed > 0 || r.commission > 0 || r.viewings > 0 || r.openWeighted > 0)
    .map((r) => ({
      ...r,
      commissionSharePct: planComm > 0 ? Math.round((r.commission / planComm) * 100) : 0,
      closedSharePct: planClosed > 0 ? Math.round((r.closed / planClosed) * 100) : 0,
      viewingsSharePct: planViewings > 0 ? Math.round((r.viewings / planViewings) * 100) : 0
    }))
    .sort((a, b) => b.commission - a.commission || b.closed - a.closed || b.viewings - a.viewings);
}

/** Largest-remainder whole-number distribution across N buckets */
function splitBuckets(total, weights = []) {
  const t = whole(total);
  const n = weights.length;
  if (!n) return [];
  const wSum = sum(weights);
  const w = wSum > 0 ? weights.map((x) => Math.max(0, Number(x) || 0)) : Array(n).fill(1);
  const denom = sum(w);
  const exact = w.map((x) => (t * x) / denom);
  const out = exact.map(Math.floor);
  const order = exact.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0, left = t - sum(out); k < left; k += 1) out[order[k][1]] += 1;
  return out;
}

/**
 * Cascades monthly plan targets down to individual active advisors (equal or weighted by historical performance).
 * Guarantees advisor quotas sum up to the exact monthly target.
 */
export function cascadeQuotas({ monthTargets = {}, members = [], teamRows = [], mode = 'equal' } = {}) {
  const active = (members || [])
    .filter((m) => m && !m.disabled && (m.uid || m.id))
    .map((m) => ({
      uid: String(m.uid || m.id),
      name: m.name || m.displayName || m.email || ''
    }));
  if (!active.length) return [];

  const perfByUid = new Map((teamRows || []).map((r) => [String(r.uid), r]));
  const rawWeights = mode === 'performance'
    ? active.map((a) => {
      const p = perfByUid.get(a.uid);
      const score = (Number(p?.commission) || 0) + (Number(p?.closed) || 0) * 25000 + (Number(p?.viewings) || 0) * 2000;
      return score > 0 ? score : 0;
    })
    : active.map(() => 1);

  const hasPerf = mode === 'performance' && sum(rawWeights) > 0;
  // Blend 75% historical performance + 25% equal floor so newer advisors still get realistic quotas
  const totalPerf = sum(rawWeights);
  const weights = hasPerf
    ? rawWeights.map((w) => (w / totalPerf) * 0.75 + (1 / active.length) * 0.25)
    : active.map(() => 1);

  const closedArr = splitBuckets(monthTargets.closed, weights);
  const commArr = splitBuckets(monthTargets.commission, weights);
  const viewArr = splitBuckets(monthTargets.viewings, weights);
  const wTotal = sum(weights);

  return active.map((a, i) => ({
    uid: a.uid,
    name: a.name,
    closed: closedArr[i] || 0,
    commission: commArr[i] || 0,
    viewings: viewArr[i] || 0,
    sharePct: wTotal > 0 ? Math.round((weights[i] / wTotal) * 100) : Math.round(100 / active.length)
  }));
}

/**
 * Compares the current revised annual plan against the locked original baseline snapshot.
 */
export function baselineDiff(currentPlan = {}, baselinePlan = {}) {
  const keys = {};
  let hasBaseline = false;
  let hasChanges = false;
  for (const k of PLAN_KEYS) {
    const cur = sum(currentPlan[k.id]);
    const base = sum(baselinePlan[k.id]);
    if (base > 0) hasBaseline = true;
    const delta = cur - base;
    const deltaPct = base > 0 ? Math.round((delta / base) * 100) : null;
    const changed = base > 0 && delta !== 0;
    if (changed) hasChanges = true;
    keys[k.id] = { current: cur, baseline: base, delta, deltaPct, changed };
  }
  return { hasBaseline, hasChanges, keys };
}



