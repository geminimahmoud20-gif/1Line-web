// =============================================================
//  The follow-up a new client gets without anyone remembering it: a few tasks for the person who owns
//  him, spread over the first week (the first call today, a WhatsApp tomorrow, a second call in three
//  days). Created by the server (api/assign.js) right after the client is given to a salesperson, with
//  fixed ids so a retry never makes them twice. The owner edits the steps in CRM → الأتمتة
//  (settings/automation cadenceSteps, and cadenceSellerSteps for owners selling a property); these are the
//  ones used until then. They stop by themselves once the client answers (cadenceToStop).
//  Pure: tests/unit/follow-up-cadence.test.mjs.
// =============================================================
import { isSellerLead, isSignupOnly } from './crmLeadViews.js';

export const CADENCE_STEPS = [
  { days: 0, kind: 'call', priority: 'high', title: 'أول اتصال' },
  { days: 1, kind: 'whatsapp', priority: 'normal', title: 'واتساب متابعة' },
  { days: 3, kind: 'call', priority: 'normal', title: 'اتصال تاني (تأكد من اهتمامه)' }
];
export const MAX_STEPS = 8;
export const MAX_DAYS = 90;
export const STEP_KINDS = ['call', 'whatsapp', 'visit', 'meeting', 'docs', 'other'];

/** Steps as they may be used: valid, by day, at most MAX_STEPS. null when there is not one valid step */
export function cleanSteps(raw) {
  if (!Array.isArray(raw)) return null;
  const steps = raw.map((s) => ({
    days: Math.round(Number(s?.days)),
    kind: STEP_KINDS.includes(s?.kind) ? s.kind : 'call',
    priority: s?.priority === 'high' ? 'high' : 'normal',
    title: String(s?.title || '').replace(/\s+/g, ' ').trim().slice(0, 80)
  })).filter((s) => s.title && s.days >= 0 && s.days <= MAX_DAYS);
  // Two steps on one day keep the order they were written in
  return steps.length ? steps.map((s, i) => [s, i]).sort((a, b) => a[0].days - b[0].days || a[1] - b[1]).map(([s]) => s).slice(0, MAX_STEPS) : null;
}

/** The steps for this client, from settings/automation */
export function stepsFor(lead, settings) {
  return (isSellerLead(lead || {}) && cleanSteps(settings?.cadenceSellerSteps)) || cleanSteps(settings?.cadenceSteps) || CADENCE_STEPS;
}

export const cadenceTaskId = (leadId, n) => `cad-${String(leadId).slice(0, 60)}-${n}`;
/** Every id a client's follow-up may have, whatever the steps were when it was made */
export const cadenceTaskIds = (leadId) => Array.from({ length: MAX_STEPS }, (_, i) => cadenceTaskId(leadId, i + 1));

/** Egypt's calendar day, `days` from `now` */
export const cairoDay = (now = Date.now(), days = 0) => new Date(now + days * 86_400_000)
  .toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });

const firstName = (lead) => String(lead?.name || '').trim().replace(/\s+/g, ' ').split(' ').slice(0, 2).join(' ').slice(0, 40) || 'العميل';

/**
 * [{ id, task }] for one client given to one person. `task` has the same shape as a task made in the CRM
 * (src/utils/tasks.js, firestore.rules crm_tasks). `settings`: settings/automation, for the owner's own steps; the client's id and first names, never a phone.
 */
export function cadenceTasks({ lead, seller, now = Date.now(), createdBy = 'system', settings = null }) {
  if (!lead?.id || !seller?.uid) return [];
  const name = firstName(lead);
  const at = new Date(now).toISOString();
  return stepsFor(lead, settings).map((s, i) => ({
    id: cadenceTaskId(lead.id, i + 1),
    task: {
      title: `${s.title}: ${name}`.slice(0, 140),
      note: '',
      dueAt: cairoDay(now, s.days),
      priority: s.priority,
      status: 'open',
      kind: s.kind,
      leadId: String(lead.id),
      leadName: name,
      assigneeUid: String(seller.uid),
      assigneeName: String(seller.name || '').slice(0, 80),
      createdBy: String(createdBy),
      createdByName: 'المتابعة التلقائية',
      createdAt: at,
      doneAt: '',
      doneBy: '',
      updatedAt: at
    }
  }));
}

const WEEK = 7 * 86_400_000;
const ms = (v) => (typeof v?.toMillis === 'function' ? v.toMillis() : typeof v?.seconds === 'number' ? v.seconds * 1000 : Date.parse(v) || 0);

/**
 * Clients that a person owns, who are still new and untouched, arrived this week and have no follow-up task
 * yet (a client given to them by hand, or by a manager). The same ids as the server's, so the two never double.
 */
export function leadsNeedingCadence(leads = [], tasks = [], uid, now = Date.now()) {
  if (!uid) return [];
  const withTasks = new Set(tasks.map((t) => t.leadId).filter(Boolean));
  return leads.filter((l) => l && l.id && l.ownerUid === uid && !l.isArchived && l.status === 'new' && !isSignupOnly(l)
    && !l.firstContactedAt && !withTasks.has(l.id)
    && now - (ms(l.createdAt) || ms(l.timestamp)) <= WEEK);
}

const NOT_REACHED = ['no_answer'];
/**
 * When the client answered us, in ms, or 0: a WhatsApp message after someone had contacted them, or a logged result
 * that means somebody was reached. Lines a new client types before anyone contacts them are not an answer.
 */
export function answeredAt(lead) {
  const touched = Math.min(...[lead?.firstContactedAt, lead?.lastContactedAt].map(ms).filter(Boolean));
  const wrote = ms(lead?.lastWhatsAppAt);
  const reached = (Array.isArray(lead?.outcomes) ? lead.outcomes : []).filter((o) => o?.id && !NOT_REACHED.includes(o.id)).map((o) => ms(o.at));
  return Math.max(0, wrote > touched ? wrote : 0, ...reached);
}

/** Automatic follow-ups still open for clients who have answered since they were made: the next step is a person's now */
export function cadenceToStop(tasks = [], leads = [], settings = null) {
  if (settings?.cadenceStop === false) return [];
  const byId = new Map(leads.filter(Boolean).map((l) => [String(l.id), l]));
  return tasks.filter((t) => {
    if (t?.status !== 'open' || !String(t.id).startsWith('cad-')) return false;
    const lead = byId.get(String(t.leadId));
    return Boolean(lead) && answeredAt(lead) > ms(t.createdAt);
  });
}
