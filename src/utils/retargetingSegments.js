// =============================================================
//  Who a WhatsApp retargeting campaign may message, and when — pulled out of RetargetingHub.jsx so the
//  rules (buyer-only segments, no mid-deal or closed leads, a cooldown before re-contacting) are
//  unit-tested rather than only eyeballed in the component.
// =============================================================
import { parseMoney, leadScore, LEAD_SCORE_HIGH, isBuyerLead, toMs, leadCreatedMs } from './crmLeadViews.js';

export const amountOf = (l) => parseMoney(l.budget) || parseMoney(l.details?.budget) || parseMoney(l.details?.expectedPrice);

// Deep in a live deal, a lead is an agent's to run — a generic blast here would read as the company
// contradicting its own salesperson mid-negotiation (and a closed/archived one has nothing left to sell).
export const offLimitsForCampaigns = (l) => l.isArchived || l.status === 'closed' || l.status === 'negotiating' || l.status === 'closing';

// When was this lead last actually touched — never the raw, often-absent `timestamp` alone, which used
// to default every lead missing it to "epoch 0", i.e. instantly "30+ days old".
export const lastTouchedMs = (l) => toMs(l?.lastActivityAt) || toMs(l?.updatedAt) || leadCreatedMs(l);

// A client already messaged by this tool recently must not be blasted again right away.
export const RETARGETING_COOLDOWN_DAYS = 14;
export const daysSinceRetargeted = (l, now) => (l?.lastRetargeted ? Math.floor((now - toMs(l.lastRetargeted)) / 86400000) : null);
export const inCooldown = (l, now) => {
  const d = daysSinceRetargeted(l, now);
  return d !== null && d < RETARGETING_COOLDOWN_DAYS;
};

/**
 * Every "buy a unit" segment (vip_cash, installment, price_drop, dormant) is for a buyer only — an
 * owner listing a property or a broker working on commission has no business getting "اغتنم العرض"
 * copy about a unit for sale; they get their own, separate segment (investors) or none at all here.
 */
export function segmentLeads(leads = [], { selectedProperty = {}, now = Date.now() } = {}) {
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  const buyers = leads.filter((l) => isBuyerLead(l) && !offLimitsForCampaigns(l));

  return {
    vip_cash: buyers.filter((l) => {
      const budget = amountOf(l);
      return budget >= 3500000 || leadScore(l).score >= LEAD_SCORE_HIGH;
    }),
    installment: buyers.filter((l) => {
      const budget = amountOf(l);
      return budget > 0 && budget < 3500000;
    }),
    // A broker is a channel, not an investor — conflating the two put partner-portal leads in an
    // investment pitch meant for someone spending their own money.
    investors: leads.filter((l) => (l.type === 'investor' || (l.notes && l.notes.includes('استثمار'))) && !offLimitsForCampaigns(l)),
    // Genuinely cold: no activity in 30+ days, or already marked lost/unresponsive — never a lead
    // simply sitting at "contacted", which used to qualify here the instant an agent opened it.
    dormant: buyers.filter((l) => {
      const last = lastTouchedMs(l);
      return (now - (last || 0)) > thirtyDaysMs || l.status === 'lost' || l.status === 'inactive';
    }),
    price_drop: buyers.filter((l) => {
      const leadArea = (l.details?.area || '').toLowerCase();
      const propArea = (selectedProperty.areaKey || '').toLowerCase();
      return leadArea === propArea || leadArea === 'all';
    })
  };
}
