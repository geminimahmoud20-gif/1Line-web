// =============================================================
//  Deterministic time-windowed listing rotation
//  Changes listing order automatically every `hours` (default: 6h)
//  using a stable hash of (timeBucket, property.id) so:
//    • Every visitor within the same window sees a calm, flicker-free layout
//    • Positions reshuffle every window so repeat visitors see fresh order
//    • Non-featured listings take turns filling homepage slots fairly
// =============================================================

export const DEFAULT_ROTATION_HOURS = 6;

const HOUR_MS = 60 * 60 * 1000;

/** Integer window index for the current rotation period */
export function rotationBucket(now = Date.now(), hours = DEFAULT_ROTATION_HOURS) {
  const windowMs = Math.max(1 / 60, Number(hours) || DEFAULT_ROTATION_HOURS) * HOUR_MS;
  return Math.floor(now / windowMs);
}

/** Deterministic FNV-1a 32-bit hash for stable pseudo-random ordering within a window */
export function rotationScore(id, now = Date.now(), hours = DEFAULT_ROTATION_HOURS) {
  const key = `${rotationBucket(now, hours)}:${String(id ?? '')}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Returns a new array deterministically reordered for the active time window */
export function rotateListings(list = [], now = Date.now(), hours = DEFAULT_ROTATION_HOURS) {
  if (!Array.isArray(list) || list.length <= 1) return Array.isArray(list) ? [...list] : [];
  const bucket = rotationBucket(now, hours);
  return list
    .map((item) => ({
      item,
      score: rotationScore(item?.id ?? item?.property?.id, bucket * hours * HOUR_MS, hours)
    }))
    .sort((a, b) => a.score - b.score)
    .map((entry) => entry.item);
}

/** Comparator for Array.prototype.sort preserving higher-priority tiers */
export function compareByRotation(a, b, now = Date.now(), hours = DEFAULT_ROTATION_HOURS) {
  return rotationScore(a?.id, now, hours) - rotationScore(b?.id, now, hours);
}

/**
 * Picks homepage slots with periodic rotation while keeping active CRM-featured listings first.
 * Featured items rotate among themselves; auto-filled slots rotate across the entire eligible pool
 * so listings beyond the first 6 also get fair homepage exposure.
 */
export function pickRotatedHomepageProperties(publishedList = [], { featuredList = [], limit = 6, now = Date.now(), hours = DEFAULT_ROTATION_HOURS } = {}) {
  const featured = rotateListings(featuredList, now, hours).slice(0, limit);
  const taken = new Set(featured.map((p) => p.id));
  const eligibleAuto = publishedList.filter((p) => p && !taken.has(p.id) && !p.homeExcluded);
  const filler = rotateListings(eligibleAuto, now, hours).slice(0, Math.max(0, limit - featured.length));
  return [...featured, ...filler];
}
