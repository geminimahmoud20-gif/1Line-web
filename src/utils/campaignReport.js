// =============================================================
//  «تقرير الحملات»: per ad campaign (utm_campaign) or per ad (utm_content), how many leads came,
//  how far they got, and what each cost. Pure, so tests/unit/campaign-report.test.mjs runs it.
//  A lead "reached a visit" when it is in site_visit or later, or its stage history shows it ever was
//  (so a client lost after a visit still counts as a visit, and avgDaysToVisit can be worked out).
// =============================================================
import { leadCampaign, leadCreatedMs, phoneKey } from './crmLeadViews.js';
import { CAMPAIGN_TYPES, campaignTypeOf } from './utmLinks.js';
import { reachedAny, msToReach, avgDays } from './stageHistory.js';
import { leadCommission } from './commission.js';
import { inRange } from './reportPeriods.js';

const VISITED = new Set(['site_visit', 'negotiating', 'closing', 'closed']);
const CONTACTED = new Set(['contacted', ...VISITED]);

/** Key under which a campaign's spend is stored */
export const spendKey = (campaign, ad = '') => (ad ? `${campaign}::${ad}` : campaign);

/**
 * Rows for the report, best first.
 * @param {object[]} leads
 * @param {{by?: 'campaign'|'ad', range?: {from: string, to: string}|null, days?: number, now?: number, spend?: Record<string, number>}} opts
 *   `range` (a reportPeriods.js day range) takes over `days` when given.
 */
export function campaignReport(leads = [], { by = 'campaign', range = null, days = 0, now = Date.now(), spend = {}, taps = [] } = {}) {
  const since = days > 0 ? now - days * 86400000 : 0;
  const outOfRange = (ms) => (range ? !inRange(ms, range) : (since && ms < since));
  const rows = new Map();
  // People, not requests: someone who asks twice (a buyer request and a sell request, a second try with another
  // spelling of the name) is one person in a campaign. A person is told by their phone; a lead with no phone counts alone.
  const personKey = (l, i) => phoneKey(l.phone) || phoneKey(l.whatsapp) || `lead:${l.id ?? `#${i}`}`;
  for (const [i, l] of leads.entries()) {
    if (!l || l.isArchived) continue;
    const c = leadCampaign(l);
    if (!c) continue;
    if (outOfRange(leadCreatedMs(l))) continue;
    const ad = by === 'ad' ? (c.ad || '—') : '';
    const key = spendKey(c.campaign, ad === '—' ? '' : ad) + (by === 'ad' && ad === '—' ? '::—' : '');
    const row = rows.get(key) || { key, campaign: c.campaign, ad, source: c.source, contacts: 0, leads: 0, requests: 0, contacted: 0, visits: 0, closed: 0, lost: 0, toVisit: [], reasons: {}, wonCommission: 0, expectedCommission: 0, people: new Map() };
    const pk = personKey(l, i);
    if (!row.people.has(pk)) row.people.set(pk, []);
    row.people.get(pk).push(l);
    row.requests += 1;
    // What the client's deal pays: the whole commission once closed, the stage-weighted part while open
    // (every request's deal counts: two requests are two deals)
    if (l.status === 'closed') row.wonCommission += leadCommission(l).gross;
    else if (l.status !== 'lost') row.expectedCommission += leadCommission(l).weighted;
    rows.set(key, row);
  }
  for (const row of rows.values()) {
    row.clients = [];
    // One request per person behind each number: the one that got there, or their latest
    row.lists = { leads: [], contacted: [], visits: [], closed: [], lost: [] };
    for (const [pk, reqs] of (row.people || new Map()).entries()) {
      row.leads += 1;
      const contacted = reqs.find((l) => reachedAny(l, CONTACTED));
      if (contacted) { row.contacted += 1; row.lists.contacted.push(contacted); }
      const visited = reqs.filter((l) => reachedAny(l, VISITED));
      if (visited.length) { row.visits += 1; row.lists.visits.push(visited[0]); row.toVisit.push(Math.min(...visited.map((l) => msToReach(l, VISITED)))); }
      const closed = reqs.find((l) => l.status === 'closed');
      if (closed) { row.closed += 1; row.lists.closed.push(closed); }
      // Lost only when every one of their requests is lost (one still open means the person is still being worked)
      const allLost = reqs.every((l) => l.status === 'lost');
      let lostReason = null;
      if (allLost) {
        row.lost += 1;
        row.lists.lost.push(reqs[reqs.length - 1]);
        lostReason = reqs[reqs.length - 1].lostReason || 'other';
        row.reasons[lostReason] = (row.reasons[lostReason] || 0) + 1;
      }
      // The latest request stands for the person: their current name, phone and stage
      const latest = reqs.reduce((a, b) => (leadCreatedMs(b) >= leadCreatedMs(a) ? b : a));
      row.lists.leads.push(latest);
      row.clients.push({
        id: latest.id ?? pk,
        name: latest.name || '',
        phone: latest.phone || latest.whatsapp || '',
        status: latest.status,
        lostReason,
        requests: reqs.length,
        createdAt: leadCreatedMs(latest)
      });
    }
    row.clients.sort((a, b) => b.createdAt - a.createdAt);
  }
  // Taps on WhatsApp or a phone number that came from an ad (contact_intents): the people who went straight to
  // a chat or a call without a form. Counted per campaign (or ad) like the leads; a campaign with taps and
  // no lead still gets its row.
  for (const t of taps) {
    const campaign = String(t?.campaign || '').trim();
    if (!campaign) continue;
    // A tap the team linked to the lead it became is already counted as a lead, and a dismissed one was not a person:
    // only the taps that stayed taps count here, so the two numbers do not overlap
    if (t.status === 'linked' || t.status === 'dismissed') continue;
    if (outOfRange(Number(t.at))) continue;
    const content = by === 'ad' ? String(t.content || '').trim() : '';
    const ad = by === 'ad' ? (content || '—') : '';
    const key = spendKey(campaign, content) + (by === 'ad' && !content ? '::—' : '');
    const row = rows.get(key) || { key, campaign, ad, source: String(t.source || ''), contacts: 0, leads: 0, requests: 0, contacted: 0, visits: 0, closed: 0, lost: 0, toVisit: [], reasons: {}, wonCommission: 0, expectedCommission: 0, people: new Map() };
    row.contacts += 1;
    rows.set(key, row);
  }
  return [...rows.values()]
    .map((r) => {
      const cost = Number(spend[r.key]) || 0;
      const { toVisit, reasons, people: _people, ...rest } = r;
      // The reason most lost clients gave (ties: the one that came first), with how many
      const top = Object.entries(reasons).sort((a, b) => b[1] - a[1])[0];
      return {
        ...rest,
        topLostReason: top ? { id: top[0], count: top[1] } : null,
        avgDaysToVisit: avgDays(toVisit),
        spend: cost,
        costPerLead: cost && r.leads ? Math.round(cost / r.leads) : 0,
        costPerVisit: cost && r.visits ? Math.round(cost / r.visits) : 0,
        // commission won for every pound spent (1.5 = 1.5 EGP back per 1 EGP), once a spend is entered
        returnPerEgp: cost && r.wonCommission ? Math.round((r.wonCommission / cost) * 100) / 100 : 0,
        visitRate: r.leads ? Math.round((r.visits / r.leads) * 100) : 0
      };
    })
    .sort((a, b) => b.visits - a.visits || b.leads - a.leads || b.contacts - a.contacts);
}

/** Totals row for the same rows */
/** The clients behind a total over several rows ('leads', 'contacted', 'visits', 'closed', 'lost') */
export const campaignLeads = (rows = [], id) => rows.flatMap((r) => r.lists?.[id] || []);

export function campaignTotals(rows = []) {
  const t = rows.reduce((s, r) => ({ contacts: s.contacts + (r.contacts || 0), leads: s.leads + r.leads, requests: s.requests + (r.requests || 0), contacted: s.contacted + r.contacted, visits: s.visits + r.visits, closed: s.closed + r.closed, spend: s.spend + r.spend, wonCommission: s.wonCommission + (r.wonCommission || 0), expectedCommission: s.expectedCommission + (r.expectedCommission || 0) }), { contacts: 0, leads: 0, requests: 0, contacted: 0, visits: 0, closed: 0, spend: 0, wonCommission: 0, expectedCommission: 0 });
  return { ...t, costPerLead: t.spend && t.leads ? Math.round(t.spend / t.leads) : 0, costPerVisit: t.spend && t.visits ? Math.round(t.spend / t.visits) : 0, returnPerEgp: t.spend && t.wonCommission ? Math.round((t.wonCommission / t.spend) * 100) / 100 : 0 };
}

/**
 * The report's rows added up per kind of ad (buyers, owners, ai, unit, then the rest), only the kinds that have
 * a lead or spend: [{ type, label, campaigns, ...totals }]. Rows are by campaign (not by ad).
 */
export function typeSummary(rows = []) {
  const groups = new Map();
  for (const r of rows) {
    const t = campaignTypeOf(r.campaign);
    if (!groups.has(t)) groups.set(t, []);
    groups.get(t).push(r);
  }
  const labels = Object.fromEntries(CAMPAIGN_TYPES.map((t) => [t.id, t.ar]));
  labels.other = 'أخرى';
  return [...CAMPAIGN_TYPES.map((t) => t.id), 'other']
    .filter((id) => groups.has(id))
    .map((id) => ({ type: id, rows: groups.get(id), label: labels[id], campaigns: groups.get(id).length, ...campaignTotals(groups.get(id)) }))
    .filter((g) => g.leads > 0 || g.spend > 0);
}
