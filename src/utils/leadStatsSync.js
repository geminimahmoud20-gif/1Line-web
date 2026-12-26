// How the dashboard keeps its every-lead copy fresh without re-reading every lead (one lead = one database read, and
// the free plan allows 50,000 a day). It used to read them all on every opening of the page, then again each hour (each
// quarter of an hour for a salesperson), also in a tab nobody was looking at. Now the copy this device keeps is brought
// up to date with only what changed since the last sync, and the server's count says whether anyone is missing or gone.
// All leads are read again only when the count disagrees, or once a day.

export const STATS_TICK_MS = 5 * 60 * 1000;
export const FULL_RELOAD_MS = 24 * 60 * 60 * 1000;
/** Without the index a salesperson's «changes» need, all of their leads are read, no more often than this */
export const NO_INDEX_RELOAD_MS = 2 * 60 * 60 * 1000;
/** A count that keeps disagreeing must not read everything on every tick */
export const RECOUNT_GAP_MS = 60 * 60 * 1000;
// Changes are read from slightly before the newest one held: writes committed in the same
// moment, or still landing, are read again rather than missed (merging them twice is harmless).
export const CHANGE_OVERLAP_MS = 2 * 60 * 1000;

const tsMs = (v) => {
  if (!v) return 0;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v.seconds === 'number') return v.seconds * 1000;
  const t = Date.parse(v);
  return Number.isNaN(t) ? 0 : t;
};

/** Newest server write time among the leads (createdAt / updatedAt). */
export const newestChangeMs = (leads = []) =>
  leads.reduce((max, l) => Math.max(max, tsMs(l?.createdAt), tsMs(l?.updatedAt)), 0);

/** Changed leads replace their older copies; new ones are added. */
export function mergeLeadChanges(base = [], changes = []) {
  if (!changes.length) return base;
  const byId = new Map(base.map((l) => [String(l.id), l]));
  changes.forEach((l) => byId.set(String(l.id), l));
  return [...byId.values()];
}

/** 'full' | 'changes' | 'wait' for this tick. `noIndex`: the changes cannot be asked for */
export function nextStatsRead({ hasData, noIndex = false, fullAt, now }) {
  if (!hasData || now - fullAt >= FULL_RELOAD_MS) return 'full';
  if (noIndex) return now - fullAt >= NO_INDEX_RELOAD_MS ? 'full' : 'wait';
  return 'changes';
}

/**
 * What the count says about the copy: 'ok', or 'full' when someone is missing or gone. An unknown count is not a
 * disagreement. `fresh`: just opened from the device's copy, so a difference is not a client saved a moment ago.
 */
export function checkCount({ held, count, fullAt, fresh = false, now }) {
  if (count === null || count === undefined || held === count) return 'ok';
  return fresh || now - fullAt >= RECOUNT_GAP_MS ? 'full' : 'ok';
}

// Where the last sync got to. Kept apart from the leads: the live list writes newer leads into the same device copy, and
// their dates would hide an older client's change that was never read.
export const syncKey = (key) => `oneline_crm_stats_sync:${key}`;
export function parseSync(text, now = Date.now()) {
  try {
    const s = JSON.parse(text);
    return s && s.since > 0 && s.fullAt > 0 && s.fullAt <= now && now - s.fullAt < FULL_RELOAD_MS ? { since: s.since, fullAt: s.fullAt } : null;
  } catch {
    return null;
  }
}
