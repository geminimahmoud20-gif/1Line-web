// =============================================================
//  «مركز التقارير» beyond sales: the property portfolio, buyer demands, and the expat / trade-in
//  requests. Each takes a range ({ from, to } day keys, reportPeriods.js) for "new in the period" and
//  looks at the whole list for the rest. Pure: tests/unit/operations-report.test.mjs
// =============================================================
import { toMs } from './crmLeadViews.js';
import { getNormalizedPropertyStatus } from './crmLeadViews.js';
import { listingIssues, ISSUES } from './listingReview.js';
import { LANDING_KINDS } from './seoLanding.js';
import { median } from './marketStats.js';
import { inRange } from './reportPeriods.js';
import { blockedByApproval } from './publishApproval.js';

const DAY = 86_400_000;
const num = (v) => (typeof v === 'number' ? v : parseInt(String(v ?? '').replace(/[^\d]/g, ''), 10) || 0);
const createdMs = (r) => toMs(r?.createdAt) || toMs(r?.timestamp);
const top = (counts, k = 5) => Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, k).map(([id, count]) => ({ id, count }));

/** Counts of a list in two ranges, as { cur, prev, change, list } (list: the rows behind cur; `when` says which date counts, the creation date by default) */
const pair = (list, range, prevRange, when = createdMs) => {
  const rows = (r) => list.filter((x) => inRange(when(x), r));
  const now = rows(range);
  const cur = now.length;
  const prev = prevRange ? rows(prevRange).length : null;
  return { list: now, cur, prev, change: prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null };
};

/** The property portfolio: by status, by kind with the median price per m², by area, and what needs fixing */
export function portfolioReport(properties = [], { range, prevRange = null, now = Date.now(), areaNames = {}, staleDays = 60 } = {}) {
  const real = properties.filter((p) => p && !p.isDemo);
  // `approval`: waiting for or refused by the general manager, so not on the site whatever its status says
  const statusLists = { published: [], under_negotiation: [], sold: [], hidden: [], trash: [], approval: [] };
  for (const p of real) {
    const st = getNormalizedPropertyStatus(p);
    statusLists[st !== 'trash' && blockedByApproval(p) ? 'approval' : st].push(p);
  }
  const byStatus = Object.fromEntries(Object.entries(statusLists).map(([id, list]) => [id, list.length]));
  const live = statusLists.published;

  const kinds = LANDING_KINDS.map((kind) => {
    const list = live.filter((p) => kind.types.includes(p.type));
    const ppm = list.filter((p) => num(p.price) > 0 && num(p.size) > 0).map((p) => Math.round(num(p.price) / num(p.size)));
    return { slug: kind.slug, label: kind.the_ar, count: list.length, list, medianPpm: ppm.length >= 3 ? median(ppm) : 0, priced: ppm.length };
  }).filter((k) => k.count > 0).sort((a, b) => b.count - a.count);

  const areas = {};
  for (const p of live) areas[p.areaKey || '—'] = (areas[p.areaKey || '—'] || 0) + 1;

  const issueCounts = {};
  const incomplete = [];
  for (const p of live) {
    const issues = listingIssues(p).filter((i) => i !== 'legacy');
    if (issues.length) incomplete.push(p);
    for (const i of issues) issueCounts[i] = (issueCounts[i] || 0) + 1;
  }
  const stale = live.filter((p) => {
    const touched = toMs(p.updatedAt) || createdMs(p);
    return touched > 0 && now - touched > staleDays * DAY;
  });

  return {
    total: real.length - byStatus.trash,
    byStatus,
    // The listings behind each number, same length as the number
    lists: { ...statusLists, total: real.filter((p) => getNormalizedPropertyStatus(p) !== 'trash'), incomplete, stale },
    added: pair(real.filter((p) => getNormalizedPropertyStatus(p) !== 'trash'), range, prevRange),
    // sold in the period: only listings marked sold since the sale date started being recorded (soldAt) count
    soldIn: pair(real.filter((p) => getNormalizedPropertyStatus(p) === 'sold'), range, prevRange, (p) => toMs(p.soldAt)),
    soldWithDate: real.filter((p) => getNormalizedPropertyStatus(p) === 'sold' && toMs(p.soldAt) > 0).length,
    hasSoldDate: (p) => toMs(p.soldAt) > 0,
    kinds,
    areas: top(areas).map((a) => ({ ...a, label: areaNames[a.id] || (a.id === '—' ? 'من غير منطقة' : a.id), list: live.filter((p) => (p.areaKey || '—') === a.id) })),
    incomplete: incomplete.length,
    issues: top(issueCounts).map((i) => ({ ...i, label: ISSUES[i.id]?.ar || i.id })),
    stale: stale.length
  };
}

/** Buyer demands: new in the period, by status, the budgets behind the published ones, and where they ask */
export function demandsReport(demands = [], { range, prevRange = null, areaNames = {} } = {}) {
  const status = (d) => d.status || 'published';
  const published = demands.filter((d) => status(d) === 'published');
  const pending = demands.filter((d) => status(d) === 'pending');
  const archived = demands.filter((d) => status(d) === 'archived');
  const areaOf = (d) => d.areaKey || d.area || '—';
  const areas = {};
  const types = {};
  for (const d of published) {
    const a = areaOf(d);
    areas[a] = (areas[a] || 0) + 1;
    if (d.type) types[d.type] = (types[d.type] || 0) + 1;
  }
  const budgeted = published.filter((d) => num(d.budget) > 0);
  const budgets = budgeted.map((d) => num(d.budget));
  return {
    total: demands.length,
    pending: pending.length,
    published: published.length,
    archived: archived.length,
    lists: { total: demands, pending, published, archived, budgeted },
    added: pair(demands, range, prevRange),
    totalBudget: budgets.reduce((s, b) => s + b, 0),
    medianBudget: budgets.length >= 3 ? median(budgets) : 0,
    areas: top(areas).map((a) => ({ ...a, label: areaNames[a.id] || (a.id === '—' ? 'من غير منطقة' : a.id), list: published.filter((d) => areaOf(d) === a.id) })),
    types: top(types)
  };
}

// 'done' is how an expat visit ends (ExpatIntakePanels); a trade-in ends closed or rejected
const CLOSED = new Set(['done', 'closed', 'rejected']);
/** Expat inspections and trade-ins (each record carries `_kind`): new in the period, still open, and how long the open ones waited */
export function intakeReport(requests = [], { range, prevRange = null, now = Date.now() } = {}) {
  const row = (kind) => {
    const list = requests.filter((r) => r._kind === kind);
    const open = list.filter((r) => !CLOSED.has(r.status));
    const waits = open.map((r) => now - createdMs(r)).filter((w) => w > 0);
    return {
      kind,
      lists: { total: list, open },
      total: list.length,
      added: pair(list, range, prevRange),
      open: open.length,
      new: list.filter((r) => !r.status || r.status === 'new').length,
      oldestWaitDays: waits.length ? Math.floor(Math.max(...waits) / DAY) : 0
    };
  };
  return { expat: row('remote_inspections'), tradeIns: row('trade_ins') };
}
