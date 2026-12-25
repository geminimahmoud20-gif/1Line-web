// =============================================================
//  «عميل جديد ليك» on the salesperson's phone: what it says, and which clients the reminder job still has to announce.
//  Pure: api/_push-core.js, api/_job-reminders.js and tests/unit/client-push.test.mjs use it.
// =============================================================
import { responseSlaMs } from './crmLeadViews.js';
import { isOfficeOpen } from './officeTime.js';

const HOUR = 3600_000;
/** A client's saved time comes from the browser that assigned them: look back a little further than the last run */
export const OVERLAP_MS = 10 * 60_000;
/** How long «already told» is remembered */
export const TOLD_FOR_MS = 72 * HOUR;

const nameOf = (l) => String(l?.name || '').trim().slice(0, 40) || 'عميل';
const link = (id) => ({ url: `/crm?lead=${encodeURIComponent(id)}`, leadId: String(id), tag: `lead-${id}` });
const isOpen = (l) => !l.isArchived && !['closed', 'lost', 'inactive'].includes(l.status);

/** The first reply's deadline, in words */
function deadline(lead, now) {
  const within = responseSlaMs(lead) < HOUR ? '15 دقيقة' : 'ساعتين';
  return isOfficeOpen(now) ? `المطلوب ترد خلال ${within}` : 'مهلة الرد بتبدأ أول ما المكتب يفتح';
}

export const newClientPayload = (lead, now = Date.now()) => ({
  title: `عميل جديد ليك: ${nameOf(lead)}`,
  body: deadline(lead, now),
  ...link(lead.id)
});

export const repeatRequestPayload = (lead) => ({
  title: `${nameOf(lead)} بعت طلب جديد`,
  body: 'عميلك الحالي بعت طلب تاني من الموقع. افتح ملفه وكلّمه.',
  ...link(lead.id)
});

/** Several clients given to one person at once (a colleague's handover) are one message */
export function assignedPayload(leads = [], now = Date.now()) {
  if (!leads.length) return null;
  if (leads.length === 1) return newClientPayload(leads[0], now);
  const names = leads.slice(0, 3).map(nameOf).join('، ');
  return {
    title: `${leads.length} عملاء جداد ليك`,
    body: `${names}${leads.length > 3 ? ` و${leads.length - 3} غيرهم` : ''}`,
    url: '/crm?tab=leads&who=me',
    tag: `clients-${leads[0].id}`
  };
}

export const toldMark = (uid, now = Date.now()) => `${uid}|${new Date(now).toISOString()}`;

/** Map(ownerUid → leads) of the clients whose owner has not heard yet (taken away and given back counts as new). told: { leadId: 'uid|time' } */
export function untoldClients(leads = [], told = {}) {
  const byOwner = new Map();
  for (const l of leads) {
    if (!l?.id || !l.ownerUid || !isOpen(l)) continue;
    if (l.lastEditedUid === l.ownerUid) continue; // they took or already worked on it themselves
    const [uid, at] = String(told[l.id] || '').split('|');
    if (uid === l.ownerUid && !(Date.parse(at) < Date.parse(l.assignedAt))) continue;
    byOwner.set(l.ownerUid, [...(byOwner.get(l.ownerUid) || []), l]);
  }
  return byOwner;
}

/** The remembered ids that are old enough to forget */
export const forgetTold = (told = {}, now = Date.now()) => Object.keys(told)
  .filter((id) => !(now - Date.parse(String(told[id]).split('|')[1] || '') < TOLD_FOR_MS));
