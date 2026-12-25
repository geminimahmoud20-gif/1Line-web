// =============================================================
//  «المؤشرات»: the handful of numbers that say whether the business is healthy, each against a target with a
//  colour (green on target, amber close, red off). Speed (first reply on time), conversion (qualified,
//  viewing, win rate), flow (late in stage, untouched), capacity (load, unassigned) and marketing cost.
//  Built on the other reports so the numbers match them. Pure: tests/unit/kpi-scorecard.test.mjs
// =============================================================
import { metricLeads } from './performanceReport.js';
import { leadCreatedMs } from './crmLeadViews.js';
import { replyTally, shareText, MIN_RATE_SAMPLE } from './replyStats.js';
import { resolveRange, inRange } from './reportPeriods.js';
import { reachedAny, outcomeMs } from './stageHistory.js';
import { flowReport, flowLeads } from './flowReport.js';
import { orgReport } from './orgReport.js';
import { marketingMonthly } from './marketingMonthly.js';
import { SELLER_CONVERSION_DEFAULTS } from './kpiTargets.js';

const DAY = 86400000;
const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);

/**
 * Targets: `good` is on target, `ok` is the amber line; `higher` says which way is better.
 * Defaults for a young brokerage; a target can be changed here in one place.
 */
export const KPI_TARGETS = {
  replyOnTime: { good: 80, ok: 60, higher: true },
  qualifiedPct: { good: 40, ok: 25, higher: true },
  visitPct: { good: 15, ok: 8, higher: true },
  winRate: { good: 20, ok: 10, higher: true },
  latePct: { good: 15, ok: 30, higher: false },
  idlePct: { good: 10, ok: 25, higher: false },
  loadPct: { good: 85, ok: 100, higher: false },
  unassigned: { good: 0, ok: 3, higher: false },
  costPerQualified: null, // no default: set it once the first months show what a qualified client costs
};

/**
 * Same KPIs, for owners offering a unit instead of buyers looking for one: a listing is simpler to
 * qualify and view, so those two targets start higher; fewer actually sell, so the win rate starts
 * lower. A lead manager can move these three (utils/kpiTargets.js, crm_kpi_targets/current); the rest
 * stay the operational ones above (reply speed, flow, capacity, marketing cost mean the same either way).
 */
export const KPI_TARGETS_SELLER = {
  ...KPI_TARGETS,
  qualifiedPct: { ...SELLER_CONVERSION_DEFAULTS.qualifiedPct, higher: true },
  visitPct: { ...SELLER_CONVERSION_DEFAULTS.visitPct, higher: true },
  winRate: { ...SELLER_CONVERSION_DEFAULTS.winRate, higher: true },
};

/** 'good' | 'ok' | 'bad' | 'none' (no value, or no target) */
export function colourOf(value, target) {
  if (value === null || value === undefined || !target) return 'none';
  if (target.higher) return value >= target.good ? 'good' : value >= target.ok ? 'ok' : 'bad';
  return value <= target.good ? 'good' : value <= target.ok ? 'ok' : 'bad';
}

/**
 * { items: [{ id, group, value, unit, target, colour, note }], counts: { good, ok, bad } }
 * Conversion and reply speed look at clients who arrived in the last `days` days (30 by default).
 */
export function kpiScorecard(leads = [], { allLeads = null, members = [], access = {}, capacity = {}, spend = {}, days = 30, now = Date.now(), targets = KPI_TARGETS } = {}) {
  const companyLeads = allLeads || leads;
  const range = resolveRange(String(days), now); // the same calendar days as «آخر ٣٠ يوم» in the other reports
  const recent = leads.filter((l) => l && !l.isArchived && inRange(leadCreatedMs(l), range));

  const reply = replyTally(recent, now); // utils/replyStats: the same definition as every other report
  const qualifiedLeads = recent.filter((l) => reachedAny(l, ['contacted', 'site_visit', 'negotiating', 'closing', 'closed']));
  const visitedLeads = recent.filter((l) => reachedAny(l, ['site_visit', 'negotiating', 'closing', 'closed']));
  const qualified = qualifiedLeads.length;
  const visited = visitedLeads.length;
  const decided = leads.filter((l) => l && !l.isArchived && ['closed', 'lost'].includes(l.status) && outcomeMs(l, l.status) >= now - 90 * DAY);
  const wonLeads = decided.filter((l) => l.status === 'closed');
  const won = wonLeads.length;

  const flow = flowReport(leads, { now });
  const org = members.length ? orgReport(companyLeads, members, access, capacity, { now }) : null;
  const month = marketingMonthly(companyLeads, spend, { months: 1, now }).rows[0];

  // The clients each card opens. The reply rate opens those answered late or still waiting; the load and the ad cost are
  // company-wide figures with no list of their own
  const behind = {
    replyOnTime: metricLeads(leads, range, 'late', now), qualifiedPct: qualifiedLeads, visitPct: visitedLeads, winRate: wonLeads,
    latePct: flowLeads(leads, 'late', { now }), idlePct: flowLeads(leads, 'idle', { now }), unassigned: flowLeads(leads, 'open', { owner: '—', now })
  };

  const raw = [
    { id: 'replyOnTime', group: 'speed', value: reply.judged ? reply.inTimePct : null, sample: reply.judged, unit: '%', note: `${shareText(reply.inTime, reply.judged)} اترد عليهم في الوقت` },
    { id: 'qualifiedPct', group: 'conversion', value: pct(qualified, recent.length), sample: recent.length, unit: '%', note: `${qualified} من ${recent.length} عميل وصل آخر ${days} يوم` },
    { id: 'visitPct', group: 'conversion', value: pct(visited, recent.length), sample: recent.length, unit: '%', note: `${visited} من ${recent.length} وصلوا لاجتماع أو معاينة` },
    { id: 'winRate', group: 'conversion', value: pct(won, decided.length), sample: decided.length, unit: '%', note: `${won} صفقة من ${decided.length} اتحسموا آخر 90 يوم` },
    { id: 'latePct', group: 'flow', value: flow.totals.open ? flow.totals.latePct : null, unit: '%', note: `${flow.totals.late} من ${flow.totals.open} عميل مفتوح` },
    { id: 'idlePct', group: 'flow', value: pct(flow.totals.idle, flow.totals.open), unit: '%', note: `${flow.totals.idle} عميل من غير لمسة 48 ساعة` },
    { id: 'loadPct', group: 'capacity', value: org && org.totals.capacity ? org.totals.pct : null, unit: '%', note: org ? `${org.totals.open} عميل من سعة ${org.totals.capacity}` : 'قايمة الفريق مش متاحة' },
    { id: 'unassigned', group: 'capacity', value: flow.owners.find((o) => o.id === '—')?.open ?? 0, unit: '', note: 'عملاء مفتوحين من غير مسؤول' },
    { id: 'costPerQualified', group: 'marketing', value: month && month.spend && month.adQualified ? month.costPerQualified : null, unit: 'ج', note: month && month.spend ? `صرف الشهر ${month.spend.toLocaleString('en-US')} ج · ${month.adQualified} مؤهل من الإعلانات` : 'صرف الشهر مش متسجّل' },
  ];
  // Too few clients behind a percentage: the number shows, without a verdict
  const items = raw.map((k) => ({ ...k, leads: behind[k.id] || null, target: targets[k.id] || null, colour: k.sample < MIN_RATE_SAMPLE ? 'none' : colourOf(k.value, targets[k.id]) }));
  const counts = items.reduce((c, k) => ({ ...c, [k.colour]: (c[k.colour] || 0) + 1 }), { good: 0, ok: 0, bad: 0, none: 0 });
  return { items, counts };
}
