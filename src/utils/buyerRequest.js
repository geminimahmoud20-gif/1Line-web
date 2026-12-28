// =============================================================
//  What a buyer is asking for, in one shape, whoever he is: a client who answered «رشح لي عقاري» on the
//  site, a client the team entered by hand (kind, area, budget, and what the advisor wrote in «طلب العميل»),
//  or a buyer request. Matching (utils/matchingEngine) always scores a listing against this shape, so the
//  alerts, the matching screen and the client's own file agree. Pure: tests/unit/buyer-request.test.mjs.
// =============================================================
import { assetClass } from './marketStats.js';
import { KINDS, cleanAnswers, FAMILY_SIZES } from './buyerMatch.js';
import { normalizeAreaKey, getAreas, areaListLoaded } from './areasData.js';
import { areaNameOf, isKnownArea } from './areaLookup.js';
import { parseMoney } from './crmLeadViews.js';
import { areaLabel } from './placeLabels.js';

const KIND_IDS = new Set(KINDS.map((k) => k.id));
const text = (v) => String(v ?? '').trim();

// «رشح لي عقاري» kind -> the demand board's own property-type values (components/common/AddDemandModal,
// components/demands/demandCategories): lets a quiz answer publish on the same board as a hand-written request.
const DEMAND_TYPE_BY_KIND = {
  residential: 'apartment', villa: 'villa', commercial: 'commercial', administrative: 'office',
  building: 'building', land: 'land', agricultural: 'agri_land', industrial: 'industrial_land'
};
export const demandTypeFromKind = (kindId) => DEMAND_TYPE_BY_KIND[kindId] || 'apartment';

/** Bedrooms → the family size whose need they cover (the matching asks for rooms by family) */
const familyForRooms = (rooms) => {
  const r = Number(rooms) || 0;
  if (!r) return '';
  return (FAMILY_SIZES.find((f) => f.rooms >= r) || FAMILY_SIZES[FAMILY_SIZES.length - 1]).id;
};

const kindFrom = (type) => {
  const t = text(type);
  if (!t) return '';
  const cls = assetClass({ type: t });
  if (KIND_IDS.has(cls)) return cls;
  return KIND_IDS.has(t) ? t : '';
};

// «سوهاج» alone is the whole governorate, not a place to match on; forms also left 'undefined' behind
const NO_AREA = new Set(['سوهاج', 'محافظة سوهاج', 'sohag', 'undefined', 'null', 'other']);
const areaKeyOf = (raw) => (NO_AREA.has(text(raw).toLowerCase()) ? '' : normalizeAreaKey(text(raw)));

/** The fields the advisor can fill in «طلب العميل» (what the editor saves into details.matchAnswers) */
export const REQUEST_EDIT_FIELDS = ['kind', 'areas', 'payment', 'budget', 'down', 'monthly', 'minSize', 'family', 'delivery', 'purpose'];

/**
 * The request of a lead or buyer request:
 *   answers  — in the shape utils/buyerMatch scores (kind, areas, payment, budget, down, monthly, minSize, family, delivery, purpose, priorities)
 *   complete — he answered the website's questions himself: what he left out really is «any»
 *   source   — where the answers came from: 'wizard' | 'advisor' | 'fields'
 *   removedAreas — area ids he asked for that are no longer in the CRM's list: not matched on, shown to the advisor
 * `areas`: the CRM's live area list.
 */
export function requestOf(source = {}, areas = getAreas()) {
  const lead = source || {};
  const d = lead.details || {};
  const saved = d.matchAnswers && typeof d.matchAnswers === 'object' ? d.matchAnswers : null;

  // From what a CRM client carries (or a buyer request): the plain fields
  const money = parseMoney(d.budget) || parseMoney(d.expectedPrice) || parseMoney(lead.budget) || parseMoney(d.propertyPrice) || parseMoney(lead.propertyPrice);
  const installments = /تقسيط|installment/i.test(`${d.paymentMethod || lead.paymentMethod || ''} ${d.payment || ''}`);
  const area = areaKeyOf(d.area) || areaKeyOf(lead.area);
  const base = {
    kind: kindFrom(d.propertyType || lead.propertyType || lead.type_ar || lead.propertyKind || (KIND_IDS.has(text(lead.type)) || assetClass({ type: lead.type }) !== 'other' ? lead.type : '')),
    areas: area && area !== 'all' ? [area] : [],
    anyArea: area === 'all',
    payment: installments ? 'installments' : 'cash',
    budget: money ? String(money) : '',
    down: text(d.down || lead.down),
    monthly: text(d.monthly || lead.monthly),
    minSize: text(d.minSize || lead.minSize),
    family: familyForRooms(d.bedrooms || d.rooms || lead.bedrooms),
    priorities: []
  };

  if (!saved) return withLiveAreas({ answers: base, complete: false, source: 'fields' }, areas);

  const clean = cleanAnswers(saved);
  const wizard = Boolean(saved.kind && saved.payment && !saved.advisor);
  // What was written down wins; whatever is empty there still comes from the client's plain fields
  const merged = { ...base };
  for (const [key, value] of Object.entries(clean)) {
    const empty = value === '' || value == null || (Array.isArray(value) && value.length === 0);
    if (!empty) merged[key] = value;
  }
  // payment is always set by cleanAnswers; keep the plain field's reading when the advisor never chose
  if (!saved.payment) merged.payment = base.payment;
  // «أي منطقة» is an answer: the area on his card must not come back over it, and a chosen area replaces it
  if (clean.anyArea) merged.areas = clean.areas;
  merged.anyArea = !merged.areas.length && (clean.anyArea || base.anyArea);
  return withLiveAreas({ answers: merged, complete: wizard, source: wizard ? 'wizard' : 'advisor' }, areas);
}

/** The request without the areas that were deleted; when none is left the area is «not known», never «nowhere» */
function withLiveAreas(req, areas) {
  // An old id of an area the list now names differently is that area (utils/areasData normalizeAreaKey)
  const current = (id) => (isKnownArea(id, areas) || !isKnownArea(normalizeAreaKey(id), areas) ? id : normalizeAreaKey(id));
  const wanted = [...new Set(req.answers.areas.map(current))];
  if (wanted.join() !== req.answers.areas.join()) req = { ...req, answers: { ...req.answers, areas: wanted } };
  const removedAreas = areaListLoaded(areas) ? wanted.filter((id) => !isKnownArea(id, areas) && !isOutsidePlace(id, areas)) : [];
  if (!removedAreas.length) return { ...req, removedAreas };
  const left = wanted.filter((id) => !removedAreas.includes(id));
  return { ...req, answers: { ...req.answers, areas: left }, complete: req.complete && left.length > 0, removedAreas };
}

/**
 * A place the site offers or someone typed that was never in the CRM's list: Greater Cairo, «مدينة ناصر». It is a
 * real wish, not a deleted area: nothing of ours is there, so nothing matches.
 */
export const isOutsidePlace = (id, areas) => !isKnownArea(id, areas) && (String(id).startsWith('cairo_') || /[\u0600-\u06FF]/.test(String(id)));
/** The name of an area id, in the list or outside it; '' when it is neither */
export const placeNameOf = (id, areas, isAr = true) => areaNameOf(id, areas, isAr)
  || (isOutsidePlace(id, areas) ? areaLabel(id, isAr).replace(/_/g, ' ') : '');

/** The areas a request is matched on, in words: names, «أي منطقة», removed from the list, or not set */
export function requestAreaText({ answers = {}, removedAreas = [] } = {}, areas = [], isAr = true) {
  const names = (answers.areas || []).map((id) => placeNameOf(id, areas, isAr) || (isAr ? 'منطقة مختارة' : 'chosen area'));
  if (names.length) return names.join(isAr ? '، ' : ', ');
  if (answers.anyArea) return isAr ? 'أي منطقة' : 'any area';
  if (removedAreas.length) return isAr ? 'اتشالت من القايمة' : 'no longer in the list';
  return isAr ? 'مش محددة' : 'not set';
}

/** What the request lacks that makes a match uncertain, as readable words (empty when it is complete enough) */
export function missingInRequest(answers = {}) {
  const out = [];
  if (!answers.kind) out.push('نوع العقار');
  if (!(answers.areas || []).length && !answers.anyArea) out.push('المنطقة');
  const priced = answers.payment === 'cash' ? parseMoney(answers.budget) : (parseMoney(answers.down) || parseMoney(answers.monthly) || parseMoney(answers.budget));
  if (!priced) out.push(answers.payment === 'cash' ? 'الميزانية' : 'المقدم أو القسط');
  return out;
}

/** Questions that change the score but were never asked: the percentage counts them as fitting, so the advisor should know */
export function notAskedYet(answers = {}) {
  const home = !answers.kind || KINDS.find((k) => k.id === answers.kind)?.home;
  return [
    home && !answers.family ? 'عدد الأفراد' : '',
    !parseMoney(answers.minSize) ? 'المساحة' : '',
    !answers.purpose ? 'الغرض' : ''
  ].filter(Boolean);
}

export const MIN_INSTALLMENT_DOWN = 250_000;
export const INSTALLMENT_MONTHLY_STEP = 25_000;

/**
 * Validates an installment request:
 * - Down payment must be >= 250,000 EGP
 * - Monthly installment must be >= 25,000 EGP and a multiple of 25,000 EGP
 */
export function validateInstallmentPlan({ down, monthly, isAr = true } = {}) {
  const downNum = parseMoney(down);
  const monthlyNum = parseMoney(monthly);
  const downError = downNum < MIN_INSTALLMENT_DOWN
    ? (isAr ? 'المقدم لازم لا يقل عن 250,000 ج.م' : 'Down payment must be at least 250,000 EGP')
    : '';
  let monthlyError = '';
  if (monthlyNum < INSTALLMENT_MONTHLY_STEP) {
    monthlyError = isAr
      ? 'القسط الشهري لازم لا يقل عن 25,000 ج.م (ومضاعفاتها)'
      : 'Monthly installment must be at least 25,000 EGP (and multiples)';
  } else if (monthlyNum % INSTALLMENT_MONTHLY_STEP !== 0) {
    monthlyError = isAr
      ? 'القسط الشهري لازم يكون من مضاعفات 25,000 ج.م (25، 50، 75 ألف...)'
      : 'Monthly installment must be a multiple of 25,000 EGP';
  }
  const ok = !downError && !monthlyError;
  const message = [downError, monthlyError].filter(Boolean).join(' — ');
  return { ok, downNum, monthlyNum, downError, monthlyError, message };
}

export const MIN_CASH_BUDGET = 1_000_000;
export const CASH_BUDGET_STEP = 100_000;

/**
 * Validates a cash request:
 * - Budget must be >= 1,000,000 EGP
 * - Budget must be in 100,000 EGP increments
 */
export function validateCashBudget({ budget, isAr = true } = {}) {
  const budgetNum = parseMoney(budget);
  let error = '';
  if (budgetNum < MIN_CASH_BUDGET) {
    error = isAr
      ? 'الميزانية في الكاش لازم لا تقل عن 1,000,000 ج.م'
      : 'Minimum cash budget is 1,000,000 EGP';
  } else if (budgetNum % CASH_BUDGET_STEP !== 0) {
    error = isAr
      ? 'الميزانية في الكاش لازم تكون بمعدل 100,000 ج.م (مليون، مليون و100 ألف...)'
      : 'Cash budget must be in 100,000 EGP increments';
  }
  return { ok: !error, budgetNum, error, message: error };
}
