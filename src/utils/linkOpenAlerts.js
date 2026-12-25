// =============================================================
//  «العميل فتح الرابط»: which salesperson to tell, and what to say. The opens are link_opens/{lead__listing} documents
//  (api/link-open.js); the 15-minute reminder job reads the ones that changed since its last run and sends one push per
//  salesperson. A client opening the same listing again is not announced again until they come back a few more times:
//  `notified` remembers the open count already announced for each pair.
//  Also used by the same job to log the open on the lead's own record and hand their agent a follow-up task — the
//  same gap the brochure-download fix closed (src/utils/downloadLeadLink.js), but this one has no CRM session to
//  wait for: the job already reads the lead for every alert-worthy open, admin-side, every 15 minutes.
//  Pure: tests/unit/link-open-alerts.test.mjs
// =============================================================
import { cairoDay } from './followUpCadence.js';

/** A pair already announced is announced again only after this many more opens */
export const REOPEN_STEP = 3;

/**
 * opens: [{ id, leadId, propertyId, ownerUid, count, lastAt }]  (the documents changed since the last run)
 * leads: Map or object of leadId → { name, ownerUid, status }  (the clients named in `opens`)
 * titles: { propertyId: listing title }
 * notified: { [pairId]: open count already announced }
 * → { byOwner: Map(ownerUid → [{ leadId, name, items: [{ propertyId, title, count }], total }]), next: the new `notified` map }
 */
export function linkOpenAlerts(opens = [], leads = new Map(), titles = {}, notified = {}) {
  const getLead = (id) => (leads instanceof Map ? leads.get(id) : leads?.[id]);
  const next = { ...notified };
  const perLead = new Map();
  for (const o of opens) {
    const lead = getLead(o.leadId);
    if (!lead || lead.status === 'closed' || lead.status === 'lost' || lead.isArchived) continue;
    const owner = lead.ownerUid || o.ownerUid;
    if (!owner) continue; // a client nobody holds yet: nobody to tell
    const before = notified[o.id];
    if (before !== undefined && o.count < before + REOPEN_STEP) continue;
    next[o.id] = o.count;
    const entry = perLead.get(o.leadId) || { leadId: o.leadId, name: lead.name || 'عميل', owner, items: [], total: 0, lastAt: '' };
    entry.items.push({ propertyId: o.propertyId, title: titles[o.propertyId] || '', count: o.count });
    entry.total += o.count;
    if (String(o.lastAt || '') > entry.lastAt) entry.lastAt = String(o.lastAt || '');
    perLead.set(o.leadId, entry);
  }
  const byOwner = new Map();
  for (const entry of perLead.values()) {
    entry.items.sort((a, b) => b.count - a.count);
    const list = byOwner.get(entry.owner) || [];
    list.push(entry);
    byOwner.set(entry.owner, list);
  }
  for (const list of byOwner.values()) list.sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  return { byOwner, next };
}

const titleOf = (it) => (it.title ? String(it.title).slice(0, 50) : 'عقار');

/** The push for one salesperson: { title, body, url, tag } or null */
export function linkOpenPayload(entries = []) {
  if (!entries.length) return null;
  if (entries.length === 1) {
    const e = entries[0];
    const first = e.items[0];
    const more = e.items.length > 1 ? ` وفتح ${e.items.length - 1} تانيين` : '';
    const times = first.count > 1 ? ` (${first.count} مرات)` : '';
    return {
      title: `${e.name} فتح الرابط اللي بعتّه`,
      body: `${titleOf(first)}${times}${more}. وقت مناسب تكلمه دلوقتي.`,
      url: `/crm?lead=${encodeURIComponent(e.leadId)}`,
      leadId: String(e.leadId),
      tag: `link-${e.leadId}`
    };
  }
  const names = entries.slice(0, 3).map((e) => e.name).join('، ');
  return {
    title: `${entries.length} عملاء فتحوا الروابط اللي بعتّها`,
    body: `${names}${entries.length > 3 ? ` و${entries.length - 3} غيرهم` : ''}. وقت مناسب تكلمهم.`,
    url: '/crm?tab=leads&who=me',
    tag: `link-${entries[0].leadId}`
  };
}

/** An activityLogs-shaped entry for the lead's own log, from one `linkOpenAlerts` byOwner entry */
export function linkOpenLogEntry(entry, { isAr = true, nowIso = new Date().toISOString() } = {}) {
  const first = entry.items[0];
  const more = entry.items.length > 1 ? (isAr ? ` (+${entry.items.length - 1} تانيين)` : ` (+${entry.items.length - 1} more)`) : '';
  return {
    timestamp: nowIso,
    action: isAr ? `🔗 فتح رابط الوحدة: ${titleOf(first)}${more}` : `🔗 Opened the listing link: ${titleOf(first)}${more}`
  };
}

const firstName = (name) => String(name || '').trim().replace(/\s+/g, ' ').split(' ').slice(0, 2).join(' ').slice(0, 40) || 'العميل';

/**
 * A follow-up task for the lead's own agent, same shape as a task made in the CRM (src/utils/tasks.js,
 * firestore.rules crm_tasks). Fixed id (the lead, the listing and the open count that triggered it) so a
 * retry of the same run never makes it twice; the count only ever grows, so a later run gets a fresh id.
 * `null` without a lead, an owner, or an opened item — nothing to hand the follow-up to.
 */
export function linkOpenFollowUpTask(entry, { createdBy = 'system', createdByName = 'المتابعة التلقائية', ownerName = '', now = Date.now() } = {}) {
  if (!entry?.leadId || !entry?.owner || !entry.items?.length) return null;
  const first = entry.items[0];
  const name = firstName(entry.name);
  const at = new Date(now).toISOString();
  return {
    id: `lo-${String(entry.leadId).slice(0, 50)}-${String(first.propertyId).slice(0, 30)}-${first.count}`,
    task: {
      title: `تابع ${name}: فتح رابط ${titleOf(first)}`.slice(0, 140),
      note: '',
      dueAt: cairoDay(now, 0),
      priority: 'normal',
      status: 'open',
      kind: 'call',
      leadId: String(entry.leadId),
      leadName: name,
      assigneeUid: String(entry.owner),
      assigneeName: String(ownerName || '').slice(0, 80),
      createdBy: String(createdBy),
      createdByName,
      createdAt: at,
      doneAt: '',
      doneBy: '',
      updatedAt: at
    }
  };
}
