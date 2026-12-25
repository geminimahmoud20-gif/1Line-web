// =============================================================
//  Two people on the same client: a save writes what this person changed and nothing else.
//  The screen works on a copy, and used to send whole lists and whole forms back: the colleague's line, or the value they
//  had just corrected, was written over with the older one.
//    · lists (activity log, stages, outcomes) only gain lines (Firestore arrayUnion), so both people's lines stay
//    · a field equal to the copy it was edited from is not sent
//    · `saved`, the server's copy when it was read first (a client outside the live list): a field a colleague changed
//      meanwhile to something else is a conflict, reported instead of written over
//  Pure: tests/unit/lead-save.test.mjs. Used by services/leads.js updateLeadField.
// =============================================================
import { sameValue } from './leadHistoryMerge.js';

/** The lists that only grow, and how many lines each keeps */
export const LISTS = { activityLogs: 100, stageHistory: 40, outcomes: 30, callOutcomes: 30 };
// Written by every save, or following another field: never a disagreement between two people
const FOLLOWS = new Set(['version', 'updatedAt', 'lastActivityAt', 'lastEditedBy', 'lastEditedUid', 'lastContactedAt', 'firstContactedAt',
  'statusUpdatedAt', 'lastOutcome', 'lastOutcomeAt', 'outcomeAttempts', 'closedAt', 'latestHandoffTask', 'notes', 'details']);
const arr = (v) => (Array.isArray(v) ? v : []);
const blank = (v) => v === undefined || v === null || v === '';
/** The same to a person: an empty box is an empty box, whatever it was stored as */
export const same = (a, b) => (blank(a) && blank(b)) || sameValue(a, b);

/** Only what differs from the copy it was edited from; `details` is compared one by one */
export function onlyChanges(next = {}, base = null) {
  if (!base) return next;
  const out = {};
  for (const [k, v] of Object.entries(next)) {
    if (k === 'details' && v && typeof v === 'object') {
      const d = Object.fromEntries(Object.entries(v).filter(([dk, dv]) => !same(dv, base.details?.[dk])));
      if (Object.keys(d).length) out.details = d;
    } else if (!same(v, base[k])) out[k] = v;
  }
  return out;
}

/** What a form changed since it was opened, with `details` whole again on top of the client's latest copy (`now`) */
export function formChanges(next, opened, now) {
  const out = onlyChanges(next, opened);
  if (out.details) out.details = { ...(now?.details || {}), ...out.details };
  return out;
}

/** The lines `next` adds, or null when lines were taken out on purpose (then the list is written as it is) */
export function linesAdded(next, base, cap) {
  const old = arr(base);
  const added = arr(next).filter((e) => !old.some((o) => sameValue(o, e)));
  const dropped = old.length - (arr(next).length - added.length);
  return dropped > 0 && arr(next).length < cap ? null : added;
}

const mergeNotes = (next, base, saved) => {
  const [n, b, s] = [next, base, saved].map((v) => String(v ?? ''));
  if (s === b || s === n) return { notes: n };
  // The usual case: a line written above the older notes. It goes above the colleague's version of them
  if (n.endsWith(b)) return { notes: `${n.slice(0, n.length - b.length)}${b ? '' : '\n'}${s}`.trim() };
  return { conflict: true };
};

/** { fields, append: { list: lines }, conflict: null | { fields: [names], by } } */
export function planLeadSave({ next = {}, base = null, saved = null } = {}) {
  const from = base || saved;
  const fields = {};
  const append = {};
  const clash = [];
  const changed = onlyChanges(next, base);
  for (const [k, v] of Object.entries(changed)) {
    if (k in LISTS && Array.isArray(v)) {
      const added = from ? linesAdded(v, from[k], LISTS[k]) : v;
      const now = arr((saved || from)?.[k]);
      // Not sure what it was edited from: lines are only ever added
      if (added === null && base) fields[k] = v;
      else if (added === null) append[k] = v.filter((e) => !now.some((o) => sameValue(o, e)));
      // Appending never drops the oldest lines, so now and then the list is written whole, trimmed
      else if (now.length >= LISTS[k] * 1.5) fields[k] = v.slice(k === 'activityLogs' ? 0 : -LISTS[k], k === 'activityLogs' ? LISTS[k] : undefined);
      else if (added.length) append[k] = added;
      continue;
    }
    if (k === 'notes' && saved && base) {
      const m = mergeNotes(v, base.notes, saved.notes);
      if (m.conflict) clash.push('notes'); else fields.notes = m.notes;
      continue;
    }
    if (saved && base) {
      if (k === 'details') clash.push(...Object.keys(v).filter((d) => !same(saved.details?.[d], base.details?.[d]) && !same(saved.details?.[d], v[d])));
      else if (!FOLLOWS.has(k) && !same(saved[k], base[k]) && !same(saved[k], v)) clash.push(k);
    }
    fields[k] = v;
  }
  return { fields, append, conflict: clash.length ? { fields: [...new Set(clash)], by: saved?.lastEditedBy || '' } : null };
}

const NAMES = {
  status: 'المرحلة', budget: 'الميزانية', askingPrice: 'السعر المطلوب', expectedPrice: 'السعر', assignedTo: 'المسؤول', ownerUid: 'المسؤول', ownerName: 'المسؤول', claimedBy: 'المسؤول',
  temperature: 'درجة الجدية', nextFollowUpAt: 'ميعاد المتابعة', notes: 'الملاحظات', area: 'المنطقة', propertyType: 'نوع العقار', size: 'المساحة', name: 'الاسم', type: 'نوع العميل',
  dealValue: 'قيمة الصفقة', executedPrice: 'السعر المنفذ', commissionPct: 'نسبة العمولة', lostReason: 'سبب الخسارة', isArchived: 'الأرشفة'
};
export const conflictText = ({ fields = [], by = '' } = {}) => {
  const what = [...new Set(fields.map((f) => NAMES[f]).filter(Boolean))].join('، ') || 'نفس البيانات';
  return `${by || 'زميلك'} غيّر ${what} قبلك، فتعديلك ماتسجّلش. دي آخر نسخة، راجعها وعدّل تاني لو لسه محتاج.`;
};
