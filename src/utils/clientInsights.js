// =============================================================
//  What a client's own behaviour says before anyone calls: the listings they keep opening, whether those cost
//  more than the budget they gave, how often they came back. Pure; tests/unit/client-insights.test.mjs runs it.
// =============================================================
import { leadBudget, isSellerLead, toMs, parseMoney } from './crmLeadViews.js';

const GAP_PCT = 10; // a smaller difference is noise

/**
 * { viewed: [{ id, title, price, views, saved, listing }], favorites, calculators, avgPrice, gapPct, lastSeenAt }
 * viewed: most opened first. gapPct: how far the opened listings sit above (+) or below (-) the budget, null when
 * it cannot be said (a seller, no budget, fewer than two priced listings, or a small difference).
 */
export function clientInsights(lead, activity, properties = []) {
  const byId = new Map(properties.map((p) => [String(p.id), p]));
  const seen = new Set();
  const viewed = new Map();
  let calculators = 0;
  let lastSeenAt = 0;
  for (const l of activity?.leads || [lead]) {
    for (const e of Array.isArray(l?.digitalJourney) ? l.digitalJourney : []) {
      // Two requests of one client carry the same browsing: count each step once
      const id = e?.id || `${e?.eventType}|${e?.timestamp}`;
      if (!e || seen.has(id)) continue;
      seen.add(id);
      const at = toMs(e.timestamp);
      if (at > lastSeenAt) lastSeenAt = at;
      if (e.eventType === 'calculator_used') calculators += 1;
      if (e.eventType !== 'property_view' && e.eventType !== 'favorite_added') continue;
      const pid = String(e.metadata?.propertyId || e.metadata?.title || '');
      if (!pid) continue;
      const listing = byId.get(pid) || null;
      const v = viewed.get(pid) || { id: pid, title: '', price: 0, views: 0, saved: false, listing };
      v.title = v.title || listing?.title_ar || e.metadata?.title || pid;
      v.price = v.price || parseMoney(listing?.price) || parseMoney(e.metadata?.price);
      if (e.eventType === 'favorite_added') v.saved = true; else v.views += 1;
      viewed.set(pid, v);
    }
  }
  const list = [...viewed.values()].sort((a, b) => (b.saved - a.saved) || (b.views - a.views));
  const prices = list.map((v) => v.price).filter((n) => n > 0);
  const avgPrice = prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : 0;
  const budget = isSellerLead(lead) ? 0 : leadBudget(lead);
  const gap = prices.length >= 2 && budget > 0 ? Math.round(((avgPrice - budget) / budget) * 100) : 0;
  return {
    viewed: list,
    favorites: list.filter((v) => v.saved).length,
    calculators,
    avgPrice,
    gapPct: Math.abs(gap) >= GAP_PCT ? gap : null,
    lastSeenAt
  };
}
