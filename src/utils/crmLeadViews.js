// =============================================================
//  Pure helpers behind the CRM leads views (CrmAdminPanel): dashboard counters and the
//  filter for the leads table. Kept free of React so tests/unit/crm-lead-views.test.mjs can
//  run them directly.
// =============================================================

import { stageOf } from './dealStages.js';
import { egyptMobile } from './egyptMobile.js';
import { attemptsOf } from './stageGate.js';
import { STAGE_RANK } from './stages.js';
import { assigneeValue } from './assignees.js';
import { officeElapsedMs, OFFICE_DAY_MS } from './officeTime.js';
import { normalizeArabicText } from './semanticSearchEngine.js';

export function getNormalizedPropertyStatus(prop) {
  if (!prop) return 'published';
  if (prop.isDeleted || prop.status === 'trash') return 'trash';
  if (prop.status === 'sold') return 'sold';
  if (prop.status === 'under_negotiation' || prop.status === 'negotiating') return 'under_negotiation';
  if (prop.status === 'hidden' || prop.status === 'archived' || prop.status === 'draft' || prop.isArchived) return 'hidden';
  return 'published';
}

/** Listing statuses that are on the site and still for sale (a contracted or sold one is not «معروض») */
export const LISTED_STATUSES = ['published', 'under_negotiation', 'reserved', 'deposit_paid'];

/** A real listing that visitors can see now: not a sample, not deleted or archived, approved, and still for sale */
export const isListedOnSite = (p) => Boolean(p) && !p.isDemo && !p.isDeleted && !p.isArchived
  && p.approval !== 'pending' && p.approval !== 'rejected'
  && LISTED_STATUSES.includes(p.status || 'published');

/** Dashboard counters for the given leads */
export function computeCrmAnalytics(leads = []) {
  const todayStr = new Date().toDateString();
  let todayCount = 0;
  let buyersCount = 0;
  let sellersCount = 0;
  let brokersCount = 0;
  let requestsCount = 0;
  let closedCount = 0;

  for (const l of leads) {
    if (l.timestamp && new Date(l.timestamp).toDateString() === todayStr) todayCount++;
    if (l.type === 'buyer') buyersCount++;
    else if (l.type === 'seller') sellersCount++;
    else if (l.type === 'broker') brokersCount++;
    else if (l.type === 'request') requestsCount++;
    if (l.status === 'closed') closedCount++;
  }

  return {
    todayCount,
    buyersCount,
    sellersCount,
    brokersCount,
    requestsCount,
    closedCount,
    conversionSuccess: leads.length > 0 ? Math.round((closedCount / leads.length) * 100) + '%' : '0%'
  };
}

// ── Shared lead helpers ──────────────────────────────────────────────────────

/** ms since epoch from an ISO string, a number, a Date or a Firestore Timestamp; 0 when unknown */
export function toMs(v) {
  if (!v) return 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'string') { const t = Date.parse(v); return Number.isNaN(t) ? 0 : t; }
  if (v instanceof Date) return v.getTime();
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v.seconds === 'number') return v.seconds * 1000;
  return 0;
}

export const leadCreatedMs = (l) => toMs(l?.createdAt) || toMs(l?.timestamp);

/** Same rules as securityShield.normalizePhoneNumber, kept here so this file stays dependency-free */
export function phoneKey(phone) {
  if (!phone || typeof phone !== 'string') return '';
  let d = phone
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06F0))
    .replace(/[^0-9]/g, '');
  const mobile = egyptMobile(d);
  if (mobile) return mobile;
  if (d.startsWith('0020') && d.length === 14) d = '0' + d.slice(4);
  // +20 prepended to a number that already carried +20 (a past bug in a few forms built the lead's
  // phone by stripping only a leading 0, so a client who pasted their number with the dial code
  // already in front ended up with it twice): same fix as the 0020 case above
  else if (d.startsWith('2020') && d.length === 14) d = '0' + d.slice(4);
  else if (d.startsWith('20') && d.length === 12) d = '0' + d.slice(2);
  return d.length >= 8 ? d : '';
}

/** Why a deal was lost. Required when a lead moves to 'lost' so the reasons can be counted. */
export const LOST_REASONS = [
  // buyers
  { id: 'price', ar: 'السعر / الميزانية مش مناسبة', en: 'Price / budget mismatch', side: 'buyer' },
  { id: 'bought_elsewhere', ar: 'اشترى أو أجّر من مكان تاني', en: 'Bought elsewhere', side: 'buyer' },
  { id: 'financing', ar: 'مشكلة تمويل أو سيولة', en: 'Financing issue', side: 'buyer' },
  { id: 'no_match', ar: 'مفيش عقار مناسب عندنا', en: 'No matching property', side: 'buyer' },
  // owners selling a property
  { id: 'not_owner', ar: 'مش مالك العقار (سمسار أو وسيط)', en: 'Not the owner', side: 'seller' },
  { id: 'not_selling', ar: 'العقار مش للبيع دلوقتي', en: 'Not for sale right now', side: 'seller' },
  { id: 'price_too_high', ar: 'السعر المطلوب أعلى من السوق ومش مستعد يتفاوض', en: 'Asking price above market', side: 'seller' },
  { id: 'refused_terms', ar: 'رفض العقد الحصري أو الأتعاب', en: 'Refused exclusivity or fees', side: 'seller' },
  { id: 'docs_issue', ar: 'مستندات الملكية ناقصة أو فيها مشكلة', en: 'Ownership documents issue', side: 'seller' },
  { id: 'sold_elsewhere', ar: 'باع من مكان تاني أو مع وسيط تاني', en: 'Sold elsewhere', side: 'seller' },
  { id: 'weak_marketing', ar: 'الوحدة ضعيفة تسويقيًا (شارع ضيق أو من غير ميزة قوية)', en: 'Weak to market (narrow street, no strong feature)', side: 'seller' },
  { id: 'out_of_scope', ar: 'العقار خارج نطاق شغلنا (منطقة أو نوع)', en: 'Outside our scope', side: 'seller' },
  { id: 'property_rejected', ar: 'تم رفض العقار من الإدارة', en: 'Property rejected by management', side: 'seller' },
  // both
  { id: 'no_response', ar: 'مش بيرد', en: 'No response' },
  { id: 'changed_mind', ar: 'أجّل أو غيّر رأيه', en: 'Postponed / changed mind' },
  { id: 'not_serious', ar: 'غير جاد / بيانات غلط', en: 'Not serious / bad data' },
  { id: 'other', ar: 'سبب آخر', en: 'Other' }
];

/** The reasons that make sense for this client: an owner selling is not asked about budget or financing */
export const lostReasonsFor = (lead) => {
  const side = isSellerLead(lead || {}) ? 'seller' : 'buyer';
  return LOST_REASONS.filter((r) => !r.side || r.side === side);
};

/** Where a lead came from, in a few buckets the team can filter and count by */
export const LEAD_SOURCES = [
  { id: 'website', ar: 'الموقع', en: 'Website' },
  { id: 'whatsapp', ar: 'واتساب', en: 'WhatsApp' },
  { id: 'ads', ar: 'إعلانات', en: 'Ads' },
  { id: 'broker', ar: 'وسيط', en: 'Broker' },
  { id: 'referral', ar: 'ترشيح', en: 'Referral' },
  { id: 'import', ar: 'استيراد ملف', en: 'File import' },
  { id: 'manual', ar: 'إدخال يدوي', en: 'Manual entry' },
  { id: 'other', ar: 'أخرى', en: 'Other' }
];

export function leadSourceKey(l = {}) {
  const raw = `${l.source || ''} ${l.utmSource && l.utmSource !== 'مباشر' ? l.utmSource : ''}`.toLowerCase();
  if (/import|استيراد|ملف|excel|csv|sheet/.test(raw)) return 'import';
  if (/وسيط|وسطاء|broker|شريك|partner/.test(raw)) return 'broker';
  if (/ترشيح|referral|refer/.test(raw)) return 'referral';
  if (/\b(facebook|fb|instagram|ig|google|tiktok|ads?|cpc|meta)\b|إعلان|اعلان|campaign/.test(raw)) return 'ads';
  if (/whats|واتس/.test(raw)) return 'whatsapp';
  if (/direct entry|manual|يدوي|crm|admin|مكالمة|هاتف|walk/.test(raw)) return 'manual';
  if (!raw.trim() || /web|site|موقع|form|نموذج|online|بوابة|portal|client_account|حساب|تسجيل/.test(raw)) return 'website';
  return 'other';
}

// Campaign names the site records for visits that came without one (visitorTracker)
const NO_CAMPAIGN = new Set(['', 'direct', 'organic', 'none', 'direct_visit', 'organic_referral']);

/**
 * The ad campaign that brought a lead, from the link it clicked (utm_campaign / utm_content), or
 * null for a visit that came without one: { campaign, ad, source }.
 */
export function leadCampaign(l = {}) {
  const a = l.marketingAttribution || {};
  const campaign = String(a.campaign || l.utmCampaign || '').trim();
  if (NO_CAMPAIGN.has(campaign.toLowerCase())) return null;
  return {
    campaign: campaign.slice(0, 60),
    ad: String(a.content || '').trim().slice(0, 60),
    source: String(a.source || l.utmSource || '').trim().slice(0, 30)
  };
}

/** Extract requested visit / appointment date from lead object */
export function getLeadVisitDate(l = {}) {
  const d = l.details || {};
  // The booked day comes before the day they asked for
  return l.siteVisit?.visitDate || l.visitDate || l.date || d.visitDate || null;
}

/** Extract requested visit / appointment time slot from lead object */
export function getLeadVisitSlot(l = {}) {
  const d = l.details || {};
  if (l.siteVisit?.visitDate) return l.siteVisit.visitTime || null;
  return l.visitSlot || l.slot || d.visitSlot || null;
}

export function isViewingLead(l = {}) {
  const type = (l.type || '').toLowerCase();
  const notes = (l.notes || '').toLowerCase();
  return (
    type === 'viewing_request' ||
    type === 'visit' ||
    type === 'viewing' ||
    !!l.siteVisit ||
    !!l.details?.visitDate ||
    !!l.date ||
    !!l.visitDate ||
    notes.includes('معاينة') ||
    notes.includes('زيارة')
  );
}

/**
 * The list a person lands on in العملاء. Everyone starts on «الكل»; only a property manager, who works the owners'
 * offers, starts on «بيع». A salesperson used to start on «طلبات معاينة», so a person with clients saw an empty list
 * («٢ عميل · ٠ ظاهر بالفلتر») and thought their clients were missing.
 */
export const defaultLeadFilter = (role) => (role === 'property_manager' ? 'seller' : 'all');

export function isSellerLead(l = {}) {
  const type = (l.type || '').toLowerCase();
  const notes = (l.notes || '').toLowerCase();
  return Boolean(
    type === 'seller' ||
    type === 'valuation' ||
    // The one-step card on /sell and /valuation (type seller_instant, source «Portals 1-Step (sell)») asks owner or broker
    type === 'seller_instant' ||
    !!l.details?.sellerRole ||
    // Saved from a unit added in the CRM («إضافة وحدة من الـ CRM»): the contact offers that unit, owner or broker.
    // Older ones have type 'broker' (the partner portal uses it too, so the type alone says nothing) and only this link.
    (Array.isArray(l.details?.listingIds) && l.details.listingIds.length > 0 && !!l.details?.listedBy) ||
    /portals 1-step \((sell|valuation)\)/i.test(String(l.source || '')) ||
    !!l.details?.askingPrice ||
    // Old leads with no type at all: the only trace of a sale offer is the text of its note
    (!type && notes.includes('عرض بيع')) ||
    (l.landingPage && l.landingPage.includes('/sell'))
  );
}

/**
 * What an owner's request still lacks for a listing: the size, the address and photos (the price is the team's to set
 * after the viewing). [] for anyone who is not an owner selling. The quick request on /sell asked for none of these.
 */
export const SELLER_DETAIL_LABELS = { size: 'المساحة', address: 'العنوان', photos: 'صور العقار' };
export function sellerMissing(l = {}) {
  if (!isSellerLead(l)) return [];
  const d = l.details || {};
  const out = [];
  if (!(Number(d.size) > 0)) out.push('size');
  if (!String(d.address || '').trim()) out.push('address');
  if (!(Array.isArray(d.images) && d.images.some((u) => typeof u === 'string' && u))) out.push('photos');
  return out;
}

/** An owner's request still worth completing: open, and lacking the size, the address or photos */
export const needsDetails = (l = {}) => !l.isArchived && !['lost', 'closed', 'inactive'].includes(l.status) && sellerMissing(l).length > 0;

/**
 * Someone known to want to buy: not an owner selling, an investor, a broker, a client account or a visit request
 * (those have their own chips). A site account says nothing about what the person wants (the sign-up asks only name,
 * number and email), so it stays under «حسابات جديدة» until someone classifies it. The «شراء» chip used to take only
 * type 'buyer', so a client entered or imported as a «طلب خاص» (type 'request'), a website demand or with no type
 * never showed up under it.
 */
export function isBuyerLead(l = {}) {
  const type = (l.type || '').toLowerCase();
  if (type === 'investor' || type === 'broker') return false;
  return !isSellerLead(l) && !isViewingLead(l) && !isAccountLead(l);
}

/** The «شراء» list: known buyers, and everyone who asked to view a unit (they are buying too, whatever the form called it) */
export function isBuyingClient(l = {}) {
  const type = (l.type || '').toLowerCase();
  if (type === 'investor' || type === 'broker') return false;
  return isBuyerLead(l) || (isViewingLead(l) && !isSellerLead(l) && !isAccountLead(l));
}

// The types a site sign-up is saved with (client_account* are older records)
const ACCOUNT_TYPES = ['account', 'client_registration', 'client', 'client_account', 'client_account_verified'];
const fromSignup = (l) => /حساب|client_account/i.test(String(l?.source || ''));

/**
 * Someone who only registered an account on the site: they have not said they want to buy or sell, so they belong to
 * neither pipeline until someone asks them. Any other type (a viewing, a price offer, a purchase…) is a real request,
 * whatever the source says: a sign-up that later sent a request keeps «تسجيل حساب بالموقع» as its source.
 */
export function isAccountLead(l = {}) {
  const type = (l.type || '').toLowerCase();
  if (type) return ACCOUNT_TYPES.includes(type);
  return fromSignup(l);
}

// What the sign-up's note says when it was made to call or message us (context/ClientAuthContext)
export const WANTED_CONTACT = /كان عايز (يتصل بينا|يكلمنا)/;

/**
 * Someone who only opened an account: they asked for nothing, did not ask to call or message us, and nobody has
 * worked them. Not a client yet, so they stay under «حسابات المنصة»: not in the clients list, not given to a
 * salesperson, no first-call task and no waiting timer. Any sign of the above brings them back on their own.
 */
export function isSignupOnly(l = {}) {
  if (!isAccountLead(l) || (l.status && l.status !== 'new')) return false;
  if (l.firstContactedAt || l.lastContactedAt || l.lastWhatsAppAt || l.nextFollowUpAt || Number(l.requestCount) > 1) return false;
  if (Array.isArray(l.outcomes) && l.outcomes.length) return false;
  if (WANTED_CONTACT.test(String(l.notes || ''))) return false;
  return !(Array.isArray(l.activityLogs) && l.activityLogs.some((x) => x?.agent && x.agent !== 'النظام' && x.kind !== 'assign' && x.kind !== 'auto'));
}

/** This record shows its client signed up on the site: a sign-up, one that became a request, or one merged into it */
export const leadShowsAccount = (l = {}) => Boolean(l && (l.hasAccount || isAccountLead(l) || fromSignup(l)));

// ── Money, dates and attention flags (dashboard + filters) ───────────────────

const AR_DIGITS = /[٠-٩۰-۹]/g;
export const toLatin = (str) => String(str).replace(AR_DIGITS, (d) => { const c = d.charCodeAt(0); return String(c >= 0x06F0 ? c - 0x06F0 : c - 0x0660); });
export const normalizeDigits = toLatin;

/**
 * Money from whatever the forms stored: 2500000, "2,500,000", "٢٫٥ مليون", "2.5M", "750 ألف",
 * "EGP 1.2m". A range ("2-3 مليون") counts its lower end. 0 when there is no number.
 */
export function parseMoney(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : 0;
  if (!value) return 0;
  let t = toLatin(value).toLowerCase().replace(/٬/g, ',').replace(/٫/g, '.');
  const m = t.match(/(\d[\d,]*(?:\.\d+)?)/);
  if (!m) return 0;
  const raw = m[1];
  // "2,500,000" → thousands separators; "2,5" (comma decimal) → 2.5
  const num = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(raw) ? Number(raw.replace(/,/g, '')) : Number(raw.replace(',', '.'));
  if (!Number.isFinite(num)) return 0;
  // A range shares the unit written after its upper end: "2-3 مليون"
  const after = t.slice(m.index + raw.length).replace(/^\s*(?:-|–|to|إلى|الى)\s*\d[\d,.]*/, '').slice(0, 14);
  if (/^\s*(مليون|ملايين|million|mn|m\b)/.test(after)) return Math.round(num * 1e6); // 4.1 * 1e6 is 4099999.9999999995
  if (/^\s*(مليار|billion|bn|b\b)/.test(after)) return Math.round(num * 1e9);
  if (/^\s*(ألف|الف|آلاف|الاف|thousand|k\b)/.test(after)) return Math.round(num * 1e3);
  return num;
}

/** YYYY-MM-DD of a moment in the browser's own time zone (toISOString() gives the UTC day) */
export function localDayKey(value = new Date()) {
  const ms = value instanceof Date ? value.getTime() : toMs(value);
  if (!ms) return '';
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// A lead that is finished or paused as «غير متفاعل»: nobody chases it
const isClosedOut = (l) => l.isArchived || l.status === 'closed' || l.status === 'lost' || l.status === 'inactive';
const followUpDay = (l) => (l.nextFollowUpAt ? localDayKey(l.nextFollowUpAt) : '');

/** Follow-up date already passed (open leads only) */
export const isOverdue = (l, todayKey = localDayKey()) => !isClosedOut(l) && !!followUpDay(l) && followUpDay(l) < todayKey;

/** Follow-up due today, or the legacy free-text followUp mentions today's date */
export const isDueToday = (l, todayKey = localDayKey()) => !isClosedOut(l)
  && (followUpDay(l) === todayKey || (typeof l.followUp === 'string' && l.followUp.includes(todayKey)));

export const isUnassigned = (l) => !isSignupOnly(l) && !l.isArchived && l.status !== 'lost' && l.status !== 'closed' && l.status !== 'inactive'
  && (!l.assignedTo || l.assignedTo === 'Unassigned');

/** Open lead with no activity for `hours` (default 48) */
export const STALE_HOURS = 48;
export function isStale(l, now = Date.now(), hours = STALE_HOURS) {
  if (isClosedOut(l)) return false;
  const last = toMs(l.lastActivityAt) || toMs(l.updatedAt) || leadCreatedMs(l);
  return !!last && now - last > hours * 3600 * 1000;
}

// Shared with the pipeline's summary, so both screens give the same open-deal numbers
export const ACTIVE_STAGES = ['new', 'contacted', 'site_visit', 'negotiating', 'closing'];
/** An open deal: not archived, and in a working stage (not won, lost or paused). The one definition every screen counts with. */
export const isOpenLead = (l) => Boolean(l) && !l.isArchived && ACTIVE_STAGES.includes(stageOf(l.status));
export const leadBudget = (l) => {
  // An owner's value is the price he asks, saved as askingPrice by the pipeline or as the form's budget
  const asked = isSellerLead(l) ? (parseMoney(l.askingPrice) || parseMoney(l.details?.askingPrice)) : 0;
  return asked || parseMoney(l.budget) || parseMoney(l.details?.budget) || parseMoney(l.details?.expectedPrice);
};

/**
 * The pipeline's executive totals (KanbanPipeline's overview tiles): open deals, counted and summed
 * once per phone number, never once per lead record. Two open leads sharing a phone are a client who
 * filled a second form before the merge caught it (api/_merge-core.js merges most of these, but a
 * delay or a missed sweep can leave one behind) — the same conversation twice, not two real deals.
 * Counting both would overstate every total here, so the one with the larger value is kept.
 */
export function pipelineOverviewOf(leads = [], { worth = leadBudget, highValueAt = 5_000_000 } = {}) {
  const byPhone = new Map();
  for (const l of leads) {
    if (!isOpenLead(l)) continue;
    const key = phoneKey(l.phone) || phoneKey(l.whatsapp) || `id:${l.id}`;
    const prev = byPhone.get(key);
    if (!prev || worth(l) > worth(prev)) byPhone.set(key, l);
  }
  let totalVol = 0;
  let supplyVol = 0;
  let highValue = 0;
  for (const l of byPhone.values()) {
    const b = worth(l);
    if (isSellerLead(l)) supplyVol += b; else totalVol += b;
    if (b >= highValueAt) highValue++;
  }
  return { totalVol, supplyVol, highValue, activeCount: byPhone.size };
}

/**
 * Dashboard numbers. The active pipeline is open deals only (not archived, won or lost).
 * scopeDesk: when set (a desk agent), every count is for that desk's leads and the shared pool
 * is reported separately; company-wide money is left out.
 */
export function computeDashboardMetrics(allLeads = [], demands = [], { now = Date.now(), scopeDesk = null } = {}) {
  const todayKey = localDayKey(now);
  const leads = scopeDesk ? allLeads.filter((l) => l.assignedTo === scopeDesk) : allLeads;
  const open = leads.filter((l) => isOpenLead(l) && !isSignupOnly(l));
  // A buyer's budget and an owner's asking price are different money: they are never added together
  // (a client who only registered an account is in neither: nobody knows yet whether they buy or sell)
  const buyerSide = (l) => !isSellerLead(l) && !isAccountLead(l);
  const pipelineValue = open.filter(buyerSide).reduce((sum, l) => sum + leadBudget(l), 0);
  const supplyValue = open.filter(isSellerLead).reduce((sum, l) => sum + leadBudget(l), 0);
  const liveDemands = scopeDesk ? [] : demands.filter((d) => !d.isArchived && d.status !== 'archived' && d.status !== 'rejected');
  const purchasingPower = liveDemands.reduce((sum, d) => sum + parseMoney(d.budget), 0);
  // Won and lost are counted the same way (archived ones are out of both), so the rate is not skewed
  const won = leads.filter((l) => l.status === 'closed' && !l.isArchived);
  const lost = leads.filter((l) => l.status === 'lost' && !l.isArchived);
  const decided = won.length + lost.length;

  return {
    todayKey,
    scoped: !!scopeDesk,
    pipelineValue,
    supplyValue,
    purchasingPower,
    openCount: open.length,
    // The open buyers (what the budgets add up) and how many of them carry a budget; owners' listings are counted apart
    openBuyers: open.filter(buyerSide).length,
    budgetedBuyers: open.filter((l) => buyerSide(l) && leadBudget(l) > 0).length,
    openSellers: open.filter(isSellerLead).length,
    openAccounts: open.filter((l) => !isSellerLead(l) && isAccountLead(l)).length,
    liveDemandsCount: liveDemands.length,
    createdTodayCount: open.filter((l) => localDayKey(leadCreatedMs(l)) === todayKey).length,
    newCount: open.filter((l) => !l.status || l.status === 'new').length,
    qualifiedCount: open.filter((l) => ['contacted', 'site_visit', 'negotiating'].includes(l.status)).length,
    closingCount: open.filter((l) => ['negotiating', 'closing'].includes(l.status)).length,
    wonCount: won.length,
    lostCount: lost.length,
    winRate: decided ? Math.round((won.length / decided) * 100) : null,
    overdueList: leads.filter((l) => isOverdue(l, todayKey)),
    dueTodayList: leads.filter((l) => isDueToday(l, todayKey)),
    unassignedList: allLeads.filter(isUnassigned),
    staleList: leads.filter((l) => isStale(l, now)),
    awaitingList: leads.filter((l) => waitingMs(l, now) > 0),
    pendingDemandsCount: liveDemands.filter((d) => d.status === 'pending').length
  };
}

const isOpenNew = (l) => !l.isArchived && (!l.status || l.status === 'new');

/** A new lead nobody has contacted yet: ms it has waited, or 0 when it isn't waiting */
export function waitingMs(l, now = Date.now()) {
  if (isSignupOnly(l)) return 0;
  if (!isOpenNew(l) || l.firstContactedAt || l.lastContactedAt) return 0;
  const created = leadCreatedMs(l);
  return created ? Math.max(0, now - created) : 0;
}

/**
 * A client we already spoke to wrote on WhatsApp and nobody has contacted them since: ms they have waited, else 0.
 * (A brand-new client waiting for a first reply is waitingMs, not this.)
 */
export function awaitingReplyMs(l, now = Date.now()) {
  if (isSignupOnly(l)) return 0;
  const wrote = toMs(l?.lastWhatsAppAt);
  if (!wrote || l.isArchived || waitingMs(l, now)) return 0;
  const outcomes = Array.isArray(l.outcomes) ? l.outcomes : [];
  const touched = Math.max(toMs(l.lastContactedAt), ...outcomes.map((o) => toMs(o?.at)));
  return touched >= wrote ? 0 : Math.max(1, now - wrote);
}

/** Leads waiting longer than this without a first reply are flagged */
export const RESPONSE_SLA_MS = 2 * 60 * 60 * 1000;

/**
 * What to save when staff tap «اتصال» or «واتساب» on a client nobody has contacted yet: the first
 * contact time (stops the "no reply" clock). The stage does NOT move: that needs a logged outcome
 * (utils/stageGate). Null once contact is recorded, so repeat taps write nothing.
 */
export function firstContactPatch(l, nowIso = new Date().toISOString()) {
  // Later contacts count too when the client is waiting for an answer to a message
  if (!l || ((l.firstContactedAt || l.lastContactedAt) && !awaitingReplyMs(l))) return null;
  return { lastContactedAt: nowIso, lastActivityAt: nowIso };
}

/** A client from an ad is waiting for a reply right now: 15 minutes is when it still converts */
export const AD_RESPONSE_SLA_MS = 15 * 60 * 1000;

/** Reply time this lead should get: 15 minutes for ad clients, 2 hours for the rest */
export const responseSlaMs = (l = {}) => (leadSourceKey(l) === 'ads' || leadCampaign(l) ? AD_RESPONSE_SLA_MS : RESPONSE_SLA_MS);

/**
 * The part of a new client's wait that counts against the reply deadline: office hours only, so nights, Fridays
 * and holidays are free. waitingMs stays the real time gone, which is what the client felt.
 */
export const replyClockMs = (l, now = Date.now()) => (waitingMs(l, now) ? officeElapsedMs(leadCreatedMs(l), now) : 0);

/** Nobody has replied and the reply target has passed */
export const isReplyLate = (l, now = Date.now()) => replyClockMs(l, now) > responseSlaMs(l);

/**
 * A client still unanswered after this much office time goes up to the managers: a working day for ordinary clients,
 * 2 hours for ad clients (who by then have usually called someone else).
 */
export const ESCALATE_AFTER_MS = OFFICE_DAY_MS;
export const AD_ESCALATE_AFTER_MS = 2 * 60 * 60 * 1000;
export const escalateAfterMs = (l = {}) => (responseSlaMs(l) === AD_RESPONSE_SLA_MS ? AD_ESCALATE_AFTER_MS : ESCALATE_AFTER_MS);

/** 0 = fine, 1 = past the reply target, 2 = escalated to the managers */
export function escalationLevel(l, now = Date.now()) {
  const waited = replyClockMs(l, now);
  if (!waited) return 0;
  if (waited > escalateAfterMs(l)) return 2;
  return waited > responseSlaMs(l) ? 1 : 0;
}

/** Map normalised phone or email -> ids, for contacts held by two or more active leads. A pair a staff member
 *  already looked at and confirmed is really two different deals (l.dupReviewed holds the other id)
 *  is not flagged again — an id stays in the group only while it still has an unreviewed counterpart. */
export function findDuplicateGroups(leads = []) {
  const byId = new Map(leads.map((l) => [l.id, l]));
  const byContact = new Map();
  for (const l of leads) {
    // A broker's own number sits on every deal he brings (src/utils/brokerFile.js): several open at
    // once is normal for him, not a duplicate to fold together.
    if (!l || l.isArchived || l.brokerId) continue;
    const keys = new Set([phoneKey(l.phone), phoneKey(l.whatsapp)].filter(Boolean));
    const em = l.email && String(l.email).trim().toLowerCase();
    if (em && em.includes('@')) {
      keys.add(`email:${em}`);
    }
    for (const k of keys) {
      if (!byContact.has(k)) byContact.set(k, []);
      byContact.get(k).push(l.id);
    }
  }
  const groups = new Map();
  for (const [k, ids] of byContact) {
    const kept = ids.filter((id) => {
      const reviewed = new Set(byId.get(id)?.dupReviewed || []);
      return ids.some((other) => other !== id && !reviewed.has(other));
    });
    if (kept.length > 1) groups.set(k, kept);
  }
  return groups;
}

/** lead id -> ids of the other leads sharing its phone */
export function duplicatesById(leads = []) {
  const out = new Map();
  for (const ids of findDuplicateGroups(leads).values()) {
    for (const id of ids) {
      const others = new Set(out.get(id) || []);
      ids.forEach((o) => { if (o !== id) others.add(o); });
      out.set(id, [...others]);
    }
  }
  return out;
}

const MAX_LOGS = 100;

/**
 * Fields to write on the kept lead when merging duplicates into it. The others are then deleted.
 * Keeps the oldest creation date, the furthest stage, every note, tag and log (the score is computed, not merged).
 */
export function buildMergedLead(primary, others = [], nowIso = new Date().toISOString()) {
  const all = [primary, ...others];
  const pick = (f, from = all) => from.map((l) => l[f]).find((v) => v !== undefined && v !== null && v !== '');
  // A site sign-up says nothing about what the client wants: a real request in the group decides the type
  const asked = all.filter((l) => !isAccountLead(l));
  const created = all.map(leadCreatedMs).filter(Boolean);
  const stage = all.map((l) => l.status || 'new').filter((s) => s in STAGE_RANK)
    .sort((a, b) => STAGE_RANK[b] - STAGE_RANK[a])[0] || 'new';
  const notes = all.map((l) => (l.notes || '').trim()).filter(Boolean);
  const tags = [...new Set(all.flatMap((l) => (Array.isArray(l.tags) ? l.tags : [])))];
  const logs = all.flatMap((l) => (Array.isArray(l.activityLogs) ? l.activityLogs : []))
    .sort((a, b) => toMs(b.timestamp) - toMs(a.timestamp));
  const firstContacts = all.map((l) => toMs(l.firstContactedAt)).filter(Boolean);
  const assigned = [primary, ...others].map((l) => l.assignedTo).find((a) => a && a !== 'Unassigned');

  const fields = {
    name: pick('name') || primary.name || '',
    phone: pick('phone') || '',
    whatsapp: pick('whatsapp') || '',
    email: pick('email') || '',
    status: primary.status === 'lost' ? 'lost' : stage,
    notes: [...new Set(notes)].join('\n— — —\n'),
    tags,
    details: Object.assign({}, ...others.map((l) => l.details || {}).reverse(), primary.details || {}),
    activityLogs: [{ timestamp: nowIso, action: `دمج ${others.length} سجل مكرر في هذا العميل` }, ...logs].slice(0, MAX_LOGS),
    mergedFrom: [...new Set([...(primary.mergedFrom || []), ...others.map((l) => String(l.id))])]
  };
  // WhatsApp messages stay under the record they arrived in and are read through mergedFrom; the kept one shows the total
  const wrote = all.filter((l) => toMs(l.lastWhatsAppAt)).sort((a, b) => toMs(b.lastWhatsAppAt) - toMs(a.lastWhatsAppAt));
  if (wrote.length) {
    fields.lastWhatsAppAt = wrote[0].lastWhatsAppAt;
    fields.lastWhatsAppMessage = wrote[0].lastWhatsAppMessage || '';
    fields.whatsappMessages = wrote.reduce((n, l) => n + (Number(l.whatsappMessages) || 0), 0);
  }
  if (assigned) fields.assignedTo = assigned;
  if (all.some(leadShowsAccount)) fields.hasAccount = true;
  if (created.length) fields.createdAt = new Date(Math.min(...created)).toISOString();
  if (firstContacts.length) fields.firstContactedAt = new Date(Math.min(...firstContacts)).toISOString();
  ['temperature', 'budget', 'propertyType', 'area', 'type', 'source', 'cityOrExpat', 'nextFollowUpAt', 'propertyId', 'propertyTitle', 'propertyPrice']
    .forEach((f) => { const v = pick(f, f === 'type' && asked.length ? asked : all); if (v !== undefined) fields[f] = v; });
  return fields;
}

function inDateRange(l, range, now) {
  if (!range || range === 'all') return true;
  const t = leadCreatedMs(l);
  if (!t) return false;
  const day = 24 * 60 * 60 * 1000;
  if (range === 'today') return new Date(t).toDateString() === new Date(now).toDateString();
  if (range === '7d') return now - t <= 7 * day;
  if (range === '30d') return now - t <= 30 * day;
  if (range === 'month') { const a = new Date(t), b = new Date(now); return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth(); }
  return true;
}

/**
 * Leads table filter.
 * opts: { myDealsOnly, activeRole, agentName, leadFilter, temperatureFilter, areaFilter, sourceFilter,
 *         dateFilter, searchQuery, today, now, duplicateIds }
 * leadFilter: 'all' | 'archived' | 'lost' | 'inactive' | 'won' | 'new' | 'awaiting' | 'replied' | 'dupes' | 'due' | 'overdue' | 'late' | 'unassigned'
 *   | 'stale' | 'qualified' | a lead type.
 * Archived and lost leads only show under their own filter. today (YYYY-MM-DD) and now (ms)
 * default to the current time; tests pass them in.
 */
export const OWNER_ALL = 'all';
export const OWNER_NONE = 'none';

/** Does this lead belong to the owner filter value (a select value from utils/assignees, `none`, or `all`)? */
export function matchesOwner(lead, ownerFilter = OWNER_ALL) {
  if (!ownerFilter || ownerFilter === OWNER_ALL) return true;
  const v = assigneeValue(lead);
  if (ownerFilter === OWNER_NONE) return !v.startsWith('user:');
  return v === ownerFilter;
}

/** Digits only, with a leading +20/20/0020 country code folded to the local "01…" form, so a
 *  number typed (or stored) with its country code lines up with one typed (or stored) without it. */
export const localDigits = (digits) => {
  const mobile = egyptMobile(digits);
  if (mobile) return mobile;
  if (digits.startsWith('0020')) return `0${digits.slice(4)}`;
  if (digits.startsWith('20') && digits.length >= 11) return `0${digits.slice(2)}`;
  return digits;
};

/** A phone-like field matches a typed query (any spacing or country-code form) once both are reduced
 *  to local digits — the one shared rule every search box in the CRM should use for a phone. */
export const phoneMatchesQuery = (value, queryDigits) => {
  if (!value || queryDigits.length < 3) return false;
  return localDigits(String(value).replace(/\D/g, '')).includes(localDigits(queryDigits));
};

/**
 * The first `limit` non-archived leads whose name or phone matches a typed query - for a small inline
 * "link to a client" search box (e.g. adding a task from the general list), not the full leads page
 * filter (filterLeads), which needs the page's own state (role, area, dates...).
 */
export function quickLeadSearch(leads = [], query = '', limit = 8) {
  const q = normalizeArabicText(query);
  const qDigits = q.replace(/\D/g, '');
  if (!q) return [];
  const out = [];
  for (const l of leads) {
    if (!l || l.isArchived) continue;
    const nameMatch = normalizeArabicText(l.name).includes(q);
    const phoneMatch = [l.phone, l.whatsapp, l.altPhone].some((p) => phoneMatchesQuery(p, qDigits));
    if (nameMatch || phoneMatch) {
      out.push(l);
      if (out.length >= limit) break;
    }
  }
  return out;
}

export function filterLeads(leads = [], opts = {}) {
  const {
    myDealsOnly = false, activeRole, agentName, leadFilter = 'all',
    temperatureFilter = 'all', areaFilter = 'all', areaIds = null, sourceFilter = 'all', dateFilter = 'all', searchQuery = '',
    today, now = Date.now(), duplicateIds = null, ownerFilter = 'all', situationById = null
  } = opts;
  // Normalized so a search matches regardless of Arabic spelling variants (أ/إ/آ → ا, ة → ه, ى → ي) or
  // Eastern-Arabic digits; the phone digits are compared on their own, so any format (spaces, +20, 0020…) matches.
  const q = normalizeArabicText(searchQuery);
  const qDigits = q.replace(/\D/g, '');
  const todayKey = today || localDayKey(now);
  const dupes = leadFilter === 'dupes' ? (duplicateIds || duplicatesById(leads)) : null;

  return leads.filter((l) => {
    // A bare sign-up is not a client yet: shown only when asked for by name, number or the accounts view
    if (!q && leadFilter !== 'account' && isSignupOnly(l)) return false;
    if (myDealsOnly && activeRole !== 'super_admin') {
      if (l.assignedTo !== agentName && l.assignedTo !== 'Unassigned') return false;
    }

    if (leadFilter === 'archived') {
      if (!l.isArchived) return false;
    } else if (l.isArchived) {
      return false;
    } else if (leadFilter === 'lost') {
      if (l.status !== 'lost') return false;
    } else if (l.status === 'lost' && leadFilter !== 'not_fit' && leadFilter !== 'converted') {
      // «غير مناسب» / «اتحوّل لعقار» are counted over every client, so they list the lost ones too
      return false;
    } else if (leadFilter === 'won') {
      if (l.status !== 'closed') return false;
    } else if (leadFilter === 'inactive') {
      if (l.status !== 'inactive') return false;
    } else if (leadFilter === 'new') {
      if (l.status !== 'new' && l.status) return false;
    } else if (leadFilter === 'awaiting') {
      if (!waitingMs(l, now)) return false;
    } else if (leadFilter === 'replied') {
      if (!awaitingReplyMs(l, now)) return false;
    } else if (leadFilter === 'dupes') {
      if (!dupes.has(l.id)) return false;
    } else if (leadFilter === 'due') {
      // Due today or already late
      if (!isDueToday(l, todayKey) && !isOverdue(l, todayKey)) return false;
    } else if (leadFilter === 'overdue') {
      if (!isOverdue(l, todayKey)) return false;
    } else if (leadFilter === 'unassigned') {
      if (!isUnassigned(l)) return false;
    } else if (leadFilter === 'late') {
      if (!isReplyLate(l, now)) return false;
    } else if (leadFilter === 'stale') {
      if (!isStale(l, now)) return false;
    } else if (leadFilter === 'qualified') {
      if (leadScore(l, now).score < LEAD_SCORE_HIGH) return false;
    } else if (leadFilter === 'unanswered') {
      if ((l.status && l.status !== 'new') || l.firstContactedAt || l.lastContactedAt) return false;
    } else if (leadFilter === 'viewing_request' || leadFilter === 'visit') {
      if (!isViewingLead(l)) return false;
    } else if (leadFilter === 'seller') {
      if (!isSellerLead(l)) return false;
    } else if (leadFilter === 'broker') {
      if (l.type !== 'broker' && l.clientType !== 'broker' && l.details?.sellerRole !== 'broker' && !(Array.isArray(l.tags) && l.tags.includes('broker'))) return false;
    } else if (leadFilter === 'investor') {
      if (l.type !== 'investor' && l.clientType !== 'investor' && !(Array.isArray(l.tags) && l.tags.includes('investor'))) return false;
    } else if (leadFilter === 'account') {
      if (!isAccountLead(l)) return false;
    } else if (leadFilter === 'buyer') {
      if (!isBuyingClient(l)) return false;
    } else if (leadFilter === 'incomplete') {
      if (!needsDetails(l)) return false;
    } else if (leadFilter === 'converted') {
      if (situationById?.get(l.id) !== 'converted') return false;
    } else if (leadFilter === 'not_fit') {
      if (situationById?.get(l.id) !== 'not_fit') return false;
    } else if (leadFilter !== 'all' && l.type !== leadFilter) {
      return false;
    }

    if (!matchesOwner(l, ownerFilter)) return false;
    if (temperatureFilter !== 'all') {
      const t = l.temperature || 'unknown';
      if (t !== temperatureFilter) return false;
    }
    // areaIds: the chosen area plus its sub-areas when it is a main area
    if (areaFilter !== 'all' && !(areaIds?.length ? areaIds : [areaFilter]).includes(l.details?.area || l.area)) return false;
    if (sourceFilter !== 'all' && leadSourceKey(l) !== sourceFilter) return false;
    if (!inDateRange(l, dateFilter, now)) return false;
    if (q) {
      const matchPhone = [l.phone, l.whatsapp, l.altPhone].some((p) => phoneMatchesQuery(p, qDigits));
      const matchName = normalizeArabicText(l.name).includes(q);
      const matchNotes = l.notes && normalizeArabicText(l.notes).includes(q);
      const matchCity = l.cityOrExpat && normalizeArabicText(l.cityOrExpat).includes(q);
      const matchTags = l.tags && l.tags.some((t) => normalizeArabicText(t).includes(q));
      if (!matchName && !matchPhone && !matchNotes && !matchCity && !matchTags) return false;
    }
    return true;
  });
}

/** Sort keys for the leads table. Stable: ties keep the incoming (newest-first) order. */
export const LEAD_SORTS = [
  { id: 'newest', ar: 'الأحدث', en: 'Newest' },
  { id: 'value_high', ar: 'الأعلى في المبلغ', en: 'Highest amount' },
  { id: 'value_low', ar: 'الأقل في المبلغ', en: 'Lowest amount' },
  { id: 'visit_date', ar: '📅 الأقرب ميعاد معاينة', en: 'Upcoming visit' },
  { id: 'oldest', ar: 'الأقدم', en: 'Oldest' },
  { id: 'activity', ar: 'آخر نشاط', en: 'Last activity' },
  { id: 'followup', ar: 'أقرب متابعة', en: 'Next follow-up' },
  { id: 'score', ar: 'الأعلى جدية', en: 'Highest score' },
  { id: 'waiting', ar: 'أقدم بلا رد', en: 'Oldest without a reply' }
];

export function sortLeads(list = [], key = 'newest', now = Date.now()) {
  const val = {
    newest: (l) => -leadCreatedMs(l),
    // no amount sorts last in both directions
    value_high: (l) => -leadBudget(l) || Number.MAX_SAFE_INTEGER,
    value_low: (l) => leadBudget(l) || Number.MAX_SAFE_INTEGER,
    visit_date: (l) => {
      const vd = getLeadVisitDate(l);
      if (!vd) return Number.MAX_SAFE_INTEGER;
      const ms = toMs(vd);
      return ms ? ms : Number.MAX_SAFE_INTEGER;
    },
    oldest: (l) => leadCreatedMs(l) || Number.MAX_SAFE_INTEGER,
    activity: (l) => -(toMs(l.lastActivityAt) || toMs(l.updatedAt) || leadCreatedMs(l)),
    followup: (l) => toMs(l.nextFollowUpAt) || Number.MAX_SAFE_INTEGER,
    score: (l) => -leadScore(l, now).score,
    waiting: (l) => -waitingMs(l, now)
  }[key];
  if (!val) return list;
  return list.map((l, i) => ({ l, i, v: val(l) }))
    .sort((a, b) => (a.v - b.v) || (a.i - b.i))
    .map((x) => x.l);
}

/** Count of lost leads per reason id */
export function lostReasonCounts(leads = []) {
  const out = {};
  for (const l of leads) if (l.status === 'lost' && !l.isArchived) out[l.lostReason || 'other'] = (out[l.lostReason || 'other'] || 0) + 1;
  return out;
}

// ── Lead score ───────────────────────────────────────────────────────────────
// Computed from facts on the client's record (never a stored default like the old 85 / 95), with each reason and its
// points so the team can see why. What the client did counts; what the team did to the record does not: editing a
// file used to raise its rating. 60+ = high, 30+ = medium.
const DAY_MS = 24 * 60 * 60 * 1000;
const SCORE_STAGE = { contacted: 10, site_visit: 25, negotiating: 35, closing: 45 };
const STAGE_WORD = { contacted: 'تم التواصل', site_visit: 'معاينة', negotiating: 'تفاوض', closing: 'إغلاق' };
export const LEAD_SCORE_HIGH = 60;
export const LEAD_SCORE_MEDIUM = 30;
const REACHED_SCORE = ['reached', 'interested', 'viewing_set', 'viewing_done', 'offer', 'agreed', 'callback'];
const LINK_OPENED = /فتح رابط الوحدة|Opened the listing link/;

/** When the client themselves last did something: asked, wrote, answered, opened a link we sent, or browsed the site */
export function lastClientMoveMs(l = {}) {
  const list = (v) => (Array.isArray(v) ? v : []);
  return Math.max(
    leadSourceKey(l) === 'import' ? 0 : leadCreatedMs(l), // a row from a file says when we typed it in, not when they asked
    toMs(l.lastRequestAt), toMs(l.lastWhatsAppAt),
    ...list(l.outcomes).filter((o) => REACHED_SCORE.includes(o?.id)).map((o) => toMs(o.at)),
    ...list(l.activityLogs).filter((e) => LINK_OPENED.test(e?.action || '')).map((e) => toMs(e.timestamp)),
    ...list(l.digitalJourney).map((e) => toMs(e?.timestamp))
  );
}

/** «+25 مرحلة: معاينة • -10 …» for a tooltip */
export const scoreWhy = (parts = []) => parts.map((p) => `${p.points > 0 ? '+' : ''}${p.points} ${p.why}`).join(' • ');

/** { score 0–100, reasons: [text], parts: [{ why, points }] } */
export function leadScore(l = {}, now = Date.now()) {
  if (!l || l.isArchived || l.status === 'lost') return { score: 0, reasons: [], parts: [] };
  if (l.status === 'closed') return { score: 100, reasons: ['تم البيع'], parts: [{ why: 'تم البيع', points: 100 }] };
  const parts = [];
  const add = (points, why) => parts.push({ why, points });
  const list = (v) => (Array.isArray(v) ? v : []);
  const outcomes = list(l.outcomes).filter((o) => o?.id);
  const last = outcomes[outcomes.length - 1]?.id;

  // How far they have come
  if (SCORE_STAGE[l.status]) add(SCORE_STAGE[l.status], `مرحلة: ${STAGE_WORD[l.status]}`);
  if (l.type === 'reservation_request') add(25, 'طلب حجز مبدئي');
  if (outcomes.some((o) => o.id === 'viewing_done') || l.siteVisit?.status === 'done') add(10, 'عاين فعلًا');
  else if (last === 'interested') add(10, 'قال إنه مهتم');

  // How clear the request is
  if (l.propertyId || l.details?.propertyId) add(10, 'سأل عن وحدة محددة');
  const selling = isSellerLead(l);
  if (selling ? parseMoney(l.details?.askingPrice || l.askingPrice || l.details?.expectedPrice || l.budget) : (parseMoney(l.budget) || parseMoney(l.details?.budget))) add(10, selling ? 'محدد سعره' : 'ميزانية محددة');

  // What they did by themselves
  if (toMs(l.lastWhatsAppAt) && now - toMs(l.lastWhatsAppAt) <= 14 * DAY_MS) add(5, 'بعت على واتساب من قريب');
  if (Number(l.requestCount) > 1 || l.returningClient) add(5, 'طلب أكتر من مرة');
  if (list(l.activityLogs).some((e) => LINK_OPENED.test(e?.action || '') && now - toMs(e.timestamp) <= 14 * DAY_MS)) add(5, 'فتح وحدة بعتناها له');
  const journey = list(l.digitalJourney);
  if (journey.some((e) => e?.eventType === 'favorite_added') || journey.filter((e) => e?.eventType === 'property_view').length >= 3) add(5, 'بيتفرج على الموقع باهتمام');

  // What the team says about them
  if (l.temperature === 'hot') add(10, 'الفريق صنّفه ساخن');
  else if (l.temperature === 'cold') add(-10, 'الفريق صنّفه بارد');
  const tries = attemptsOf(l);
  if (tries >= 3) add(-15, `ماردش ${tries} مرات ورا بعض`);
  if (l.siteVisit?.status === 'no_show') add(-10, 'مجاش ميعاد المعاينة');
  if (!l.phone && !l.whatsapp) add(-5, 'مفيش رقم');

  const moved = lastClientMoveMs(l);
  if (moved && now - moved <= 7 * DAY_MS) add(10, 'العميل اتحرك آخر 7 أيام');
  else if (moved && now - moved > 30 * DAY_MS) add(-15, 'العميل ساكت من أكتر من شهر');
  parts.sort((a, b) => b.points - a.points);
  return { score: Math.max(0, Math.min(100, parts.reduce((n, p) => n + p.points, 0))), reasons: parts.map((p) => p.why), parts };
}
