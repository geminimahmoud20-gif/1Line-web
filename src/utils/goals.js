// =============================================================
//  Monthly goals: what the team and each salesperson aim for this month (new clients, viewings, deals,
//  commission), how far they are, and whether the pace will reach it. Targets are tracked separately for
//  buyer clients and owner/seller offers (never mixed), saved as
//  crm_goals/current { team: { capacity?, buyer: { key: n }, seller: { key: n } },
//                       people: { uid: { capacity?, buyer: {...}, seller: {...} } } } and repeat every month.
//  An older saved doc has no buyer/seller split (flat keys at the top) — that's read as the buyer side,
//  since that's what it meant before the split; the seller side starts empty until targets are set for it.
//  Actuals are counted on the day each thing happened, from the 1st of the month (Cairo) until today.
//  Pure: tests/unit/goals.test.mjs
// =============================================================
import { leadCreatedMs, isSellerLead } from './crmLeadViews.js';
import { leadCommission } from './commission.js';
import { outcomeMs } from './stageHistory.js';
import { enteredAt } from './performanceReport.js';
import { dayOf, inRange } from './reportPeriods.js';
import { cleanPlan } from './yearPlan.js';

export const GOAL_KEYS = [
  { id: 'leads', ar: 'عملاء جدد', en: 'New clients' },
  { id: 'viewings', ar: 'وصلوا للمعاينة', en: 'Reached a viewing' },
  { id: 'closed', ar: 'صفقات', en: 'Deals' },
  { id: 'commission', ar: 'عمولة (ج)', en: 'Commission (EGP)', money: true }
];
export const SIDES = [
  { id: 'buyer', ar: 'عملاء الشراء', en: 'Buyer clients' },
  { id: 'seller', ar: 'عروض البيع (الملاك)', en: 'Sell offers (owners)' }
];
const VISITED = ['site_visit', 'negotiating', 'closing', 'closed'];

/** Month to date in Cairo: { from, to, day (of the month), days (in the month) } */
export function monthWindow(now = Date.now()) {
  const to = dayOf(now);
  const [y, m, d] = to.split('-').map(Number);
  return { from: `${to.slice(0, 7)}-01`, to, day: d, days: new Date(Date.UTC(y, m, 0)).getUTCDate() };
}

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const num = (v) => {
  const text = String(v ?? '').replace(/[٠-٩]/g, (d) => ARABIC_DIGITS.indexOf(d)).replace(/[,،\s]/g, '');
  const n = Math.round(Number(text));
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** How many open clients a person can hold at once (utils/orgReport). Saved beside the goals, shared across sides. */
export const CAPACITY_KEY = 'capacity';

/** Only known keys, positive whole numbers; empty ones dropped */
export function cleanTargets(raw = {}) {
  const out = {};
  for (const id of [...GOAL_KEYS.map((k) => k.id), CAPACITY_KEY]) if (num(raw?.[id]) > 0) out[id] = num(raw[id]);
  return out;
}
const cleanCounts = (raw = {}) => {
  const out = {};
  for (const k of GOAL_KEYS) if (num(raw?.[k.id]) > 0) out[k.id] = num(raw[k.id]);
  return out;
};
const cleanCapacity = (raw) => (num(raw?.[CAPACITY_KEY]) > 0 ? { [CAPACITY_KEY]: num(raw[CAPACITY_KEY]) } : {});

/** A flat old-shape target object (no buyer/seller sub-objects) is read as the buyer side */
function sidesOf(raw = {}) {
  const hasSides = raw && (raw.buyer || raw.seller);
  const buyer = cleanCounts(hasSides ? raw.buyer : raw);
  const seller = cleanCounts(raw?.seller);
  const out = {};
  if (Object.keys(buyer).length) out.buyer = buyer;
  if (Object.keys(seller).length) out.seller = seller;
  return out;
}

export function normalizeGoals(raw) {
  const people = {};
  for (const [uid, t] of Object.entries(raw?.people || {})) {
    const clean = { ...sidesOf(t), ...cleanCapacity(t) };
    if (Object.keys(clean).length) people[uid] = clean;
  }
  // The year plan, its locked baseline snapshot, and the daily contact target are kept on the team entry
  const plan = cleanPlan(raw?.team?.plan);
  const planBaseline = cleanPlan(raw?.team?.planBaseline);
  const daily = num(raw?.team?.activity?.contactsPerDay);
  return {
    team: {
      ...sidesOf(raw?.team),
      ...cleanCapacity(raw?.team),
      ...(Object.keys(plan).length ? { plan } : {}),
      ...(Object.keys(planBaseline).length ? { planBaseline } : {}),
      ...(daily ? { activity: { contactsPerDay: daily } } : {})
    },
    people
  };
}

// What puts a client in each number; the count and the list behind it (goalLeads) both read this
const COUNTS = {
  leads: (l, win) => inRange(leadCreatedMs(l), win),
  viewings: (l, win) => inRange(enteredAt(l, VISITED), win),
  closed: (l, win) => inRange(outcomeMs(l, 'closed'), win),
  commission: (l, win) => inRange(outcomeMs(l, 'closed'), win)
};
const goalSide = (l) => (isSellerLead(l) ? 'seller' : 'buyer');

/** The clients behind one goal's number (for the commission: the deals that paid it); uid keeps one person's */
export function goalLeads(leads = [], sideId, key, { uid = '', now = Date.now() } = {}) {
  const win = monthWindow(now);
  return leads.filter((l) => l && !l.isArchived && goalSide(l) === sideId && (!uid || l.ownerUid === uid) && Boolean(COUNTS[key]?.(l, win)));
}

const emptyCount = () => ({ leads: 0, viewings: 0, closed: 0, commission: 0 });
const add = (acc, l, win) => {
  for (const id of ['leads', 'viewings', 'closed']) if (COUNTS[id](l, win)) acc[id] += 1;
  if (COUNTS.commission(l, win)) acc.commission += leadCommission(l).gross;
};

/** This month's counts per side, for the whole team and per owner: { team: { buyer, seller }, people: { uid: { name, buyer, seller } } } */
export function monthActuals(leads = [], now = Date.now()) {
  const win = monthWindow(now);
  const team = { buyer: emptyCount(), seller: emptyCount() };
  const people = {};
  for (const l of leads) {
    if (!l || l.isArchived) continue;
    const side = goalSide(l);
    add(team[side], l, win);
    if (l.ownerUid) {
      const p = people[l.ownerUid] || { name: l.ownerName || '', buyer: emptyCount(), seller: emptyCount() };
      if (l.ownerName && !p.name) p.name = l.ownerName;
      add(p[side], l, win);
      people[l.ownerUid] = p;
    }
  }
  return { team, people };
}

/**
 * One goal against its pace: { pct, expectedPct, projected, status }. The pace is the share of the month
 * gone; 'done' once reached, else 'ahead' (10+ points above the pace), 'on', or 'behind' (10+ below).
 */
export function paceOf(actual, target, win) {
  if (!(target > 0)) return null;
  const pct = Math.round((actual / target) * 100);
  const expectedPct = Math.round((win.day / win.days) * 100);
  const projected = Math.round((actual / Math.max(1, win.day)) * win.days);
  const status = actual >= target ? 'done' : pct >= expectedPct + 10 ? 'ahead' : pct >= expectedPct - 10 ? 'on' : 'behind';
  return { actual, target, pct, expectedPct, projected, status };
}

const rowsOf = (targets, actual, win) => GOAL_KEYS
  .map((k) => ({ key: k.id, ...paceOf(actual?.[k.id] || 0, targets?.[k.id] || 0, win) }))
  .filter((r) => r.target > 0);

/**
 * { win, buyer: { team: rows, people: [{uid,name,rows}] }, seller: {...} } for goals + leads,
 * split by client type; people with no target (on that side) are left out of that side's list.
 */
export function goalProgress(leads, goals, now = Date.now()) {
  const win = monthWindow(now);
  const g = normalizeGoals(goals);
  const act = monthActuals(leads, now);
  const bySide = (sideId) => ({
    team: rowsOf(g.team?.[sideId], act.team[sideId], win),
    people: Object.entries(g.people)
      .map(([uid, t]) => ({ uid, name: act.people[uid]?.name || '', rows: rowsOf(t?.[sideId], act.people[uid]?.[sideId], win) }))
      .filter((p) => p.rows.length)
  });
  return { win, buyer: bySide('buyer'), seller: bySide('seller') };
}

/** A person's own rows on each side (what a salesperson sees about themselves); sides with nothing set are left out */
export const myGoalRows = (leads, goals, uid, now = Date.now()) => {
  const p = goalProgress(leads, goals, now);
  return SIDES
    .map((side) => ({ side, rows: p[side.id].people.find((x) => x.uid === uid)?.rows || [] }))
    .filter((s) => s.rows.length);
};

export const STATUS_LABEL = {
  done: { ar: 'تحقق ✓', en: 'Reached' },
  ahead: { ar: 'سابق الإيقاع', en: 'Ahead' },
  on: { ar: 'على الإيقاع', en: 'On pace' },
  behind: { ar: 'متأخر عن الإيقاع', en: 'Behind pace' }
};
