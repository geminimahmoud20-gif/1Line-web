// =============================================================
//  Everything the summary, sales and team tabs show about one side (buyers or owners) in one range, so the tabs read the
//  same object and cannot drift apart. Pure: tests/unit/side-report.test.mjs
// =============================================================
import { periodMetrics, compareMetrics, dailySeries, cohortReports, sellerPerformance, insights, coverageNotes, biggestDrop, metricLeads, metricTasks, STAGE_LABELS } from './performanceReport.js';

const LEVEL = { urgent: 0, important: 1, info: 2, good: 3 };
const TASK_LISTS = new Set(['lateTasks', 'teamLateTasks', 'sellerLateTasks', 'tasksDone']);

/** { subset, tasks, metrics, funnel, sources, sellers, trend, prevTrend, prevFunnel, drop, notes, alerts } */
export function sideReport({ leads = [], tasks = [], range, prevRange = null, now = Date.now(), labels = STAGE_LABELS, isAr = true }) {
  const ids = new Set(leads.map((l) => l.id));
  const own = tasks.filter((t) => t?.leadId && ids.has(t.leadId));
  const cur = periodMetrics(leads, own, range, now);
  const prev = prevRange ? periodMetrics(leads, own, prevRange, now) : null;
  const { funnel, sources } = cohortReports(leads, range, now);
  const sellers = sellerPerformance(leads, own, range, now);
  const alerts = insights({ metrics: cur, prev, funnel, sources, sellers, leads, tasks: own, range, now, stageLabels: labels, limit: Infinity })
    .filter((f) => !f.seller) // slow sellers are compared side by side in the reply-speed card
    .sort((a, b) => LEVEL[a.level] - LEVEL[b.level]);
  return {
    subset: leads,
    tasks: own,
    metrics: compareMetrics(cur, prev),
    funnel,
    prevFunnel: prevRange ? cohortReports(leads, prevRange, now).funnel : null,
    sources,
    sellers,
    trend: dailySeries(leads, range),
    prevTrend: prevRange ? dailySeries(leads, prevRange) : null,
    drop: biggestDrop(funnel),
    notes: coverageNotes(cur, isAr),
    alerts
  };
}

/** The rows behind a number: { leads } or { tasks }. what: { id, key?, range? } (a chart point brings its own range) */
export function listBehind(what, { subset = [], tasks = [], range, now = Date.now() }) {
  const r = what.range || range;
  return TASK_LISTS.has(what.id)
    ? { tasks: metricTasks(tasks, r, what.id, now, what.key) }
    : { leads: metricLeads(subset, r, what.id, now, what.key) };
}

export const listSize = ({ leads, tasks, rows }) => (leads || tasks || rows || []).length;

const NOUNS = {
  lead: ['عميل', 'عملاء', 'client'],
  task: ['مهمة', 'مهام', 'task'],
  listing: ['عقار', 'عقارات', 'listing'],
  request: ['طلب', 'طلبات', 'request'],
  person: ['شخص', 'أشخاص', 'person'],
  area: ['منطقة', 'مناطق', 'area'],
  dept: ['قسم', 'أقسام', 'department']
};

/** «1 عميل», «3 عملاء», «12 عميل» */
export function countText(n, isAr = true, kind = 'lead') {
  const num = Number(n).toLocaleString('en-US');
  const [one, few, en] = NOUNS[kind] || NOUNS.lead;
  if (!isAr) return `${num} ${n === 1 ? en : kind === 'person' ? 'people' : `${en}s`}`;
  return `${num} ${n >= 3 && n <= 10 ? few : one}`;
}
