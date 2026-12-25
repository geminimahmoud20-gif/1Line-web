// =============================================================
//  «تقارير الأداء» for the managers: any date range against another, a daily trend, how far clients get
//  through the stages (and how long it takes), how each source and each seller does, and a few findings.
//  Pure (tests/unit/performance-report.test.mjs); stage history (utils/stageHistory) says when each
//  stage was reached, and a client who never recorded one counts by the stage he is in.
// =============================================================
import { PIPELINE, STAGE_NAMES, STAGE_LIMIT_HOURS } from './stages.js';
import { leadCreatedMs, toMs, waitingMs, leadSourceKey, LEAD_SOURCES, lostReasonCounts } from './crmLeadViews.js';
import { reachedAny, msToReach, avgDays, outcomeMs } from './stageHistory.js';
import { replyState, replyTally, isJudged, isLateReply, median, pct, MIN_RATE_SAMPLE } from './replyStats.js';
import { bucketAt, cairoClock, overdueTasks } from './taskDue.js';
import { leadCommission } from './commission.js';
import { outcomesOf } from './stageGate.js';
import { dayOf, inRange, eachDay } from './reportPeriods.js';

export const ORDER = PIPELINE;
// Funnel steps: the shared stage names, with the viewing step said as «reached» (a client counts once he got there)
export const STAGE_LABELS = {
  ...Object.fromEntries(PIPELINE.map((id) => [id, STAGE_NAMES[id]])),
  site_visit: { ar: 'وصل لاجتماع / معاينة', en: 'Reached a meeting / viewing' },
  closing: { ar: 'إغلاق (توقيع وحجز)', en: 'Closing' },
};
// Same stage ids and order, worded for the supply side (an owner listing a unit, not a buyer looking
// for one) — the same wording KanbanPipeline.jsx already uses for its seller columns.
export const STAGE_LABELS_SELLER = {
  new: { ar: 'عروض بيع جديدة', en: 'New listings' },
  contacted: { ar: 'مؤهل (تأكيد العقار)', en: 'Qualified (verified)' },
  site_visit: { ar: 'معاينة وتثمين', en: 'Inspection & valuation' },
  negotiating: { ar: 'معروض للبيع وتفاوض', en: 'Listed & negotiating' },
  closing: { ar: 'إغلاق (توقيع عقد بيع)', en: 'Closing (sale contract)' },
  closed: { ar: 'تم البيع بنجاح', en: 'Closed (sold)' },
};
const from = (i) => ORDER.slice(i); // this stage or any later one
const VISITED = new Set(from(2));
// A client younger than the time allowed for the steps before a viewing could not have got there yet
const VIEWING_DUE_MS = (STAGE_LIMIT_HOURS.new + STAGE_LIMIT_HOURS.contacted) * 3600_000;

/** When the lead first entered any of these stages (ms), from its history, or 0 */
export function enteredAt(lead, stages) {
  const set = stages instanceof Set ? stages : new Set(stages);
  const hits = (Array.isArray(lead?.stageHistory) ? lead.stageHistory : []).filter((e) => e && set.has(e.s) && toMs(e.at));
  if (hits.length) return Math.min(...hits.map((e) => toMs(e.at)));
  // older client without history: the date it was closed or lost, when the lead has one
  if (set.has(lead?.status) && lead.status === 'closed') return toMs(lead.closedAt) || 0;
  if (set.has(lead?.status) && lead.status === 'lost') return toMs(lead.lostAt) || 0;
  return 0;
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────
//  Advanced report: any date range, compared with another, a daily trend, each seller, and a few
//  plain-language findings. Everything below takes a range ({ from, to } day keys, reportPeriods.js).
// ─────────────────────────────────────────────────────────────────────────────────────────────────
const live = (leads) => leads.filter((l) => l && !l.isArchived);
const createdIn = (l, range) => inRange(leadCreatedMs(l), range);
const enteredIn = (l, stages, range) => inRange(enteredAt(l, stages), range);
// Closed / lost: only while he still is, on the day it (last) happened
const isWon = (l) => l.status === 'closed';
const endedIn = (l, outcome, range) => inRange(outcomeMs(l, outcome), range);

/**
 * The headline numbers of one range.
 *  About the clients who ARRIVED in it: newLeads, conversionPct, and the reply numbers (judged, inTime, inTimePct, replied, medianReplyMs).
 *  About what HAPPENED in it, whenever the client arrived: viewings, closed, commission, lost, tasksDone.
 *  undated…: clients in that state with no recorded date, so in no period at all; the screens say how many.
 */
export function periodMetrics(leads = [], tasks = [], range, now = Date.now()) {
  const all = live(leads);
  const fresh = all.filter((l) => createdIn(l, range));
  const reply = replyTally(fresh, now);
  const closedNow = all.filter((l) => endedIn(l, 'closed', range));
  const newLeads = fresh.length;
  const converted = fresh.filter(isWon).length;
  const known = all.filter((l) => dayOf(leadCreatedMs(l)) <= range.to);
  return {
    newLeads,
    replied: reply.replied,
    judged: reply.judged,
    inTime: reply.inTime,
    inTimePct: reply.inTimePct,
    medianReplyMs: reply.medianReplyMs,
    viewings: all.filter((l) => enteredIn(l, VISITED, range)).length,
    closed: closedNow.length,
    lost: all.filter((l) => endedIn(l, 'lost', range)).length,
    commission: closedNow.reduce((s, l) => s + leadCommission(l).gross, 0),
    converted,
    conversionPct: pct(converted, newLeads),
    tasksDone: tasks.filter((t) => t.status === 'done' && inRange(toMs(t.doneAt), range)).length,
    undatedViewings: known.filter((l) => reachedAny(l, VISITED) && !enteredAt(l, VISITED)).length,
    undatedClosed: known.filter((l) => isWon(l) && !outcomeMs(l, 'closed')).length,
    undatedLost: known.filter((l) => l.status === 'lost' && !outcomeMs(l, 'lost')).length,
    // Archived by hand (test or repeated requests); a client merged into another is still counted through the other
    archived: leads.filter((l) => l && l.isArchived && !l.mergedInto && createdIn(l, range)).length
  };
}

/** What the numbers above leave out, in words, so a missing client is explained and not a surprise */
export function coverageNotes(m, isAr = true) {
  const undated = [
    [m.undatedViewings, 'وصل لمعاينة', 'reached a viewing'],
    [m.undatedClosed, 'اتقفل', 'closed'],
    [m.undatedLost, 'اتخسر', 'lost']
  ].filter(([count]) => count > 0);
  const out = [];
  if (undated.length) {
    out.push(isAr
      ? `عملاء تاريخ مرحلتهم مش متسجّل، فمش محسوبين في أي فترة: ${undated.map(([count, ar]) => `${count} ${ar}`).join(' · ')}.`
      : `Clients with no recorded stage date, so counted in no period: ${undated.map(([count, , en]) => `${count} ${en}`).join(' · ')}.`);
  }
  if (m.archived > 0) out.push(isAr ? `${m.archived} عميل من الفترة في الأرشيف ومش محسوبين.` : `${m.archived} archived clients from this period are left out.`);
  return out;
}

/** Tasks tied to none of these clients (no client, or one not on the list): the per-client reports leave them out, so they say how many */
export function looseTasks(tasks = [], leads = [], now = Date.now()) {
  const ids = new Set(leads.map((l) => String(l?.id)));
  const open = tasks.filter((t) => t && t.status !== 'done' && !(t.leadId && ids.has(String(t.leadId))));
  return { open: open.length, overdue: overdueTasks(open, now).length };
}

/** For every metric: { cur, prev, change } (change in %, null when there was nothing before) */
export function compareMetrics(cur, prev) {
  const out = {};
  for (const k of Object.keys(cur)) {
    const c = cur[k];
    const p = prev ? prev[k] : null;
    out[k] = { cur: c, prev: p, change: p > 0 ? Math.round(((c - p) / p) * 100) : null };
  }
  return out;
}

/** Per day (or per week for a long range): new clients and closed deals, for the trend chart */
export function dailySeries(leads = [], range) {
  const all = live(leads);
  const days = eachDay(range.from, range.to);
  const step = days.length > 62 ? 7 : 1;
  const idx = new Map();
  days.forEach((d, i) => idx.set(d, Math.floor(i / step)));
  const buckets = Array.from({ length: Math.ceil(days.length / step) }, (_, i) => ({ day: days[i * step], newLeads: 0, closed: 0 }));
  for (const l of all) {
    if (createdIn(l, range)) buckets[idx.get(dayOf(leadCreatedMs(l)))].newLeads += 1;
    if (endedIn(l, 'closed', range)) buckets[idx.get(dayOf(outcomeMs(l, 'closed')))].closed += 1;
  }
  return { step, buckets };
}

/** How many of these clients got as far as stage `i` of ORDER; the last one only counts deals that are still closed */
const reachedStage = (list, i) => (i === 0 ? list : list.filter((l) => (ORDER[i] === 'closed' ? isWon(l) : reachedAny(l, from(i)))));

/** The funnel and the sources for the clients that arrived in a range (all of it is about them, whenever it happened) */
export function cohortReports(leads = [], range, now = Date.now()) {
  const list = live(leads).filter((l) => createdIn(l, range));
  const total = list.length;
  const rows = ORDER.map((id, i) => {
    const reached = reachedStage(list, i);
    return { id, reached: reached.length, avgDays: i === 0 ? 0 : avgDays(reached.map((l) => msToReach(l, from(i)))) };
  }).map((r, i, all) => ({ ...r, ofAll: pct(r.reached, total), ofPrevious: i === 0 ? 100 : pct(r.reached, all[i - 1].reached) }));
  const lostList = list.filter((l) => l.status === 'lost');
  const top = Object.entries(lostReasonCounts(lostList)).sort((a, b) => b[1] - a[1])[0];
  const sources = new Map();
  for (const l of list) {
    const id = leadSourceKey(l);
    const r = sources.get(id) || { id, label: LEAD_SOURCES.find((s) => s.id === id)?.ar || id, leads: 0, list: [], due: 0, visits: 0, closed: 0 };
    r.leads += 1;
    r.list.push(l);
    if (now - leadCreatedMs(l) >= VIEWING_DUE_MS) r.due += 1;
    if (reachedAny(l, VISITED)) r.visits += 1;
    if (isWon(l)) r.closed += 1;
    sources.set(id, r);
  }
  return {
    funnel: { total, rows, lost: lostList.length, topLostReason: top ? { id: top[0], count: top[1] } : null },
    sources: [...sources.values()].map(({ list: own, ...r }) => ({ ...r, ...replyTally(own, now), visitPct: pct(r.visits, r.leads) })).sort((a, b) => b.leads - a.leads)
  };
}

/**
 * Per salesperson: the clients of the range they hold now (how fast they replied, how many reached a viewing, `won` of them),
 * the deals they closed in the range and what those paid (adding up to the headline number), and their tasks.
 */
export function sellerPerformance(leads = [], tasks = [], range, now = Date.now()) {
  const rows = new Map();
  const get = (uid, name) => {
    const key = uid || name || '—';
    if (!rows.has(key)) rows.set(key, { key, uid: uid || '', name: name || '', leads: 0, list: [], visits: 0, won: 0, viewings: 0, closed: 0, commission: 0, tasksDone: 0, tasksOpen: 0, tasksOverdue: 0 });
    const r = rows.get(key);
    if (name && !r.name) r.name = name;
    return r;
  };
  for (const l of live(leads)) {
    const arrived = createdIn(l, range);
    const closed = endedIn(l, 'closed', range);
    const viewed = enteredIn(l, VISITED, range);
    if (!arrived && !closed && !viewed) continue;
    const r = get(l.ownerUid, l.ownerName || l.claimedBy);
    if (closed) { r.closed += 1; r.commission += leadCommission(l).gross; }
    if (viewed) r.viewings += 1;
    if (!arrived) continue;
    r.leads += 1;
    r.list.push(l);
    if (reachedAny(l, VISITED)) r.visits += 1;
    if (isWon(l)) r.won += 1;
  }
  const clock = cairoClock(now);
  for (const t of tasks) {
    if (!t?.assigneeUid) continue;
    const r = get(t.assigneeUid, t.assigneeName);
    if (t.status === 'done') { if (inRange(toMs(t.doneAt), range)) r.tasksDone += 1; }
    else {
      r.tasksOpen += 1;
      if (bucketAt(t, clock) === 'overdue') r.tasksOverdue += 1;
    }
  }
  return [...rows.values()]
    .filter((r) => r.leads || r.closed || r.viewings || r.tasksDone || r.tasksOpen)
    .map(({ list, ...r }) => ({ ...r, ...replyTally(list, now), visitPct: pct(r.visits, r.leads) }))
    .sort((a, b) => b.closed - a.closed || b.leads - a.leads);
}

const WEEKDAYS = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];

/**
 * A handful of plain findings for the manager, most urgent first: [{ tone: 'warn'|'good'|'info', text, live? }].
 * `live` ones are how things stand this minute (who is waiting, what is late), whatever the chosen period.
 * Each needs enough clients behind it to mean something; nothing is said about a handful of leads.
 */
export function insights({ metrics, prev, funnel, sources = [], sellers = [], leads = [], tasks = [], range, now = Date.now(), stageLabels = STAGE_LABELS } = {}) {
  const out = [];
  const warn = (text) => out.push({ tone: 'warn', text });
  const good = (text) => out.push({ tone: 'good', text });
  const info = (text) => out.push({ tone: 'info', text });
  const all = live(leads);

  const standing = (text) => out.push({ tone: 'warn', text, live: true });
  // A logged «لم يرد» is a try, so «محدش كلّمهم» would be wrong about that client
  const tried = (l) => outcomesOf(l).length > 0;
  const idle = all.filter((l) => waitingMs(l, now) > 24 * 3600_000 && !tried(l)).length;
  if (idle >= 1) standing(`${idle} عميل جديد عدّى عليهم أكتر من ٢٤ ساعة ولسه محدش كلّمهم.`);
  const late = overdueTasks(tasks, now).length;
  if (late >= 1) standing(`${late} مهمة متأخرة عن ميعادها.`);

  if (metrics) {
    const of = `${metrics.inTimePct}% (${metrics.inTime} من ${metrics.judged})`;
    if (metrics.judged >= MIN_RATE_SAMPLE && metrics.inTimePct < 60) warn(`الرد في الميعاد ${of} بس — العملاء بيستنّوا أكتر من اللازم.`);
    else if (metrics.judged >= MIN_RATE_SAMPLE && metrics.inTimePct >= 85) good(`الرد في الميعاد ${of} — فريقك سريع.`);
  }
  if (metrics && prev) {
    if (prev.newLeads >= 5 && metrics.newLeads <= prev.newLeads * 0.7) warn(`العملاء الجدد قلّوا ${Math.round((1 - metrics.newLeads / prev.newLeads) * 100)}% عن الفترة المقارنة.`);
    if (prev.newLeads >= 5 && metrics.newLeads >= prev.newLeads * 1.3) good(`العملاء الجدد زادوا ${Math.round((metrics.newLeads / prev.newLeads - 1) * 100)}% عن الفترة المقارنة.`);
    if (prev.closed >= 2 && metrics.closed < prev.closed) info(`الصفقات المقفولة نزلت من ${prev.closed} لـ ${metrics.closed}.`);
  }
  for (const s of sources) {
    if (s.due >= 5 && s.visits === 0) warn(`«${s.label}» جابوا ${s.leads} عميل ومحدش وصل لمعاينة — راجع جودتهم أو سرعة الرد عليهم.`);
  }
  const best = sources.filter((s) => s.leads >= 5).sort((a, b) => b.visitPct - a.visitPct)[0];
  if (best && best.visitPct >= 25) good(`أفضل مصدر: «${best.label}» — ${best.visitPct}% من عملائه وصلوا لمعاينة.`);
  for (const s of sellers) {
    if (s.judged >= MIN_RATE_SAMPLE && s.inTimePct < 50 && s.name) warn(`${s.name} بيرد في الميعاد ${s.inTimePct}% بس (${s.inTime} من ${s.judged} عميل).`);
  }
  if (funnel?.rows) {
    const drop = funnel.rows.slice(1).filter((r, i) => funnel.rows[i].reached >= 5).sort((a, b) => a.ofPrevious - b.ofPrevious)[0];
    if (drop && drop.ofPrevious < 50) info(`أكبر تسرّب عند «${(stageLabels[drop.id] || STAGE_LABELS[drop.id]).ar}»: ${drop.ofPrevious}% بس من اللي قبلها وصلوا.`);
    if (funnel.topLostReason && funnel.lost >= 5 && funnel.topLostReason.count / funnel.lost >= 0.4) {
      info(`أكتر سبب خسارة: ${funnel.topLostReason.count} من ${funnel.lost} (${Math.round((funnel.topLostReason.count / funnel.lost) * 100)}%).`);
    }
  }
  if (range) {
    const byDay = new Array(7).fill(0);
    for (const l of all.filter((x) => createdIn(x, range))) {
      const d = dayOf(leadCreatedMs(l));
      if (d) byDay[new Date(`${d}T12:00:00Z`).getUTCDay()] += 1;
    }
    const total = byDay.reduce((a, b) => a + b, 0);
    const top = byDay.indexOf(Math.max(...byDay));
    if (total >= 14 && byDay[top] / total >= 0.25) info(`أكتر يوم بييجي فيه عملاء: ${WEEKDAYS[top]} (${byDay[top]} من ${total}).`);
  }
  const rank = { warn: 0, good: 1, info: 2 };
  return out.sort((a, b) => rank[a.tone] - rank[b.tone]).slice(0, 8);
}

/** The clients behind one headline number of periodMetrics, so a manager can open the list behind it */
export function metricLeads(leads = [], range, id, now = Date.now()) {
  const all = live(leads);
  const arrived = (test) => all.filter((l) => createdIn(l, range) && test(replyState(l, now)));
  switch (id) {
    case 'newLeads': return all.filter((l) => createdIn(l, range));
    case 'replied': return arrived((r) => r.ms >= 0);
    case 'late': return arrived((r) => isLateReply(r.state));
    case 'judged': return arrived((r) => isJudged(r.state));
    case 'converted': return all.filter((l) => createdIn(l, range) && isWon(l));
    case 'viewings': return all.filter((l) => enteredIn(l, VISITED, range));
    case 'closed': return all.filter((l) => endedIn(l, 'closed', range));
    case 'lost': return all.filter((l) => endedIn(l, 'lost', range));
    default: return [];
  }
}

/** The funnel step where the most clients fall out (needs 5+ clients at the step before), or null */
export function biggestDrop(funnel) {
  const rows = funnel?.rows || [];
  let best = null;
  for (let i = 1; i < rows.length; i += 1) {
    if (rows[i - 1].reached < 5) continue;
    const lostHere = rows[i - 1].reached - rows[i].reached;
    if (!best || rows[i].ofPrevious < best.ofPrevious) best = { id: rows[i].id, from: rows[i - 1].id, ofPrevious: rows[i].ofPrevious, lostHere };
  }
  return best;
}

/**
 * The team against its own average: { avg: { inTimePct, closePct, medianReplyMs }, rows: [{ ...seller, closePct, flags }] }.
 * A flag says where someone needs help, only with enough clients behind it to mean something.
 */
export function teamComparison(sellers = []) {
  const people = sellers.filter((s) => s.leads > 0 || s.closed > 0 || s.tasksOpen > 0 || s.tasksDone > 0);
  // From the clients themselves, not from each seller's rounded percentage or the middle of their middles
  const sum = (k) => people.reduce((a, s) => a + (s[k] || 0), 0);
  const avg = {
    judged: sum('judged'),
    inTime: sum('inTime'),
    inTimePct: pct(sum('inTime'), sum('judged')),
    closePct: pct(sum('won'), sum('leads')),
    medianReplyMs: median(people.flatMap((s) => s.replyMs || []))
  };
  const rows = people.map((s) => {
    const closePct = pct(s.won, s.leads);
    const flags = [];
    if (s.judged >= MIN_RATE_SAMPLE && s.inTimePct < avg.inTimePct - 15) flags.push('slow_reply');
    if (s.leads >= 8 && s.won === 0 && s.closed === 0 && avg.closePct > 0) flags.push('no_close');
    if (s.tasksOverdue >= 3) flags.push('late_tasks');
    return { ...s, closePct, flags };
  });
  return { avg, rows };
}
