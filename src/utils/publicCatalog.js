import { tidyListing } from './listingSpelling.js';

// The public catalog (properties + projects) from /api/catalog: one CDN-cached response shared by
// every visitor instead of a live Firestore listener per visit. Resolves null when the route is
// missing or failing (local dev, preview without functions, Firestore down) so the caller can
// fall back to the live listener.

export const PUBLIC_CATALOG_REFRESH_MS = 10 * 60 * 1000;

/**
 * The catalog, or:
 *   null             → there is no /api/catalog here (local dev, a preview without functions): the caller may
 *                      read the database directly
 *   { failed: true } → the route exists but could not answer (Firestore quota or outage, network): the caller
 *                      must NOT fall back to reading the database per visitor, which multiplied the reads by the
 *                      number of visitors exactly when they had run out; it keeps what it has and asks again later
 */
export async function fetchPublicCatalog(fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== 'function') return null;
  let res;
  try {
    res = await fetchImpl('/api/catalog', { headers: { accept: 'application/json' } });
  } catch {
    return { failed: true };
  }
  const isJson = String(res.headers.get('content-type') || '').includes('application/json');
  // A missing route answers 404, or the app's own HTML (the SPA fallback)
  if (res.status === 404 || (res.ok && !isJson)) return null;
  if (!res.ok || !isJson) return { failed: true };
  try {
    const body = await res.json();
    if (!body?.ok || !Array.isArray(body.properties) || !Array.isArray(body.projects)) return { failed: true };
    return { complete: body.complete === true, properties: body.properties, projects: body.projects, site: body.site ?? null, developers: Array.isArray(body.developers) ? body.developers : null, demands: Array.isArray(body.demands) ? body.demands : null };
  } catch {
    return { failed: true };
  }
}

/** After a failed catalog: ask again after this long (then every PUBLIC_CATALOG_REFRESH_MS as usual) */
export const PUBLIC_CATALOG_RETRY_MS = 60 * 1000;

/**
 * The list a page keeps after the catalog arrives. `cloudDocs` update or add items; { deleted: true } removes one.
 * complete: the catalog holds everything on the site, so an item it does not name is gone (sold off, hidden, removed).
 * pruneDemos: once real items exist, the bundled samples the database does not have go away.
 */
export function mergeCatalog(prev, cloudDocs, { pruneDemos = false, complete = false } = {}) {
  const cloudIds = new Set(cloudDocs.map((d) => String(d.id)));
  const hasLive = cloudDocs.some((d) => !d.deleted);
  const base = complete && hasLive
    ? prev.filter((p) => cloudIds.has(String(p.id)))
    : pruneDemos && hasLive ? prev.filter((p) => !p.isDemo || cloudIds.has(String(p.id))) : prev;
  const byId = new Map(base.map((p) => [String(p.id), p]));
  const fresh = [];
  for (const raw of cloudDocs) {
    const docItem = tidyListing(raw); // spelling slips in titles fixed for every screen (utils/listingSpelling)
    const key = String(docItem.id);
    if (docItem.deleted) { byId.delete(key); continue; }
    // A record that exists in the database is real, even if it shares a demo id
    if (byId.has(key)) byId.set(key, { ...byId.get(key), ...docItem, isDemo: false });
    else fresh.push({ ...docItem, isDemo: false });
  }
  fresh.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  return [...fresh, ...byId.values()];
}
