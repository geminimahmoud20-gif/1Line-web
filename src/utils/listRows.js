// =============================================================
//  Rows for the list a report number opens when it counts something other than clients or tasks: listings, requests,
//  team members, departments. A row: { id, name, sub: [text], href? }. Pure: tests/unit/tab-lists.test.mjs
// =============================================================
import { getNormalizedPropertyStatus } from './crmLeadViews.js';
import { blockedByApproval } from './publishApproval.js';

const amount = (v) => (typeof v === 'number' ? v : Number(String(v ?? '').replace(/[^\d]/g, '')) || 0);
const price = (v, isAr) => (amount(v) > 0 ? `${amount(v).toLocaleString('en-US')} ${isAr ? 'ج' : 'EGP'}` : '');

/** Listings; one that is on the site links to its page. noteOf(p) adds a word of its own (days on the market…) */
export const propertyRows = (list = [], { isAr = true, areaNames = {}, noteOf } = {}) => list.map((p) => {
  const onSite = getNormalizedPropertyStatus(p) === 'published' && !blockedByApproval(p);
  return {
    id: String(p.id),
    name: (isAr ? p.title_ar || p.title_en : p.title_en || p.title_ar) || p.title || String(p.id),
    sub: [noteOf?.(p), areaNames[p.areaKey] || '', price(p.price, isAr)].filter(Boolean),
    href: onSite ? `/properties/${encodeURIComponent(p.id)}` : ''
  };
});

/** Buyer demands, and the expat / trade-in requests */
export const requestRows = (list = [], { isAr = true, areaNames = {} } = {}) => list.map((d, i) => {
  const area = d.areaKey || d.area || '';
  return {
    id: String(d.id ?? i),
    name: d.clientName || d.name || d.title_ar || d.title || (isAr ? 'من غير اسم' : 'Unnamed'),
    sub: [areaNames[area] || area, price(d.budget, isAr)].filter(Boolean)
  };
});

/** Team members with their load */
export const personRows = (people = [], { isAr = true } = {}) => people.map((p) => ({
  id: p.uid,
  name: p.name || (isAr ? 'من غير اسم' : 'Unnamed'),
  sub: [p.roleLabel, p.level && (isAr ? `${p.open} عميل من ${p.capacity} (${p.pct}%)` : `${p.open} of ${p.capacity} clients (${p.pct}%)`)].filter(Boolean)
}));

/** Marketing departments: what is needed against what they can do */
export const deptRowsOf = (rows = [], { isAr = true } = {}) => rows.map((d) => ({
  id: d.id,
  name: isAr ? d.label_ar : d.label_en,
  sub: isAr
    ? [`مطلوب ${d.demand}`, `طاقة ${d.capacity}`, d.gap > 0 ? `عجز ${d.gap}` : 'مغطّى']
    : [`Needed ${d.demand}`, `Capacity ${d.capacity}`, d.gap > 0 ? `Short ${d.gap}` : 'Covered']
}));
