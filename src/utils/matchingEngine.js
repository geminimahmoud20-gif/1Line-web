// =============================================================
//  ONE LINE REAL ESTATE - SMART WHATSAPP MATCH & RETARGETING ENGINE
// =============================================================

import { normalizeAreaKey, getAreas } from './areasData.js';
import { SITE_URL } from '../config/siteConfig.js';
import { isSellerLead, parseMoney } from './crmLeadViews.js';
import { liveListings } from './marketStats.js';
import { matchUnit, hardFit } from './buyerMatch.js';
import { requestOf, missingInRequest } from './buyerRequest.js';
import { paymentTerms, planSummary } from './paymentTerms.js';
import { trackedListingUrl } from './linkTracking.js';

/**
 * Normalizes phone number for WhatsApp URL
 */
export function formatWhatsAppPhone(phone) {
  if (!phone) return '';
  let cleaned = phone.replace(/[^0-9]/g, '');
  if (cleaned.startsWith('01')) {
    cleaned = '2' + cleaned;
  } else if (!cleaned.startsWith('20') && cleaned.length === 10) {
    cleaned = '20' + cleaned;
  }
  return cleaned;
}

/** A unit more than 20% above the buyer's budget is never offered (see BUDGET_STRETCH) */
export const BUDGET_STRETCH = 1.2;
/** Out of 100; below this a buyer is not matched */
export const MATCH_THRESHOLD = 70;
/** A unit under a quarter of the buyer's budget is not what they are after (a typo in the budget, or a buyer for something bigger): capped below the threshold */
export const MIN_BUDGET_RATIO = 0.25;
/** What the budget or the area is worth when the buyer gave none (a client the team entered by hand, with little written) */
const UNKNOWN_CORE = 0.3;
/** No kind of property asked for: the match is less certain */
const UNKNOWN_KIND_PENALTY = 20;

const phoneKey = (phone) => String(phone || '').replace(/[^0-9]/g, '').slice(-10);

/**
 * How well a listing fits one buyer (a lead or a buyer request), or null when it clearly doesn't. One scoring
 * for everybody (utils/buyerMatch): the buyer's request is read by utils/buyerRequest from his own answers,
 * what the advisor wrote in «طلب العميل» and the plain fields (kind, area, budget). The kind, the area, the
 * budget (up to 20% above) and a minimum size are firm; rooms, handover and purpose only move the score.
 * @returns {{score: number, reasons: string[], misses: string[], missing: string[]} | null}
 */
function scorePreparedBuyer(property, parsed, areas) {
  const { answers, complete } = parsed;
  const hard = hardFit(property, answers, areas, { stretch: BUDGET_STRETCH - 1 });
  if ((answers.kind && !hard.kind) || !hard.area || !hard.budget || !hard.size) return null;
  const fit = matchUnit(property, answers, areas, { unknownScore: complete ? 1 : UNKNOWN_CORE, stretch: BUDGET_STRETCH - 1 });
  let score = fit.score - (answers.kind ? 0 : UNKNOWN_KIND_PENALTY);
  const reasons = [...(answers.kind ? ['نفس نوع العقار'] : []), ...fit.matches];
  // A unit far below the budget: most likely a typo in the budget, not a buyer who wants it
  const price = parseMoney(property.price);
  const budget = answers.payment === 'cash' ? parseMoney(answers.budget) : 0;
  if (budget > 0 && price > 0 && price / budget < MIN_BUDGET_RATIO) {
    score = Math.min(score, MATCH_THRESHOLD - 10);
    reasons.push('العقار أرخص بكتير من الميزانية، راجع الميزانية');
  }
  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    reasons,
    misses: fit.misses,
    missing: parsed.missing ?? missingInRequest(answers)
  };
}

export function scoreForBuyer(property, source, areasCache = null) {
  const req = requestOf(source);
  const areas = areasCache || getAreas();
  return scorePreparedBuyer(property, req, areas);
}

const isLeadActiveBuyer = (lead) => Boolean(
  lead &&
  lead.status !== 'closed' &&
  lead.status !== 'lost' &&
  lead.status !== 'inactive' &&
  !lead.isArchived &&
  !isSellerLead(lead) &&
  (lead.whatsapp || lead.phone)
);

const prepareLeadBuyer = (lead) => {
  const contactPhone = lead.whatsapp || lead.phone;
  const req = requestOf(lead);
  const { answers } = req;
  const rejected = new Set([
    ...(lead.details?.matchDismissed || []),
    ...(lead.rejectedPropertyIds || []),
    ...(lead.details?.rejectedPropertyIds || [])
  ]);
  const dislikedDevs = new Set([
    ...(lead.dislikedDeveloperIds || []),
    ...(lead.details?.dislikedDeveloperIds || [])
  ]);
  return {
    kind: 'lead',
    lead,
    id: lead.id,
    name: lead.name || 'عميل 1Line',
    phone: contactPhone,
    key: phoneKey(contactPhone) || `id:${lead.id}`,
    req: { ...req, missing: missingInRequest(answers) },
    rejected,
    dislikedDevs,
    leadArea: normalizeAreaKey((answers.areas || [])[0] || ''),
    leadType: answers.kind,
    leadBudget: parseMoney(answers.payment === 'cash' ? answers.budget : (answers.down || answers.budget)),
    notes: lead.notes || ''
  };
};

const prepareDemandBuyer = (demand, dismissedByPhone) => {
  const contactPhone = demand.whatsapp || demand.phone;
  const key = phoneKey(contactPhone) || `id:${demand.id}`;
  const req = requestOf({
    propertyType: demand.type,
    area: demand.area,
    budget: demand.budget,
    down: demand.down,
    monthly: demand.monthly,
    minSize: demand.minSize,
    paymentMethod: demand.paymentMethod
  });
  const rejected = new Set(demand.matchDismissed || []);
  const phoneRejected = phoneKey(contactPhone) ? dismissedByPhone.get(phoneKey(contactPhone)) : null;
  if (phoneRejected) phoneRejected.forEach((id) => rejected.add(id));
  return {
    kind: 'demand',
    demand,
    id: demand.id,
    name: demand.clientName || 'مشتري عقار',
    phone: contactPhone,
    key,
    req: { ...req, missing: missingInRequest(req.answers) },
    rejected,
    dislikedDevs: null,
    leadArea: normalizeAreaKey(demand.area || ''),
    leadType: demand.type || '',
    leadBudget: parseMoney(demand.budget),
    notes: demand.text_ar || ''
  };
};

/**
 * Finds all leads and demands matching a given property
 * @param {Object} property The property being added, sold, or updated
 * @param {Array} leads Registered CRM leads
 * @param {Array} demands Public/Office buyer demands
 * @param {Array} [areasCache] Optional preloaded areas list
 * @returns {Array} List of matched client profiles with calculated match score, best first. A person
 * registered more than once (same phone) appears once, with the best score.
 */
export function findMatchingClientsForProperty(property, leads = [], demands = [], areasCache = null) {
  if (!property || property.gate1Passed === false) return [];
  const areas = areasCache || getAreas();
  const byPhone = new Map();
  const keep = (entry) => {
    const key = phoneKey(entry.phone) || `id:${entry.id}`;
    const prev = byPhone.get(key);
    if (!prev || entry.score > prev.score) byPhone.set(key, entry);
  };

  const dismissedByPhone = demands.length > 0 ? new Map() : null;

  // 1. CRM leads: active buyers only (an owner who came to sell is not a buyer)
  for (const lead of leads) {
    if (dismissedByPhone) {
      const k = phoneKey(lead?.whatsapp || lead?.phone);
      if (k) {
        const set = dismissedByPhone.get(k) || new Set();
        (lead.details?.matchDismissed || []).forEach((id) => set.add(id));
        (lead.rejectedPropertyIds || []).forEach((id) => set.add(id));
        (lead.details?.rejectedPropertyIds || []).forEach((id) => set.add(id));
        if (set.size > 0) dismissedByPhone.set(k, set);
      }
    }
    if (!isLeadActiveBuyer(lead)) continue;
    const contactPhone = lead.whatsapp || lead.phone;
    // A listing or developer the client turned down is not offered again
    if ((lead.details?.matchDismissed || []).includes(property.id)) continue;
    if ((lead.rejectedPropertyIds || []).includes(property.id) || (lead.details?.rejectedPropertyIds || []).includes(property.id)) continue;
    if (property.developerId && ((lead.dislikedDeveloperIds || []).includes(property.developerId) || (lead.details?.dislikedDeveloperIds || []).includes(property.developerId))) continue;
    const req = requestOf(lead);
    const fit = scorePreparedBuyer(property, req, areas);
    if (!fit || fit.score < MATCH_THRESHOLD) continue;
    const { answers } = req;
    keep({
      id: lead.id,
      name: lead.name || 'عميل 1Line',
      phone: contactPhone,
      whatsapp: contactPhone,
      source: 'قاعدة بيانات العملاء (CRM)',
      score: fit.score,
      reasons: fit.reasons,
      missing: fit.missing,
      leadArea: normalizeAreaKey((answers.areas || [])[0] || ''),
      leadType: answers.kind,
      leadBudget: parseMoney(answers.payment === 'cash' ? answers.budget : (answers.down || answers.budget)),
      notes: lead.notes || ''
    });
  }

  // 2. Buyer demands (if a phone is provided): the same request shape
  for (const demand of demands) {
    if (!demand || (demand.status !== 'published' && demand.status !== 'pending')) continue;
    const contactPhone = demand.whatsapp || demand.phone;
    if (!contactPhone) continue;
    if ((demand.matchDismissed || []).includes(property.id)) continue;
    const k = phoneKey(contactPhone);
    if (k && dismissedByPhone?.get(k)?.has(property.id)) continue;
    const fit = scoreForBuyer(property, {
      propertyType: demand.type,
      area: demand.area,
      budget: demand.budget,
      down: demand.down,
      monthly: demand.monthly,
      minSize: demand.minSize,
      paymentMethod: demand.paymentMethod
    }, areas);
    if (!fit || fit.score < MATCH_THRESHOLD) continue;
    keep({
      id: demand.id,
      name: demand.clientName || 'مشتري عقار',
      phone: contactPhone,
      whatsapp: contactPhone,
      source: 'طلبات المشترين (Demands)',
      score: fit.score,
      reasons: fit.reasons,
      missing: fit.missing,
      leadArea: normalizeAreaKey(demand.area || ''),
      leadType: demand.type || '',
      leadBudget: parseMoney(demand.budget),
      notes: demand.text_ar || ''
    });
  }

  // Best score first; among equals the closer budget
  return [...byPhone.values()].sort((a, b) => b.score - a.score || (b.leadBudget || 0) - (a.leadBudget || 0));
}

/**
 * The matching screen's data: one row per buyer (a person, by phone) with the best few listings that
 * fit them, best buyer first. Listings that are sold, hidden, sample or unpriced never appear, and the
 * buyer rules are findMatchingClientsForProperty's (active buyers only, kind, area, budget, answers).
 * @returns {{key: string, lead: object|null, name: string, phone: string, budget: number, best: number, total: number,
 *            items: {property: object, score: number, reasons: string[]}[]}[]}
 */
export function matchBuyersToProperties(leads = [], properties = [], { minScore = MATCH_THRESHOLD, perBuyer = 3, demands = [] } = {}) {
  const areas = getAreas();
  const dismissedByPhone = new Map();
  const preparedBuyers = [];
  const leadById = new Map();
  const leadByPhone = new Map();

  for (const lead of leads) {
    if (!lead) continue;
    const k = phoneKey(lead.whatsapp || lead.phone);
    if (k && demands.length > 0) {
      const set = dismissedByPhone.get(k) || new Set();
      (lead.details?.matchDismissed || []).forEach((id) => set.add(id));
      (lead.rejectedPropertyIds || []).forEach((id) => set.add(id));
      (lead.details?.rejectedPropertyIds || []).forEach((id) => set.add(id));
      if (set.size > 0) dismissedByPhone.set(k, set);
    }
    if (!isLeadActiveBuyer(lead)) continue;
    leadById.set(String(lead.id), lead);
    if (k && !leadByPhone.has(k)) leadByPhone.set(k, lead);
    preparedBuyers.push(prepareLeadBuyer(lead));
  }

  for (const demand of demands) {
    if (!demand || (demand.status !== 'published' && demand.status !== 'pending')) continue;
    if (!(demand.whatsapp || demand.phone)) continue;
    preparedBuyers.push(prepareDemandBuyer(demand, dismissedByPhone));
  }

  const rows = new Map();
  for (const property of liveListings(properties)) {
    const byPhone = new Map();
    for (const buyer of preparedBuyers) {
      if (buyer.rejected.has(property.id)) continue;
      if (property.developerId && buyer.dislikedDevs?.has(property.developerId)) continue;
      const fit = scorePreparedBuyer(property, buyer.req, areas);
      if (!fit || fit.score < minScore) continue;
      const prev = byPhone.get(buyer.key);
      if (!prev || fit.score > prev.score) {
        byPhone.set(buyer.key, { buyer, score: fit.score, reasons: fit.reasons, missing: fit.missing });
      }
    }
    for (const m of byPhone.values()) {
      const { buyer } = m;
      let row = rows.get(buyer.key);
      const matchedLead = buyer.lead || leadById.get(String(buyer.id)) || leadByPhone.get(buyer.key) || null;
      if (!row) {
        row = { key: buyer.key, lead: matchedLead, name: buyer.name, phone: buyer.phone, budget: 0, best: 0, missing: [], items: [] };
        rows.set(buyer.key, row);
      }
      if (!row.lead && matchedLead) row.lead = matchedLead;
      if (m.score > row.best) {
        row.best = m.score;
        if (matchedLead) row.lead = matchedLead;
        row.name = buyer.name;
        row.phone = buyer.phone;
      }
      row.budget = Math.max(row.budget, buyer.leadBudget || 0);
      row.missing = m.missing || row.missing || [];
      row.items.push({ property, score: m.score, reasons: m.reasons });
    }
  }
  return [...rows.values()]
    .map((r) => ({ ...r, total: r.items.length, items: r.items.sort((a, b) => b.score - a.score).slice(0, perBuyer) }))
    .sort((a, b) => b.best - a.best || b.total - a.total);
}

/**
 * Generates personalized WhatsApp message template based on event type
 * @param {string} eventType 'new_unit' | 'sold_unit' | 'price_drop'
 * @param {Object} client The matched client
 * @param {Object} property The target property
 * @param {Array} alternativeProperties Optional alternatives if unit was sold
 */
export function generateWhatsAppMessage(eventType, client, property, alternativeProperties = []) {
  const clientName = client.name || 'عزيزي العميل';
  const propertyTitle = property.title_ar || property.title_en || 'وحدة عقارية مميزة';
  const areaName = property.locationName_ar || property.locationName_en || 'سوهاج';
  const priceFormatted = (property.price || 0).toLocaleString('en-US');
  // Only the listing's own plan goes to the client; no invented 20% / 60-month figures
  const planLines = [
    ...(() => {
      const s = planSummary(paymentTerms(property), (n) => `${Number(n).toLocaleString('en-US')} ج.م`, true);
      return s ? [s.now ? `💳 ${s.now.label}: ${Number(s.now.amount).toLocaleString('en-US')} ج.م` : '', `📅 الأقساط: ${s.then}`, s.yearly ? `📅 الدفعات السنوية: ${s.yearly}` : ''] : [];
    })(),
  ].filter(Boolean).join('\n');
  const origin = SITE_URL;
  // The link carries the client's id, so the salesperson is told when the client opens it (utils/linkTracking)
  const propertyUrl = trackedListingUrl(origin, property.id, client.id);

  if (eventType === 'new_unit') {
    return `مرحباً أ. ${clientName} 🌸،
معك مستشار شركة 1Line للحلول العقارية بسوهاج.

بناءً على اهتمامك وبحثك السابق عن عقار في سوهاج:
يسرنا إبلاغك بإضافة وحدة جديدة ممتازة تطابق اهتماماتك تماماً:

🏠 العقار: ${propertyTitle}
📍 الموقع: ${areaName}
💰 السعر: ${priceFormatted} ج.م${planLines ? `\n${planLines}` : ''}

📸 يمكنك معاينة تفاصيل الوحدة والصور والموقع على الخريطة عبر الرابط:
${propertyUrl}

هل يناسبكم تحديد موعد للمعاينة على الطبيعة اليوم أو غداً؟`;
  }

  if (eventType === 'sold_unit') {
    let altText = '';
    if (alternativeProperties.length > 0) {
      altText = `\n\nولكن يسعدنا إخبارك بتوفر وحدات بديلة ممتازة بنفس المنطقة والمواصفات:\n` +
        alternativeProperties.slice(0, 2).map((alt) => `🔹 ${alt.title_ar} - بسعر ${(alt.price || 0).toLocaleString('en-US')} ج.م`).join('\n') +
        `\n\nتصفح البدائل: ${origin}/properties`;
    }

    return `مرحباً أ. ${clientName}،
معك إدارة المبيعات بشركة 1Line للحلول العقارية بسوهاج.

نود إحاطتكم علماً بأنه قد تم رسمياً حجز وبيع الوحدة التالية:
🔒 ${propertyTitle} في ${areaName}${altText}

يسعدنا مساعدتك في اختيار وحجز أفضل وحدة بديلة تناسب ميزانيتك. هل تود أن نرسل لك قائمة البدائل المتاحة؟`;
  }

  if (eventType === 'price_drop') {
    return `فرصة استثمارية عاجلة ⚡
مرحباً أ. ${clientName}،
معك مستشار شركة 1Line بسوهاج.

نود إعلامكم بتحديث سعر مميز وتسهيلات دفع استثنائية على الوحدة:
🏠 ${propertyTitle}
📍 ${areaName}
🔥 السعر الجديد: ${priceFormatted} ج.م${property.installmentYears ? ` (تقسيط حتى ${property.installmentYears} سنوات)` : ''}

🔗 رابط المعاينة المباشرة:
${propertyUrl}

الوحدة متاحة بأسبقية الحجز، هل تود تأكيد المعاينة؟`;
  }

  return `مرحباً أ. ${clientName}، نود متابعة طلبك العقاري مع شركة 1Line بسوهاج بخصوص ${propertyTitle}.`;
}
