// =============================================================
//  Viewings: one booking record for every screen, and the calendar built from it.
//    • A booking is lead.siteVisit (what, where, who, and how it stands) with one «معاينة» task that carries its day
//      and time (siteVisit.taskId). The task is what reminds, and what the calendar reads for clients outside the loaded list.
//    • Older bookings are still read: a siteVisit without a task, a viewing task made from the next-step sheet, and the
//      drawer's old follow-up date. A visitor's request (details.visitDate) is a wish, not a booking, until it gets an hour.
//  Pure: tests/unit/viewings.test.mjs
// =============================================================
import { outcomeEntry, outcomeSave, checkStageChange } from './stageGate.js';
import { PIPELINE, STAGE_RANK } from './stages.js';
import { localDayKey, toMs } from './crmLeadViews.js';
import { logsOf } from './leadHistoryMerge.js';

const DAY = 86_400_000;
export const VIEWING_STATUS = {
  requested: { ar: 'طلب من غير ميعاد', en: 'Requested', tone: 'warning' },
  booked: { ar: 'مستنية تأكيد', en: 'Not confirmed', tone: 'info' },
  confirmed: { ar: 'العميل أكّد', en: 'Confirmed', tone: 'success' },
  done: { ar: 'تمت', en: 'Done', tone: 'neutral' },
  no_show: { ar: 'العميل مجاش', en: 'No show', tone: 'danger' },
  cancelled: { ar: 'اتلغت', en: 'Cancelled', tone: 'neutral' }
};
export const isLive = (v) => v?.status === 'booked' || v?.status === 'confirmed';
const ENDED = ['closed', 'lost', 'inactive'];
const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;
const momentOf = (day, time) => (DAY_RE.test(day) ? new Date(`${day}T${TIME_RE.test(time) ? time : '12:00'}:00`).getTime() : 0);
const firstNames = (name) => text(name, 80).split(' ').slice(0, 2).join(' ') || 'العميل';

export const visitTaskId = (leadId, now = Date.now()) => `view-${String(leadId).slice(0, 60)}-${now.toString(36)}`;
/** An appointment, not a to-do like «رتّب معاينة»: it has an hour (or it is the client's own booking) */
export const isVisitTask = (t, lead) => t?.kind === 'visit' && DAY_RE.test(String(t.dueAt || '').slice(0, 10)) && (String(t.dueAt).length > 10 || (Boolean(t.id) && lead?.siteVisit?.taskId === t.id));

/** Why a booking cannot be saved, or '' */
export function bookingProblem({ day, time, propertyId, place } = {}, now = Date.now()) {
  if (!DAY_RE.test(day || '')) return 'اختار يوم المعاينة';
  if (!TIME_RE.test(time || '')) return 'اختار ساعة المعاينة';
  if (momentOf(day, time) < now - 5 * 60_000) return 'الميعاد ده فات';
  if (!propertyId && !text(place, 120)) return 'اختار العقار أو اكتب مكان المعاينة';
  return '';
}

/**
 * After a booking: does the record still hold it? null when it does. When a colleague's booking replaced it in the
 * same moment: { close: true } for a task nobody needs now, or { dueAt } to move the shared task to the hour that stands.
 */
export function lostBooking(mine, stands) {
  if (!mine?.taskId || !stands?.taskId) return null;
  if (stands.taskId !== mine.taskId) return { close: true };
  if (stands.visitDate === mine.visitDate && stands.visitTime === mine.visitTime) return null;
  return { dueAt: `${stands.visitDate}T${stands.visitTime}` };
}

/**
 * The fields to save for a booking (or a new time for one). The first booking logs «تم تحديد موعد معاينة» and, when
 * the stage lock allows, moves the client to the viewing stage; a new time only writes a line in the history.
 * form: { day, time, property?, propertyId, place, withName, notes }. mayMove(lead) is the screen's own stage check.
 */
export function bookingPatch(lead, form, me = {}, { now = Date.now(), taskId = '', isManager = false, mayMove = () => true } = {}) {
  const at = new Date(now).toISOString();
  const old = lead.siteVisit || {};
  const moving = ['booked', 'confirmed'].includes(old.status) && Boolean(old.visitDate);
  const p = form.property;
  // How the last one ended stays with its task: the calendar still shows it as a no-show or cancelled
  const past = old.taskId && old.taskId !== taskId && ['no_show', 'cancelled'].includes(old.status) ? { past: { ...old.past, [old.taskId]: old.status } } : {};
  const siteVisit = {
    propertyId: String(form.propertyId || ''),
    propertyTitle: text(p?.title_ar || p?.title || '', 120),
    propertyLocation: text(p?.locationName_ar || '', 120),
    visitDate: form.day,
    visitTime: form.time,
    agentName: text(form.withName, 60),
    meetingLocation: text(form.place, 120),
    notes: text(form.notes, 400),
    scheduledAt: at,
    status: 'booked',
    taskId,
    ...past,
    // The record is merged into the saved one: what belonged to the last viewing is cleared by name
    confirmSentAt: '', confirmedAt: '', remindedAt: '', endedAt: ''
  };
  const what = [siteVisit.propertyTitle || siteVisit.meetingLocation, `${form.day} ${form.time}`].filter(Boolean).join(' · ');
  const base = { siteVisit, nextFollowUpAt: new Date(momentOf(form.day, form.time)).toISOString(), ...(form.propertyId ? { viewingPropertyId: String(form.propertyId) } : {}), lastActivityAt: at };
  if (moving) {
    return { ...base, activityLogs: [line(at, `اتغيّر ميعاد المعاينة من ${old.visitDate} ${old.visitTime || ''} لـ ${what}`, me), ...logsOf(lead)].slice(0, 100) };
  }
  const patch = { ...outcomeSave(lead, outcomeEntry('viewing_set', me, { note: what }, now)), ...base };
  const from = lead.status || 'new';
  const move = { ...patch, status: 'site_visit' };
  if (PIPELINE.includes(from) && STAGE_RANK[from] < STAGE_RANK.site_visit && checkStageChange(lead, move, { isManager }).ok && mayMove({ ...lead, ...patch })) {
    return { ...move, statusUpdatedAt: at };
  }
  return patch;
}

const line = (timestamp, action, me = {}) => ({ timestamp, action, kind: 'note', ...(me.name ? { agent: String(me.name).slice(0, 40) } : {}) });

export const visitTitle = (lead, siteVisit) => `معاينة ${siteVisit.propertyTitle || ''} مع ${firstNames(lead.name)}`.replace(/\s+/g, ' ').slice(0, 140);

/** What a viewing's own record needs before a change: an older one gets it from its task or its request */
const recordOf = (v) => ({ ...(v.lead?.siteVisit?.visitDate === v.day ? v.lead.siteVisit : { propertyId: v.propertyId || '', visitDate: v.day, visitTime: v.time, agentName: v.withName || '', meetingLocation: v.place || '' }), taskId: v.task?.id || v.lead?.siteVisit?.taskId || '' });

/** The fields to save when a viewing moves on: 'sent' (asked to confirm), 'reminded', 'confirmed', 'done', 'no_show', 'cancelled' */
export function viewingPatch(v, step, me = {}, { now = Date.now(), reason = '' } = {}) {
  const at = new Date(now).toISOString();
  const lead = v.lead;
  const siteVisit = recordOf(v);
  const log = (words) => ({ activityLogs: [line(at, words, me), ...logsOf(lead)].slice(0, 100), lastActivityAt: at });
  const day = `${v.day}${v.time ? ` ${v.time}` : ''}`;
  if (step === 'sent' || step === 'reminded') {
    return { siteVisit: { ...siteVisit, status: siteVisit.status || 'booked', [step === 'sent' ? 'confirmSentAt' : 'remindedAt']: at }, lastContactedAt: at, ...log(step === 'sent' ? `اتبعت للعميل طلب تأكيد معاينة ${day}` : `اتبعت للعميل تذكير بمعاينة ${day}`) };
  }
  if (step === 'confirmed') return { siteVisit: { ...siteVisit, status: 'confirmed', confirmedAt: at }, ...log(`العميل أكّد معاينة ${day}`) };
  if (step === 'done') return { ...outcomeSave(lead, outcomeEntry('viewing_done', me, { note: v.title || day }, now)), siteVisit: { ...siteVisit, status: 'done', endedAt: at } };
  if (step === 'no_show') return { siteVisit: { ...siteVisit, status: 'no_show', endedAt: at }, ...log(`العميل مجاش معاينة ${day}`) };
  if (step === 'cancelled') return { siteVisit: { ...siteVisit, status: 'cancelled', endedAt: at }, ...log(`اتلغت معاينة ${day}${reason ? `: ${text(reason, 120)}` : ''}`) };
  return null;
}

/** The inspection report marks a visit «completed»; one from before this booking is about an earlier visit */
const reported = (sv) => Boolean(sv?.completed) && !(toMs(sv.scheduledAt) > toMs(sv.completedAt));

/** Every viewing known here, earliest first: [{ key, day, time, at, status, lead, leadId, name, task, propertyId, title, place, withName, assigneeUid, assigneeName, slot }] */
export function viewingsFrom({ tasks = [], leads = [], now = Date.now() } = {}) {
  const byId = new Map(leads.filter(Boolean).map((l) => [String(l.id), l]));
  const out = [];
  const taken = new Set(); // «lead|day» already on the calendar
  const own = new Map(); // a booking's own task
  for (const t of tasks) if (isVisitTask(t, byId.get(String(t.leadId))) && byId.get(String(t.leadId))?.siteVisit?.taskId === t.id) own.set(String(t.leadId), t);
  const add = (v) => { taken.add(`${v.leadId}|${v.day}`); out.push({ ...v, at: momentOf(v.day, v.time) }); };
  const fromVisit = (lead, sv) => ({
    lead, leadId: String(lead.id), name: lead.name || '', propertyId: sv.propertyId || '', title: sv.propertyTitle || '', place: sv.meetingLocation || '', withName: sv.agentName || '',
    assigneeUid: lead.ownerUid || '', assigneeName: lead.ownerName || ''
  });

  for (const t of tasks) {
    // Closed by the system with its client: whether the viewing happened is not known
    const lead = byId.get(String(t.leadId)) || null;
    if (!isVisitTask(t, lead) || t.doneBy === 'auto' || lead?.isArchived) continue;
    // A booking task left open when someone else booked again: the client's record names the one that counts
    if (lead && t.status === 'open' && String(t.id).startsWith('view-') && lead.siteVisit?.taskId !== t.id) continue;
    const mine = own.get(String(t.leadId)) === t ? lead.siteVisit : null;
    const day = String(t.dueAt).slice(0, 10);
    const status = lead?.siteVisit?.past?.[t.id] || (mine && ['done', 'no_show', 'cancelled'].includes(mine.status) ? mine.status
      : t.status === 'done' || reported(mine) ? 'done' : mine?.status === 'confirmed' ? 'confirmed' : 'booked');
    // A second open viewing task for the same client and day (made by the next-step sheet) is the same viewing
    if (!mine && own.get(String(t.leadId))?.dueAt?.slice(0, 10) === day) continue;
    if (!mine && t.leadId && taken.has(`${t.leadId}|${day}`)) continue;
    add({
      ...(lead ? fromVisit(lead, mine || {}) : { lead: null, leadId: String(t.leadId || ''), name: t.leadName || '', propertyId: '', place: '', withName: '' }),
      key: t.id, task: t, day, time: String(t.dueAt).slice(11, 16), status, title: mine ? mine.propertyTitle || '' : t.title || '', assigneeUid: t.assigneeUid || '', assigneeName: t.assigneeName || ''
    });
  }
  for (const l of leads) {
    if (!l || l.isArchived || l.mergedInto) continue;
    const sv = l.siteVisit;
    const ended = ENDED.includes(l.status);
    const id = String(l.id);
    if (sv && DAY_RE.test(sv.visitDate || '')) {
      if (own.has(id) || taken.has(`${id}|${sv.visitDate}`)) continue;
      const status = reported(sv) ? 'done' : VIEWING_STATUS[sv.status] ? sv.status : 'booked';
      if (ended && ['booked', 'confirmed'].includes(status)) continue;
      add({ ...fromVisit(l, sv), key: `sv-${id}`, task: null, day: sv.visitDate, time: TIME_RE.test(sv.visitTime || '') ? sv.visitTime : '', status });
      continue;
    }
    if (ended || [...taken].some((k) => k.startsWith(`${id}|`))) continue;
    const follow = toMs(l.nextFollowUpAt);
    if (l.status === 'site_visit' && l.viewingPropertyId && follow > now - DAY) {
      const d = new Date(follow);
      add({ ...fromVisit(l, {}), key: `nf-${id}`, task: null, propertyId: String(l.viewingPropertyId), day: localDayKey(d), time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, status: 'booked' });
      continue;
    }
    const wish = l.details?.visitDate || l.visitDate;
    if (!wish || !['new', 'contacted'].includes(l.status || 'new')) continue;
    const day = DAY_RE.test(wish) ? wish : '';
    // Asked for more than two weeks ago and never booked: the client list still has them, this list is for booking
    if ((day ? momentOf(day) : toMs(l.createdAt)) < now - 14 * DAY) continue;
    out.push({ ...fromVisit(l, {}), key: `rq-${id}`, task: null, propertyId: String(l.propertyId || l.details?.propertyId || ''), title: l.propertyTitle || '', day, wish: day ? '' : String(wish), slot: l.details?.visitSlot || l.visitSlot || '', time: '', at: momentOf(day), status: 'requested' });
  }
  return out.sort((a, b) => a.at - b.at || a.name.localeCompare(b.name));
}

/** What needs someone: { requests, overdue (its time passed and nobody said what happened), tomorrow (still to confirm or remind) } */
export function viewingsToHandle(list = [], now = Date.now()) {
  const tomorrow = localDayKey(new Date(now + DAY));
  return {
    requests: list.filter((v) => v.status === 'requested'),
    overdue: list.filter((v) => isLive(v) && v.at + (v.time ? 60 * 60_000 : 12 * 3600_000) < now && v.at > now - 60 * DAY),
    tomorrow: list.filter((v) => isLive(v) && v.day === tomorrow && !(v.lead?.siteVisit?.taskId === v.task?.id && v.lead?.siteVisit?.remindedAt))
  };
}

const GAP_MS = 90 * 60_000;
/** Viewings that clash with a new time: the same person elsewhere, or the same unit, within an hour and a half */
export function clashes(list = [], { day, time, assigneeUid, propertyId, leadId }) {
  const at = momentOf(day, time);
  if (!at || !TIME_RE.test(time || '')) return [];
  return list.filter((v) => isLive(v) && v.time && v.leadId !== String(leadId) && Math.abs(v.at - at) < GAP_MS
    && ((assigneeUid && v.assigneeUid === assigneeUid) || (propertyId && v.propertyId === String(propertyId))));
}

/** Seven days from today, moved by `offset` weeks: ['YYYY-MM-DD', …]. From today, so tomorrow always shows */
export function weekDays(now = Date.now(), offset = 0) {
  const d = new Date(now);
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + offset * 7);
  return Array.from({ length: 7 }, (_, i) => localDayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + i, 12)));
}

const longDay = (day, isAr) => new Date(`${day}T12:00:00`).toLocaleDateString(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
export const clockText = (time, isAr = true) => (TIME_RE.test(time || '') ? new Date(`2026-01-01T${time}:00`).toLocaleTimeString(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', { hour: 'numeric', minute: '2-digit' }) : '');

/** The WhatsApp text the team sends. kind: 'confirm' | 'remind' */
export function viewingMessage(v, kind, isAr = true) {
  const name = firstNames(v.name);
  const where = [v.title && !/^معاينة/.test(v.title) ? v.title : '', v.place && `نقطة اللقاء: ${v.place}`].filter(Boolean);
  if (!isAr) return `Hello ${name}, this is 1Line Real Estate. ${kind === 'remind' ? 'A reminder of your viewing' : 'Your viewing is booked for'} ${longDay(v.day, false)}${v.time ? ` at ${clockText(v.time, false)}` : ''}. Please reply to confirm.`;
  return [
    `أهلاً ${name}، معاك شركة 1Line العقارية.`,
    `${kind === 'remind' ? 'بنفكّرك بميعاد المعاينة' : 'ميعاد المعاينة'}: ${longDay(v.day, true)}${v.time ? ` الساعة ${clockText(v.time)}` : ''}.`,
    ...where,
    v.withName ? `هيكون معاك: ${v.withName}` : '',
    kind === 'remind' ? 'لو فيه أي تغيير بلّغنا بالرد هنا.' : 'من فضلك أكّد الميعاد بالرد على الرسالة دي.'
  ].filter(Boolean).join('\n');
}
