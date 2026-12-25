// =============================================================
//  Auto-assign a new client to a salesperson: the rules, pure (tests/unit/assign-core.test.mjs).
//  A client from the website lands on a team's queue (the browser can't see the other leads, so its
//  round-robin can't balance). Right after it is saved, api/assign.js picks the person on that team
//  with the fewest open clients and gives the client to them, so someone owns it in seconds.
// =============================================================

/** Only a client this fresh is assigned automatically */
import { logsOf } from '../src/utils/leadHistoryMerge.js';
export const FRESH_MS = 20 * 60 * 1000;
export const MAX_OPEN_COUNT = 300;

const hasOwner = (l) => Boolean(l.ownerUid || l.ownerName || l.claimedBy);

/** A fresh, still-new client nobody owns yet (staff-made and already-worked clients are left alone) */
export function eligible(lead, now = Date.now()) {
  if (!lead || lead.isArchived || hasOwner(lead)) return false;
  if (lead.status && lead.status !== 'new') return false;
  const created = Date.parse(lead.createdAt || lead.timestamp || '');
  return Boolean(created) && now - created >= 0 && now - created <= FRESH_MS;
}

/** People who work clients day to day: can edit leads, but are not managers or admins, and are on a team */
export function sellersOf(members = []) {
  return members.filter((m) => m && !m.disabled && m.uid && m.role !== 'super_admin'
    && Array.isArray(m.perms) && m.perms.includes('ld.edit')
    && !m.perms.includes('ld.manage') && !m.perms.includes('*')
    && m.desk);
}

/**
 * How loaded a salesperson is: their open clients, and the clients still waiting for a first reply count three
 * times as much (a person with five untouched clients is busier than one with five clients being worked).
 * `open` = open clients, `fresh` = those still in the «new» stage.
 */
export const loadOf = ({ open = 0, fresh = 0 } = {}) => Math.max(0, open) + 2 * Math.max(0, Math.min(fresh, open));

/** The stages that count as an open client (the same list as the CRM's open pipeline) */
export const OPEN_STAGES = ['new', 'contacted', 'site_visit', 'negotiating', 'closing'];

/**
 * The person to give the lead to, or null. Same team as the lead first; otherwise anyone on a team
 * that takes part in round-robin. A VIP client whose team has no salesperson stays on that team's queue for its
 * manager, instead of moving to another team. The lightest load wins (ties: by id, so it is repeatable).
 * @param {object} lead
 * @param {object[]} sellers   sellersOf(members)
 * @param {Record<string, number>} counts  load per uid (loadOf)
 * @param {object[]} teams  access config teams
 */
export function chooseSeller(lead, sellers = [], counts = {}, teams = []) {
  const sameTeam = sellers.filter((m) => m.desk === lead.assignedTo);
  if (!sameTeam.length && teams.some((t) => t.id === lead.assignedTo && t.routeVip && t.active !== false)) return null;
  const inRotation = sellers.filter((m) => {
    const team = teams.find((t) => t.id === m.desk);
    return team ? team.active !== false && team.roundRobin !== false : true;
  });
  const pool = sameTeam.length ? sameTeam : inRotation;
  if (!pool.length) return null;
  return [...pool].sort((a, b) => (counts[a.uid] || 0) - (counts[b.uid] || 0) || String(a.uid).localeCompare(String(b.uid)))[0];
}

/** The lead fields that hand it to one person (the same ones the CRM's «تعيين» writes) */
export function ownerFields(member, lead, nowIso = new Date().toISOString()) {
  const name = member.name || (member.email ? member.email.split('@')[0] : '') || member.uid;
  return {
    ownerUid: member.uid,
    ownerName: name,
    claimedBy: name,
    assignedTo: member.desk || lead.assignedTo || 'Unassigned',
    claimedAt: nowIso,
    assignedAt: nowIso,
    autoAssigned: true
  };
}

/**
 * The forms a phone can be stored as («+201094590572», «201094590572», «01094590572»): to find the same
 * person's earlier requests whichever way they typed it. Empty when it is not a phone.
 */
export function phoneVariants(phone) {
  const d = String(phone ?? '').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660)).replace(/\D/g, '');
  const local = d.startsWith('0020') ? d.slice(4) : d.startsWith('20') && d.length >= 12 ? d.slice(2) : d.startsWith('0') ? d.slice(1) : d;
  // A client abroad: +966…, 00966…, 966…
  const intl = d.replace(/^00/, '');
  if (local.length > 11 && intl.length <= 15 && !intl.startsWith('20')) return [`+${intl}`, `00${intl}`, intl];
  if (local.length < 9 || local.length > 11) return [];
  return [`+20${local}`, `20${local}`, `0${local}`, local];
}

/**
 * A client who asks again goes back to the person who already has them, not to whoever has the fewest clients:
 * the owner of the most recent earlier request (same phone) who is still on the team. null when there is none.
 * @param {object[]} earlier  [{ id, ownerUid, createdAt, isArchived }]
 * @param {object[]} sellers  sellersOf(members)
 */
export function returningOwner(earlier = [], sellers = []) {
  const byUid = new Map(sellers.map((m) => [m.uid, m]));
  const mine = earlier
    .filter((l) => l && l.ownerUid && !l.isArchived && byUid.has(l.ownerUid))
    .sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0));
  return mine.length ? { seller: byUid.get(mine[0].ownerUid), previousLeadId: String(mine[0].id) } : null;
}

// ── An auto-assigned client nobody answered ──────────────────────────────────────────────────────

/** How long the new owner has to make first contact before the client moves to someone else */
export const REASSIGN_AFTER_MS = 15 * 60 * 1000;
/** A client moves at most once this way: after that the managers' escalation takes over */
export const MAX_AUTO_REASSIGNS = 1;

const ms = (v) => (typeof v === 'string' ? Date.parse(v) : typeof v === 'number' ? v : 0) || 0;

const cairoParts = (ts) => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  }).formatToParts(new Date(ts));
  const get = (t) => Number(parts.find((p) => p.type === t)?.value || 0);
  return { y: get('year'), m: get('month'), d: get('day'), h: get('hour') % 24, min: get('minute'), sec: get('second') };
};

/**
 * Elapsed milliseconds between `sinceMs` and `nowMs` inside Cairo working hours (09:00–21:00),
 * so a lead assigned at 23:00 is not yanked at 09:07 before the morning shift starts.
 */
export function workingElapsedMs(sinceMs, nowMs) {
  if (!sinceMs || nowMs <= sinceMs) return 0;
  if (nowMs - sinceMs > 7 * 24 * 3600 * 1000) return nowMs - sinceMs;
  const p0 = cairoParts(sinceMs);
  // Cairo UTC offset at sinceMs (in ms)
  const localAsUtc0 = Date.UTC(p0.y, p0.m - 1, p0.d, p0.h, p0.min, p0.sec);
  const offsetMs = localAsUtc0 - Math.floor(sinceMs / 1000) * 1000;
  const startLocal = sinceMs + offsetMs;
  const endLocal = nowMs + offsetMs;
  const DAY = 24 * 3600 * 1000;
  const firstDay = Math.floor(startLocal / DAY) * DAY;
  const lastDay = Math.floor(endLocal / DAY) * DAY;
  let total = 0;
  for (let day = firstDay; day <= lastDay; day += DAY) {
    const winStart = day + 9 * 3600 * 1000;
    const winEnd = day + 21 * 3600 * 1000;
    const lo = Math.max(startLocal, winStart);
    const hi = Math.min(endLocal, winEnd);
    if (hi > lo) total += hi - lo;
  }
  return total;
}

/**
 * True for a client the system gave to someone, who is still new and untouched after the reply target:
 * not by hand (a manager's choice is never undone), not archived, nobody has called, messaged or logged anything.
 */
export function needsReassign(lead, now = Date.now(), { afterMs = REASSIGN_AFTER_MS } = {}) {
  if (!lead || lead.isArchived || !lead.autoAssigned || !lead.ownerUid) return false;
  if (lead.status && lead.status !== 'new') return false;
  if (lead.firstContactedAt || lead.lastContactedAt || (Array.isArray(lead.outcomes) && lead.outcomes.length)) return false;
  if (Array.isArray(lead.activityLogs) && lead.activityLogs.some((x) => x && x.agent !== 'النظام' && x.kind !== 'assign' && x.kind !== 'auto')) return false;
  if ((lead.autoReassignCount || 0) >= MAX_AUTO_REASSIGNS) return false;
  const since = Math.max(ms(lead.assignedAt), ms(lead.claimedAt));
  return Boolean(since) && workingElapsedMs(since, now) >= afterMs;
}

/** The person to move the client to: the same rule as the first assignment, never the current owner. null when nobody else is available */
export function chooseReplacement(lead, sellers = [], counts = {}, teams = []) {
  return chooseSeller(lead, sellers.filter((m) => m.uid !== lead.ownerUid), counts, teams);
}

/** The lead fields for the move, with a history line saying why */
export function reassignFields(member, lead, nowIso = new Date().toISOString()) {
  const fields = ownerFields(member, lead, nowIso);
  const from = lead.ownerName || lead.claimedBy || '';
  const line = `تحويل تلقائي${from ? ` من ${from}` : ''} إلى ${fields.ownerName}: مفيش رد خلال ${Math.round(REASSIGN_AFTER_MS / 60000)} دقيقة`;
  return {
    ...fields,
    autoReassignCount: (lead.autoReassignCount || 0) + 1,
    autoReassignedFrom: lead.ownerUid,
    autoReassignedAt: nowIso,
    lastActivityAt: nowIso,
    activityLogs: [{ timestamp: nowIso, action: line, kind: 'assign', agent: 'النظام' }, ...logsOf(lead)].slice(0, 100)
  };
}
