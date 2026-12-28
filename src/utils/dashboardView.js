// =============================================================
//  What the dashboard's charts and trend figures show: this calendar month so far against the same
//  number of days of the month before, a daily series for the sparklines, the funnel and the sources of
//  the clients who arrived in that window, and the sellers' league. It only gathers what
//  utils/performanceReport already computes for the reports (one source of numbers), for a desk agent
//  only their own desk. Pure: tests/unit/dashboard-view.test.mjs
// =============================================================
import { periodMetrics, compareMetrics, dailySeries, cohortReports, sellerPerformance, STAGE_LABELS, STAGE_LABELS_SELLER } from './performanceReport.js';
import { addDays, comparisonRange, resolveRange } from './reportPeriods.js';
import { LEAD_SOURCES, isSellerLead, isBuyerLead } from './crmLeadViews.js';

/** Fewer arrivals than this and a funnel or a source split says nothing (the charts say so instead of drawing it) */
export const MIN_FOR_CHARTS = 5;
export const MAX_SOURCE_SLICES = 4;

const sourceName = (id, fallback, isAr) => {
  const s = LEAD_SOURCES.find((x) => x.id === id);
  return s ? (isAr ? s.ar : s.en) : fallback || id;
};

/** The first `MAX_SOURCE_SLICES` sources by clients, the rest as one «أخرى» slice; each with its share */
export function sourceSlices(sources = [], isAr = true) {
  const total = sources.reduce((s, r) => s + r.leads, 0);
  if (!total) return [];
  const sorted = [...sources].sort((a, b) => b.leads - a.leads);
  const head = sorted.slice(0, MAX_SOURCE_SLICES).map((r) => ({ id: r.id, label: sourceName(r.id, r.label, isAr), value: r.leads }));
  const rest = sorted.slice(MAX_SOURCE_SLICES).reduce((s, r) => s + r.leads, 0);
  const slices = rest > 0 ? [...head, { id: 'other', label: isAr ? 'أخرى' : 'Other', value: rest }] : head;
  return slices.map((s) => ({ ...s, pct: Math.round((s.value / total) * 100) }));
}

/** `cohortReports(...).funnel` rows into the { id, label, value, ofAll, ofPrevious } shape a BarList takes */
const rowsOf = (cohort, labels, isAr) => cohort.funnel.rows.map((r) => ({
  id: r.id,
  label: (labels[r.id] || {})[isAr ? 'ar' : 'en'] || r.id,
  value: r.reached,
  ofAll: r.ofAll,
  ofPrevious: r.ofPrevious
}));

/**
 * @param leads  the clients loaded in the CRM
 * @param opts   { now, scopeDesk (a desk agent sees only their desk), trendDays (default 14), isAr }
 */
export function dashboardView(allLeads = [], { now = Date.now(), scopeDesk = null, trendDays = 14, isAr = true } = {}) {
  const leads = scopeDesk ? allLeads.filter((l) => l && l.assignedTo === scopeDesk) : allLeads.filter(Boolean);
  // A buyer looking for a unit and an owner listing one are two different questions; pooled together,
  // "66 new clients" or "9.2h first reply" could really be mostly owners. Same split the funnel below
  // and the Kanban board already use (utils/crmLeadViews), applied to the headline counts too.
  const buyerLeads = leads.filter((l) => isBuyerLead(l));

  // This calendar month to date, against the same number of days of the month before (utils/reportPeriods,
  // the same "الشهر ده" preset مركز التقارير offers) — not a rolling last-30-days window, so the figures
  // read the same as any other monthly report and reset with the calendar, not with today's date.
  const range = resolveRange('month', now);
  const prevRange = comparisonRange(range, 'previous', { now });

  const cur = periodMetrics(buyerLeads, [], range, now);
  const prev = periodMetrics(buyerLeads, [], prevRange, now);
  const cmp = compareMetrics(cur, prev);

  const series = dailySeries(buyerLeads, { from: addDays(range.to, -(trendDays - 1)), to: range.to }).buckets;
  const cohort = cohortReports(leads, range, now);
  const funnelRows = rowsOf(cohort, STAGE_LABELS, isAr);
  const sellers = scopeDesk ? [] : sellerPerformance(leads, [], range, now).filter((s) => s.leads || s.closed).slice(0, 5);

  const buyerCohort = cohortReports(buyerLeads, range, now);
  const sellerCohort = cohortReports(leads.filter((l) => isSellerLead(l)), range, now);

  return {
    range,
    days: range.days,
    metrics: cur,
    change: cmp,
    series,
    trend: { newLeads: series.map((b) => b.newLeads), closed: series.map((b) => b.closed) },
    funnel: { rows: funnelRows, total: cohort.funnel.total, lost: cohort.funnel.lost },
    funnelBuyer: { rows: rowsOf(buyerCohort, STAGE_LABELS, isAr), total: buyerCohort.funnel.total, lost: buyerCohort.funnel.lost },
    funnelSeller: { rows: rowsOf(sellerCohort, STAGE_LABELS_SELLER, isAr), total: sellerCohort.funnel.total, lost: sellerCohort.funnel.lost },
    sources: sourceSlices(cohort.sources, isAr),
    sellers,
    enough: cohort.funnel.total >= MIN_FOR_CHARTS,
    enoughBuyer: buyerCohort.funnel.total >= MIN_FOR_CHARTS,
    enoughSeller: sellerCohort.funnel.total >= MIN_FOR_CHARTS
  };
}
