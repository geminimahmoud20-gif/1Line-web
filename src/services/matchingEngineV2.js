// src/services/matchingEngineV2.js
// 1Line OS Multi-Criteria Real Estate Matching Engine (Version 2)
// Implements 1Line Official Playbook: Multi-factor scoring, Negative/Dislike filtering,
// 3-Tier Nomination Pack generation, and Automated SearchRequest fallback with 7-day SLA.

import { createNominationPack, createSearchRequestDraft } from '../models/schema.js';
import { normalizeAreaKey } from '../utils/areasData.js';
import { paymentTerms, hasInstallmentPlan } from '../utils/paymentTerms.js';

export const MATCH_THRESHOLDS = {
  EXCELLENT: 85,
  GOOD: 70,
  SUITABLE: 60,
  MINIMUM_FOR_NOMINATION: 60
};

/**
 * Calculates a multi-factor score (0 - 100) comparing a Buyer Profile or Lead with an Inventory Property.
 * Respects negative filters (rejected options, disliked developers, Gate 1 failures).
 */
export function calculateMatchScore(buyerProfileOrLead, property, _options = {}) {
  if (!buyerProfileOrLead || !property) {
    return {
      score: 0,
      isExcluded: true,
      exclusionReason: 'Missing lead or property data',
      breakdown: { area: 0, budget: 0, type: 0, purpose: 0, developer: 0 },
      reasons: []
    };
  }

  // Extract lead / profile criteria
  const profile = buyerProfileOrLead.buyerProfile || buyerProfileOrLead.details || buyerProfileOrLead;
  
  // ── 1. NEGATIVE & EXCLUSION FILTERING ───────────────────────────────────────
  // A) Deleted or Hidden Properties
  if (property.isDeleted || property.status === 'trash' || property.status === 'hidden' || property.status === 'sold' || ['pending', 'rejected'].includes(property.approval)) {
    return {
      score: 0,
      isExcluded: true,
      exclusionReason: 'العقار غير متاح أو تم بيعه/حذفه',
      breakdown: { area: 0, budget: 0, type: 0, purpose: 0, developer: 0 },
      reasons: []
    };
  }

  // B) Rejection History (Client previously declined this specific property)
  const rejectedPropertyIds = new Set([
    ...(buyerProfileOrLead.rejectedPropertyIds || []),
    ...(profile.rejectedPropertyIds || []),
    // the advisor set this listing aside for this client («مش مناسب»)
    ...(profile.matchDismissed || []),
    ...((profile.rejectedOptions || []).map(r => r.propertyId))
  ]);

  if (rejectedPropertyIds.has(property.id)) {
    return {
      score: 0,
      isExcluded: true,
      exclusionReason: 'العقار مرفوض مسبقاً من قِبل العميل',
      breakdown: { area: 0, budget: 0, type: 0, purpose: 0, developer: 0 },
      reasons: []
    };
  }

  // C) Developer Exclusion / Disliked Developers
  const dislikedDevs = new Set([
    ...(buyerProfileOrLead.dislikedDeveloperIds || []),
    ...(profile.dislikedDeveloperIds || [])
  ]);

  if (property.developerId && dislikedDevs.has(property.developerId)) {
    return {
      score: 0,
      isExcluded: true,
      exclusionReason: 'المطور العقاري مستبعد برغبة العميل',
      breakdown: { area: 0, budget: 0, type: 0, purpose: 0, developer: 0 },
      reasons: []
    };
  }

  // D) Gate 1 Failure (Unverified or rejected technical/legal check)
  if (property.gate1Passed === false) {
    return {
      score: 0,
      isExcluded: true,
      exclusionReason: 'العقار لم يستوفِ تدقيق البوابة 1 (الفحص القانوني/الفني)',
      breakdown: { area: 0, budget: 0, type: 0, purpose: 0, developer: 0 },
      reasons: []
    };
  }

  // ── 2. MULTI-FACTOR SCORING (100 Points Total) ──────────────────────────────
  let areaScore;
  let budgetScore;
  let typeScore;
  let purposeScore;
  let developerScore = 0;
  const reasons = [];

  // A. AREA FACTOR (25 Points Max)
  const propAreaKey = normalizeAreaKey(property.areaKey || property.area);
  const targetAreas = [
    ...(profile.targetSectors || []),
    ...(profile.targetNeighborhoods || []),
    ...(profile.targetCities || []),
    profile.area,
    buyerProfileOrLead.area
  ].filter(Boolean).map(a => normalizeAreaKey(a));

  if (targetAreas.length > 0) {
    if (targetAreas.includes(propAreaKey) || targetAreas.includes('all')) {
      areaScore = 25;
      reasons.push('نفس المنطقة المستهدفة');
    } else {
      areaScore = 10;
      reasons.push('منطقة قريبة ضمن نطاق المحافظة');
    }
  } else {
    areaScore = 15;
  }

  // B. BUDGET FACTOR (25 Points Max)
  const propPrice = typeof property.price === 'number'
    ? property.price
    : parseInt(String(property.price || 0).replace(/[^0-9]/g, ''), 10) || 0;

  const budgetMin = profile.budgetMin || 0;
  const budgetMax = profile.budgetMax || profile.budget || buyerProfileOrLead.budget || 0;

  if (budgetMax > 0 && propPrice > 0) {
    const diffRatio = (propPrice - budgetMax) / budgetMax;

    if (diffRatio <= 0 && propPrice >= budgetMin) {
      budgetScore = 25;
      reasons.push('مطابق للميزانية المحددة');
    } else if (diffRatio <= 0.10 && diffRatio > 0) {
      budgetScore = 20;
      reasons.push('ضمن هامش التحدي (+10% كحد أقصى)');
    } else if (diffRatio < 0 && propPrice < budgetMin) {
      budgetScore = 22;
      reasons.push('أقل من الحد الأدنى للميزانية (توفير للعميل)');
    } else if (diffRatio <= 0.20) {
      budgetScore = 14;
      reasons.push('يتطلب زيادة ميزانية (+15-20%)');
    } else {
      budgetScore = 0;
    }
  } else {
    budgetScore = 12;
  }

  // C. PROPERTY TYPE FACTOR (20 Points Max)
  const propType = (property.type || property.category || '').toLowerCase();
  const targetTypes = [
    ...(profile.propertyTypes || []),
    profile.propertyType,
    buyerProfileOrLead.propertyType
  ].filter(Boolean).map(t => String(t).toLowerCase());

  if (targetTypes.length > 0) {
    if (targetTypes.includes(propType) || targetTypes.includes('all')) {
      typeScore = 20;
      reasons.push('نفس نوع العقار المطلوب');
    } else if (
      (targetTypes.includes('office') && propType === 'administrative') ||
      (targetTypes.includes('administrative') && propType === 'office') ||
      (targetTypes.includes('retail') && propType === 'commercial')
    ) {
      typeScore = 16;
      reasons.push('نوع عقار متقارب ومناسب للاستخدام');
    } else {
      typeScore = 5;
    }
  } else {
    typeScore = 12;
  }

  // D. PURPOSE & SUITABILITY FACTOR (15 Points Max)
  const purpose = (profile.purpose || 'residence').toLowerCase();
  if (purpose.includes('invest') || purpose.includes('استثمار')) {
    const hasRoi = Boolean(property.expectedRoi || property.rentalYield || property.monthlyInstallment);
    if (hasRoi) {
      purposeScore = 15;
      reasons.push('فرصة استثمارية ذات عائد وخطة سداد ملائمة');
    } else {
      purposeScore = 10;
    }
  } else if (purpose.includes('clinic') || purpose.includes('عيادة') || purpose.includes('commercial') || purpose.includes('تجاري')) {
    if (propType === 'clinic' || propType === 'retail' || propType === 'commercial') {
      purposeScore = 15;
      reasons.push('مرخص ومؤهل للنشاط التجاري/الطبي المطلوب');
    } else {
      purposeScore = 5;
    }
  } else {
    const wantedRooms = profile.roomsMin || 1;
    const propRooms = Number(property.bedrooms || property.rooms || 0);
    if (propRooms >= wantedRooms) {
      purposeScore = 15;
      reasons.push('سكن ملائم بعدد غرف مستوفٍ لاحتياج الأسرة');
    } else {
      purposeScore = 10;
    }
  }

  // E. DEVELOPER & VERIFICATION SCORECARD (15 Points Max)
  if (property.gate1Passed === true) {
    developerScore += 10;
    reasons.push('مفحوص ومجاز رسمياً عبر البوابة 1');
  } else {
    developerScore += 5;
  }

  if (property.developerScorecard?.isApproved || property.developerScorecard?.totalScore >= 3.5) {
    developerScore += 5;
    reasons.push('مطور معتمد بالفئة الأولى');
  } else if (!property.developerId) {
    developerScore += 5;
  }

  const totalScore = Math.min(100, Math.round(areaScore + budgetScore + typeScore + purposeScore + developerScore));

  return {
    score: totalScore,
    isExcluded: false,
    exclusionReason: null,
    breakdown: {
      area: areaScore,
      budget: budgetScore,
      type: typeScore,
      purpose: purposeScore,
      developer: developerScore
    },
    reasons
  };
}

const money = (n) => `${Math.round(Number(n)).toLocaleString('en-US')} ج.م`;
const perMeter = (p) => (Number(p?.price) > 0 && Number(p?.size) > 0 ? Number(p.price) / Number(p.size) : 0);

/** What a client is told about a pick: only what is written on the listing itself */
export function listingFacts(p = {}) {
  const terms = paymentTerms(p);
  return [
    p.locationName_ar || '',
    Number(p.size) > 0 ? `${p.size} م²` : '',
    perMeter(p) ? `سعر المتر ${money(perMeter(p))}` : '',
    hasInstallmentPlan(terms) ? `${terms.down ? `مقدم ${money(terms.down)} و` : ''}قسط حوالي ${money(terms.monthly)} شهرياً` : ''
  ].filter(Boolean).join(' · ');
}

/**
 * Evaluates all inventory properties for a given lead, filters out exclusions,
 * and generates a 3-tier nomination pack (Closest, Value, Challenge).
 * If suitable matches are fewer than 3, auto-generates a SearchRequest with 7-day SLA.
 */
export function rankAndNominateProperties(buyerProfileOrLead, properties = [], options = {}) {
  if (!buyerProfileOrLead) {
    return {
      matches: [],
      nominationPack: [],
      canAssemble3TierPack: false,
      needsSearchRequest: true,
      searchRequestDraft: null
    };
  }

  const personId = buyerProfileOrLead.personId || buyerProfileOrLead.id || 'lead_temp';

  // 1. Score every active property
  const evaluated = properties
    .map(prop => {
      const result = calculateMatchScore(buyerProfileOrLead, prop, options);
      // `scorer`: the CRM's one scoring (utils/matchingEngine scoreForBuyer), so this list gives the same
      // percentage as the alerts and the matching screen. The exclusions above still apply first.
      if (options.scorer && !result.isExcluded) {
        const fit = options.scorer(prop, buyerProfileOrLead);
        if (!fit) return { property: prop, ...result, score: 0, isExcluded: true, exclusionReason: 'خارج المعايير الأساسية للعميل' };
        return { property: prop, ...result, score: fit.score, reasons: fit.reasons, misses: fit.misses, missing: fit.missing };
      }
      return {
        property: prop,
        ...result
      };
    })
    .filter(item => !item.isExcluded && item.score >= (options.minScore || MATCH_THRESHOLDS.SUITABLE))
    .sort((a, b) => b.score - a.score);

  // 2. Select Tier 1: Closest Match (الأقرب للطلب)
  const closestItem = evaluated[0] || null;

  // 3. Select Tier 2: Best Value (القيمة)
  let valueItem = null;
  if (evaluated.length > 1) {
    const candidates = evaluated.slice(1);
    const sized = candidates.filter((c) => Number(c.property.size) > 0 && Number(c.property.price) > 0);
    const pool = sized.length > 0 ? sized : candidates;
    valueItem = pool.reduce((best, curr) => {
      const bestPricePerM = (Number(best.property.price) || 0) / (Number(best.property.size) || 1);
      const currPricePerM = (Number(curr.property.price) || 0) / (Number(curr.property.size) || 1);
      return currPricePerM < bestPricePerM ? curr : best;
    }, pool[0]);
  }

  // 4. Select Tier 3: Challenge Option (التحدي)
  let challengeItem = null;
  if (evaluated.length > 2) {
    const remaining = evaluated.filter(i => i.property.id !== closestItem?.property.id && i.property.id !== valueItem?.property.id);
    challengeItem = remaining[0] || evaluated[2];
  }

  // Check if we have 3 distinct properties
  const canAssemble3TierPack = Boolean(closestItem && valueItem && challengeItem &&
    closestItem.property.id !== valueItem.property.id &&
    valueItem.property.id !== challengeItem.property.id &&
    closestItem.property.id !== challengeItem.property.id
  );

  let nominationPack = [];
  if (canAssemble3TierPack) {
    const picks = [closestItem, valueItem, challengeItem];
    const ppm = perMeter(valueItem.property);
    const cheapestMeter = ppm > 0 && picks.every((x) => !perMeter(x.property) || perMeter(x.property) >= ppm);
    // The titles say only what the numbers show: «value» is the lowest price per m² when it really is
    const titles = ['الأقرب لطلبه', cheapestMeter ? 'أقل سعر للمتر' : 'اختيار تاني', 'اختيار تالت'];
    nominationPack = createNominationPack(
      personId,
      ...picks.map((x) => ({ id: x.property.id, writtenRationale: listingFacts(x.property) || x.property.title_ar || 'وحدة من عقاراتنا' }))
    ).map((nom, i) => ({ ...nom, title_ar: titles[i], description_ar: '', matchScore: picks[i].score }));
  }

  // 5. Automated SearchRequest Detection (7-Day SLA fallback)
  const needsSearchRequest = !canAssemble3TierPack;
  let searchRequestDraft = null;

  if (needsSearchRequest) {
    const specs = {
      targetArea: buyerProfileOrLead.area || buyerProfileOrLead.details?.area || 'سوهاج',
      budget: buyerProfileOrLead.budget || buyerProfileOrLead.details?.budget || 0,
      propertyType: buyerProfileOrLead.propertyType || buyerProfileOrLead.details?.propertyType || 'apartment',
      purpose: buyerProfileOrLead.buyerProfile?.purpose || 'residence',
      matchedInventoryCount: evaluated.length
    };
    searchRequestDraft = createSearchRequestDraft(personId, specs, options.inventoryAssignee || 'Engy');
  }

  return {
    matches: evaluated,
    nominationPack,
    canAssemble3TierPack,
    needsSearchRequest,
    searchRequestDraft,
    count: evaluated.length
  };
}

/**
 * Formats a 3-tier nomination pack into a professional client WhatsApp message.
 */
export function formatNominationWhatsAppPitch(lead, nominationPack, propertiesMap = {}, linkFor = null) {
  const clientName = lead.name || 'عميلنا الكريم';

  if (!nominationPack || nominationPack.length < 3) {
    return `أهلاً بحضرتك ${clientName}، بنجهّز لك الترشيحات المناسبة لطلبك من 1Line وهنبعتها لحضرتك.`;
  }

  const blocks = nominationPack.slice(0, 3).map((nom, i) => {
    const p = propertiesMap[nom.propertyId] || {};
    return [
      `*${i + 1}. ${p.title_ar || p.title_en || 'وحدة مختارة'}*`,
      Number(p.price) > 0 ? `💰 السعر: ${money(p.price)}` : '',
      nom.writtenRationale ? `📍 ${nom.writtenRationale}` : '',
      linkFor ? `🔗 ${linkFor(nom.propertyId)}` : ''
    ].filter(Boolean).join('\n');
  });

  return `أهلاً بحضرتك ${clientName}،
بناءً على طلبك رشّحنا لحضرتك 3 اختيارات من 1Line:

${blocks.join('\n\n')}

تحب نحدد ميعاد معاينة لأي واحد فيهم؟`;
}
