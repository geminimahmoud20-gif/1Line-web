// =============================================================
//  «أداء البياعين»: per person (or team) that leads are assigned to, how fast they reply, how many
//  clients reach a visit and close, and what is waiting on them right now. Pure,
//  tests/unit/seller-report.test.mjs runs it.
// =============================================================
import { leadCreatedMs, waitingMs, responseSlaMs, isOverdue, localDayKey } from './crmLeadViews.js';
import { assigneeValue, isPersonValue } from './assignees.js';
import { reachedAny, outcomeMs } from './stageHistory.js';
import { replyTally } from './replyStats.js';
import { inRange } from './reportPeriods.js';

const CONTACTED = new Set(['contacted', 'site_visit', 'negotiating', 'closing', 'closed']);
const VISITED = new Set(['site_visit', 'negotiating', 'closing', 'closed']);

const isOpen = (l) => !l.isArchived && l.status !== 'lost' && l.status !== 'closed';

/**
 * Rows for the report, most closings then most visits first.
 * @param {object[]} leads
 * @param {{range?: {from: string, to: string}|null, days?: number, now?: number, deskLabel?: (value: string) => string}} opts
 *   `range` (a reportPeriods.js day range) takes over `days` when given.
 */
export function sellerReport(leads = [], { range = null, days = 0, now = Date.now(), deskLabel = (v) => v } = {}) {
  const since = days > 0 ? now - days * 86400000 : 0;
  const rows = new Map();
  const inPeriod = (ms) => (range ? inRange(ms, range) : ms >= since);
  const ended = (l, outcome) => l.status === outcome && (range || since ? inPeriod(outcomeMs(l, outcome)) : true);
  for (const l of leads) {
    if (!l || l.isArchived) continue;
    const arrived = inPeriod(leadCreatedMs(l));
    const closed = ended(l, 'closed');
    const lost = ended(l, 'lost');
    if (!arrived && !closed && !lost) continue;
    const value = assigneeValue(l);
    const row = rows.get(value) || {
      value,
      person: isPersonValue(value),
      label: isPersonValue(value) ? (l.ownerName || l.claimedBy || '') : deskLabel(value),
      leads: 0, contacted: 0, visits: 0, closed: 0, lost: 0, list: [], waiting: 0, late: 0, overdue: 0
    };
    rows.set(value, row);
    // Deals count on the day they closed, like the headline number; the rest is about the clients who arrived
    if (closed) row.closed += 1;
    if (lost) row.lost += 1;
    if (!arrived) continue;
    row.leads += 1;
    row.list.push(l);
    if (reachedAny(l, CONTACTED)) row.contacted += 1;
    if (reachedAny(l, VISITED)) row.visits += 1;
    if (waitingMs(l, now) > 0) {
      row.waiting += 1;
      if (waitingMs(l, now) > responseSlaMs(l)) row.late += 1;
    }
    if (isOpen(l) && isOverdue(l, localDayKey(now))) row.overdue += 1;
  }
  return [...rows.values()]
    .map(({ list, ...r }) => ({
      ...r,
      ...replyTally(list, now),
      visitRate: r.leads ? Math.round((r.visits / r.leads) * 100) : 0
    }))
    .sort((a, b) => b.closed - a.closed || b.visits - a.visits || b.leads - a.leads);
}
