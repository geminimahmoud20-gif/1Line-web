// =============================================================
//  How many clients there really are. The CRM keeps the newest 150 live, so a count of those read as the total.
//  The server counts everyone this account may read (services/leads.js countLeads, a few reads, every half hour); what
//  happens on screen in between is added here, so the figure moves at once without asking again.
//  Pure: tests/unit/lead-counts.test.mjs.
// =============================================================
const SIDES = ['lost', 'closed', 'inactive'];
/** archived | lost | closed | inactive | active: each client is in one, and the totals are made of them */
export const bucketOfLead = (l) => (l?.isArchived ? 'archived' : SIDES.includes(l?.status) ? l.status : 'active');

/** From the server's counts: all, archived, and for each side stage how many there are and how many of them are archived */
export function bucketsFrom({ all = 0, archived = 0, sides = {} } = {}) {
  const out = { archived };
  let used = archived;
  for (const s of SIDES) {
    out[s] = Math.max(0, (sides[s]?.all || 0) - (sides[s]?.archived || 0));
    used += out[s];
  }
  out.active = Math.max(0, all - used);
  return out;
}

const createdMs = (l) => {
  const v = l?.createdAt;
  if (typeof v?.toMillis === 'function') return v.toMillis();
  if (typeof v?.seconds === 'number') return v.seconds * 1000;
  return Date.parse(v || l?.timestamp || '') || 0;
};

/**
 * The server's buckets moved by what the loaded clients did since. `seen` (Map id → bucket) is kept between calls and
 * changed here: a client first met now was already counted, unless they were added after the count.
 */
export function moveBuckets(buckets, seen, leads = [], countedAt = 0) {
  const next = { ...buckets };
  for (const l of leads) {
    if (!l?.id) continue;
    const id = String(l.id);
    const now = bucketOfLead(l);
    const was = seen.get(id);
    if (was === now) continue;
    if (was) next[was] = Math.max(0, next[was] - 1);
    if (was || createdMs(l) > countedAt) next[now] = (next[now] || 0) + 1;
    seen.set(id, now);
  }
  return next;
}

/** What the screens show: `open` is what «العملاء» lists by default (not archived, not lost) */
export const totalsOf = (b) => (b ? { open: b.active + b.closed + b.inactive, lost: b.lost, won: b.closed, inactive: b.inactive, archived: b.archived } : null);

/** The count kept on the device: { buckets, countedAt }, or null when it is missing or not a count */
export function parseSaved(text) {
  try {
    const v = JSON.parse(text || 'null');
    const ok = v?.countedAt > 0 && ['active', 'archived', ...SIDES].every((k) => Number.isInteger(v.buckets?.[k]) && v.buckets[k] >= 0);
    return ok ? { buckets: v.buckets, countedAt: v.countedAt } : null;
  } catch { return null; }
}
