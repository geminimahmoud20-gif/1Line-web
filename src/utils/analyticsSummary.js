// Turns the Firestore analytics documents (api/_track-core.js) into dashboard numbers. Pure.
import { joinSources } from './visitSource.js';
import { addDays, dayOf, eachDay } from './reportPeriods.js';

export const PRICE_BANDS = [
  { id: 'lt1m', ar: 'أقل من مليون', en: '< 1M' },
  { id: 'm1_2', ar: '1 – 2 مليون', en: '1–2M' },
  { id: 'm2_3', ar: '2 – 3 مليون', en: '2–3M' },
  { id: 'm3_5', ar: '3 – 5 مليون', en: '3–5M' },
  { id: 'm5_10', ar: '5 – 10 مليون', en: '5–10M' },
  { id: 'gte10m', ar: '10 مليون فأكثر', en: '10M+' },
];
export const bandLabel = (id, isAr = true) => {
  const b = PRICE_BANDS.find((x) => x.id === id);
  return b ? (isAr ? b.ar : b.en) : id;
};

export const SOURCE_LABELS = {
  direct: { ar: 'دخول مباشر', en: 'Direct' }, facebook: { ar: 'فيسبوك', en: 'Facebook' },
  instagram: { ar: 'إنستجرام', en: 'Instagram' }, google: { ar: 'جوجل', en: 'Google' },
  tiktok: { ar: 'تيك توك', en: 'TikTok' }, youtube: { ar: 'يوتيوب', en: 'YouTube' },
  whatsapp: { ar: 'واتساب', en: 'WhatsApp' }, linkedin: { ar: 'لينكدإن', en: 'LinkedIn' },
  twitter: { ar: 'إكس / تويتر', en: 'X / Twitter' }, bing: { ar: 'بينج', en: 'Bing' },
  referral: { ar: 'مواقع أخرى', en: 'Other sites' },
};
export const sourceLabel = (id, isAr = true) => SOURCE_LABELS[id]?.[isAr ? 'ar' : 'en'] || id;

const isPlainObject = (v) => v && typeof v === 'object' && !Array.isArray(v)
  && typeof v.toMillis !== 'function' && !(v instanceof Date);

/** Adds every number in `src` into `target`, recursing into maps; other values are ignored. */
export function mergeCounts(target, src) {
  for (const [k, v] of Object.entries(src || {})) {
    if (typeof v === 'number' && Number.isFinite(v)) target[k] = (target[k] || 0) + v;
    else if (isPlainObject(v)) mergeCounts((target[k] = isPlainObject(target[k]) ? target[k] : {}), v);
  }
  return target;
}

/** Calendar day in Egypt, `offset` days from `now`. */
export const cairoDay = (now = Date.now(), offset = 0) => new Date(now + offset * 86_400_000)
  .toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });

/** The last `days` calendar days (oldest first). */
export const dayRange = (days, now = Date.now()) => Array.from({ length: days }, (_, i) => cairoDay(now, i - days + 1));

/** Shards → { totals, byDay: { 'YYYY-MM-DD': counts } } */
export function sumDays(docs = []) {
  const totals = {};
  const byDay = {};
  for (const d of docs) {
    mergeCounts(totals, d);
    const day = d.date || String(d.id || '').slice(0, 10);
    mergeCounts((byDay[day] = byDay[day] || {}), d);
  }
  return { totals, byDay };
}

export const topEntries = (map = {}, n = 6) => Object.entries(map || {})
  .filter(([, v]) => typeof v === 'number' && v > 0)
  .sort((a, b) => b[1] - a[1])
  .slice(0, n);

const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

/**
 * How many different people came between two days, or null when the days were not all recorded with visitorGaps (older
 * ones). A visitor counts on a day only when their previous day on the site was before `from`.
 */
export function uniqueVisitors(byDay = {}, from, to) {
  let people = 0;
  for (const [i, day] of eachDay(from, to).entries()) {
    const d = byDay[day];
    if (!d?.visitors) continue;
    const gaps = Object.entries(d.visitorGaps || {});
    if (gaps.reduce((s, [, n]) => s + n, 0) < d.visitors) return null;
    for (const [gap, n] of gaps) if (gap === 'n' || Number(gap) > i) people += n;
  }
  return people;
}

/** The moment (ms) a Cairo calendar day starts */
export function cairoDayStart(day) {
  const utc = Date.parse(`${day}T00:00:00Z`);
  const starts = [2, 3].map((h) => utc - h * 3600_000);
  return starts.find((ms) => dayOf(ms) === day && dayOf(ms - 1) === addDays(day, -1)) ?? starts[0];
}

/** Traffic by source, one row per source however it was spelled */
export const sourceRows = (t = {}, n = 8) => topEntries(joinSources(t.sources), n);

/** Headline numbers for the period. `people`: how many different visitors, when it is known */
export function kpis(t = {}, people = null) {
  const sessions = t.sessions || 0;
  const contacts = (t.contacts?.whatsapp || 0) + (t.contacts?.phone || 0);
  return {
    // Different people when known; else each day's visitors added up, where one person counts once a day
    visitors: people ?? (t.visitors || 0),
    visitorsExact: people !== null,
    newVisitors: t.newVisitors || 0,
    sessions,
    pageViews: t.pageViews || 0,
    propertyViews: t.propertyViews || 0,
    avgReadSeconds: t.engagedViews ? Math.round((t.engagedSeconds || 0) / t.engagedViews) : 0,
    contacts,
    whatsapp: t.contacts?.whatsapp || 0,
    calls: t.contacts?.phone || 0,
    // One per client: a second request from the same browser within a month, and opening an account, are apart
    leads: t.leads || 0,
    repeatLeads: t.repeatLeads || 0,
    accounts: t.accounts || 0,
    // The name-and-number screen before WhatsApp or a call
    gate: {
      shown: (t.gates?.whatsapp?.shown || 0) + (t.gates?.call?.shown || 0),
      done: (t.gates?.whatsapp?.done || 0) + (t.gates?.call?.done || 0),
    },
    calculatorOpens: t.calculatorOpens || 0,
    calculatorUses: t.calculatorUses || 0,
    // How many who opened the calculator actually finished adjusting it
    calculatorDropoffRate: t.calculatorOpens ? pct(Math.max(0, t.calculatorOpens - (t.calculatorUses || 0)), t.calculatorOpens) : null,
    formStarts: t.formStarts || 0,
    pagesPerVisit: sessions ? Math.round((t.pageViews || 0) / sessions * 10) / 10 : 0,
    conversionRate: pct(t.leads || 0, sessions),
    conversionRatePerVisitor: people === null ? null : pct(t.leads || 0, people),
    contactRate: pct(contacts, sessions),
    // Share of traffic sent without analytics consent (counted, but not tied to a visitor)
    anonymousShare: pct(t.anonymousBatches || 0, t.batches || 0),
    // The company's own browsers, counted apart (not in any number above)
    internal: {
      sessions: t.internal?.sessions || 0,
      pageViews: t.internal?.pageViews || 0,
      contacts: t.internal?.contacts || 0,
      leads: t.internal?.leads || 0,
    },
  };
}

export const FUNNEL_STEPS = [
  { id: 'sessions', ar: 'زيارات', en: 'Visits' },
  { id: 'viewed', ar: 'فتحوا عقار', en: 'Opened a listing' },
  { id: 'engaged', ar: 'قروا التفاصيل', en: 'Read the details' },
  { id: 'planned', ar: 'حسبوا/قارنوا/حفظوا', en: 'Calculated / compared / saved' },
  { id: 'contacted', ar: 'تواصلوا', en: 'Contacted us' },
  { id: 'lead', ar: 'سجّلوا طلب', en: 'Submitted a request' },
];
export function funnel(t = {}) {
  const sessions = t.sessions || 0;
  return FUNNEL_STEPS.map((s) => {
    const count = s.id === 'sessions' ? sessions : (t.funnel?.[s.id] || 0);
    return { ...s, count, pctOfVisits: pct(count, sessions) };
  });
}

/** Area / type / budget demand: what people opened plus what they searched for. */
export function demand(t = {}) {
  const combine = (a = {}, b = {}) => mergeCounts(mergeCounts({}, a), b);
  return {
    areas: topEntries(combine(t.viewAreas, t.searchAreas), 8),
    types: topEntries(combine(t.viewTypes, t.searchTypes), 6),
    bands: PRICE_BANDS.map((b) => [b.id, (t.viewBands?.[b.id] || 0) + (t.searchBands?.[b.id] || 0) + (t.calcBands?.[b.id] || 0)]),
  };
}

export const intentLevel = (score = 0) => (score >= 25 ? 'hot' : score >= 10 ? 'warm' : 'cold');

/** What one visitor seems to want, from their profile document. */
export function visitorInterests(profile = {}) {
  const props = mergeCounts({}, profile.props || {});
  const secs = profile.propSecs || {};
  const topProps = Object.keys({ ...props, ...secs })
    .map((id) => ({ id, views: props[id] || 0, seconds: secs[id] || 0, favorite: Boolean(profile.favorites?.[id]), compared: Boolean(profile.compares?.[id]) }))
    .sort((a, b) => (b.seconds + b.views * 20) - (a.seconds + a.views * 20))
    .slice(0, 6);
  const contacts = (profile.contacts?.whatsapp || 0) + (profile.contacts?.phone || 0);
  return {
    level: intentLevel(profile.intent || 0),
    intent: profile.intent || 0,
    areas: topEntries(profile.areas, 3),
    types: topEntries(profile.types, 3),
    bands: topEntries(profile.bands, 2),
    topProps,
    contacts,
    sessions: profile.sessions || 0,
    calculatorUses: profile.calculatorUses || 0,
    lastCalc: profile.lastCalc || null,
    lastSearch: profile.lastSearch || null,
    engagedSeconds: profile.engagedSeconds || 0,
  };
}

/** % change of `curr` vs `prev` (same length period). null when there's nothing to compare against. */
export const periodDelta = (curr = 0, prev = 0) => {
  if (!prev) return curr ? null : 0;
  return Math.round(((curr - prev) / prev) * 1000) / 10;
};

/** "3د 20ث" / "3m 20s" */
export function formatSeconds(total = 0, isAr = true) {
  const s = Math.max(0, Math.round(total));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (!m) return isAr ? `${r}ث` : `${r}s`;
  return isAr ? `${m}د ${r}ث` : `${m}m ${r}s`;
}
