// WhatsApp messages opened from the CRM and not answered for yet. Opening a chat is not a contact, so the person is
// asked «بعتّ الرسالة؟» when they are back (components/crm/WhatsAppSentPrompt), and only «أيوه» writes anything.
// What is kept is what to write, never the number, and never a ready copy of the client's record: the patch is built
// on the record as it is at the answer. Pure apart from `storage` (injected in tests).
import { toMs } from './crmLeadViews.js';
import { viewingPatch } from './viewings.js';
import { logsOf } from './leadHistoryMerge.js';

const KEY = 'oneline_pending_whatsapp';
/** A working day: past it nobody remembers, and nothing is recorded */
export const MAX_AGE = 10 * 60 * 60 * 1000;
const MAX = 20;
export const WHATSAPP_SENT = 'crm:whatsapp-sent';
const defaultStorage = () => { try { return globalThis.localStorage; } catch { return null; } };
const cut = (v, max) => String(v || '').slice(0, max);

/** Messages opened lately, oldest first */
export function readPendingWhatsApp(now = Date.now(), storage = defaultStorage()) {
  try {
    const v = JSON.parse(storage?.getItem(KEY) || '[]');
    return Array.isArray(v) ? v.filter((e) => e?.id && e.key && now - e.at >= 0 && now - e.at <= MAX_AGE) : [];
  } catch { return []; }
}

const write = (list, storage) => {
  try { if (list.length) storage?.setItem(KEY, JSON.stringify(list)); else storage?.removeItem(KEY); } catch { /* storage is optional */ }
};

/** The client's open «واتساب» task that is due today or earlier: a message sent is what it asked for */
export const dueWhatsAppTask = (tasks = [], leadId, today) => tasks.find((t) => t.status === 'open' && String(t.leadId) === String(leadId) && t.kind === 'whatsapp' && String(t.dueAt || '').slice(0, 10) <= today) || null;

const slotOf = (sv) => (sv?.visitDate ? [sv.visitDate, sv.visitTime || '', sv.status || ''].join(' ') : '');

/**
 * Two different messages to one client are two questions; opening the same one again is still one. `about`:
 * { task   the WhatsApp task it closes
 *   what   its name in the question («شقة 3 غرف»)
 *   to     who it went to, when that is not the client whose file it is logged on
 *   logs   lines for the client's history; without them one plain line is written
 *   contact: false   it does not count as contacting this client
 *   stamp  a field that takes the time it was sent
 *   viewing, step    the viewing it confirms ('sent') or reminds of ('reminded')
 *   next: true       the client's file opens «الخطوة الجاية» after «أيوه» }
 */
export function markWhatsAppOpened(lead, about = {}, now = Date.now(), storage = defaultStorage()) {
  if (!lead?.id) return;
  const { task, what, to, logs, contact, stamp, viewing: v, step, next } = about;
  const id = String(lead.id);
  const lines = Array.isArray(logs) ? logs.filter(Boolean).slice(0, 5).map((l) => cut(l, 300)) : [];
  const key = [id, lines.join('|') || (v ? `${step} ${v.day} ${v.time || ''}` : stamp || 'chat')].join('|');
  const entry = {
    key, id, at: now, name: cut(to || lead.name, 60),
    ...(what ? { what: cut(what, 80) } : {}),
    ...(lines.length ? { logs: lines } : {}),
    ...(contact === false ? { contact: false } : {}),
    ...(stamp ? { stamp } : {}),
    ...(next ? { next: true } : {}),
    ...(v ? { step, viewing: { day: v.day, time: v.time || '', propertyId: v.propertyId || '', withName: v.withName || '', place: v.place || '', taskId: v.task?.id || '', slot: slotOf(lead.siteVisit) } } : {}),
    ...(task ? { task: { id: task.id, title: cut(task.title, 140) } } : {})
  };
  write([...readPendingWhatsApp(now, storage).filter((e) => e.key !== key), entry].slice(-MAX), storage);
}

export function clearPendingWhatsApp(key, now = Date.now(), storage = defaultStorage()) {
  write(readPendingWhatsApp(now, storage).filter((e) => e.key !== key), storage);
}

/** The plain chat with this client, when the person has just said by other means that they wrote to them */
export function takePendingChat(leadId, now = Date.now(), storage = defaultStorage()) {
  const entry = readPendingWhatsApp(now, storage).find((e) => e.key === `${leadId}|chat`) || null;
  if (entry) clearPendingWhatsApp(entry.key, now, storage);
  return entry;
}

/** What «أيوه» writes on the client, from the record as it is now. The contact time is when the chat was opened */
export function sentPatch(entry, lead, me = {}, now = Date.now()) {
  const at = new Date(now).toISOString();
  const opened = new Date(entry.at).toISOString();
  const contact = entry.contact === false ? {} : { lastContactedAt: toMs(lead.lastContactedAt) > entry.at ? lead.lastContactedAt : opened };
  const closed = entry.task ? `اتقفلت مهمة: ${entry.task.title}` : '';
  const v = entry.viewing;
  // A viewing moved, confirmed or ended since, or booked for another hour than the message said, keeps its own
  // record: only the message is logged
  const booked = lead.siteVisit || {};
  const otherHour = booked.visitDate === v?.day && Boolean(booked.visitTime && v.time) && booked.visitTime !== v.time;
  if (v && !otherHour && slotOf(lead.siteVisit) === v.slot) {
    return { ...viewingPatch({ ...v, lead, task: v.taskId ? { id: v.taskId } : null }, entry.step, me, { now }), ...contact };
  }
  const base = { ...contact, ...(entry.stamp ? { [entry.stamp]: opened } : {}), lastActivityAt: at };
  const agent = me.name ? { agent: cut(me.name, 40) } : {};
  const lines = entry.logs || (v ? [`اتبعتت للعميل رسالة عن معاينة ${v.day} ${v.time}`.trim()] : null);
  if (!lines) return { ...base, _logAction: ['اتبعتت رسالة واتساب', closed].filter(Boolean).join(' — ') };
  return { ...base, activityLogs: [...lines, closed].filter(Boolean).map((action) => ({ timestamp: at, action, kind: 'note', ...agent })).concat(logsOf(lead)).slice(0, 100) };
}
