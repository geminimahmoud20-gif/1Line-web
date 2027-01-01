// =============================================================
//  CRM tasks («مهامي»): things someone has to do by a day, with or without a client behind them.
//  A client has one «next step»; tasks are the list around it: call him, send the brochure, collect
//  the papers, book the viewing. Pure (tests/unit/tasks.test.mjs); the rules in firestore.rules
//  (tasks/{id}) hold the same shape, and src/services/tasks.js stores it.
// =============================================================
import { localDayKey, isSellerLead } from './crmLeadViews.js';
import { bucketAt, localClock } from './taskDue.js';
import { mainAreaOf, recordInArea } from './areaLookup.js';
import { normalizeAreaKey } from './areasData.js';
import { canAssignTasks } from './accessModel.js';

export const PRIORITIES = [
  { id: 'high', ar: 'عاجلة', en: 'Urgent', rank: 0 },
  { id: 'normal', ar: 'عادية', en: 'Normal', rank: 1 },
  { id: 'low', ar: 'مش مستعجلة', en: 'Low', rank: 2 }
];
export const KINDS = [
  { id: 'call', ar: 'اتصال', en: 'Call' },
  { id: 'whatsapp', ar: 'واتساب', en: 'WhatsApp' },
  { id: 'visit', ar: 'معاينة', en: 'Viewing' },
  { id: 'meeting', ar: 'اجتماع في المكتب', en: 'Office Meeting' },
  { id: 'docs', ar: 'أوراق', en: 'Papers' },
  { id: 'other', ar: 'أخرى', en: 'Other' }
];

/** A call, a WhatsApp message or a viewing is never about nobody - unlike papers or an office meeting
 *  (which can be purely internal), these three always need a client linked to the task. */
const LEAD_REQUIRED_KINDS = new Set(['call', 'whatsapp', 'visit']);
export const kindNeedsLead = (kind) => LEAD_REQUIRED_KINDS.has(kind);

export const DUE_PRESETS = [
  { id: 'today', ar: 'النهارده', en: 'Today', days: 0 },
  { id: 'tomorrow', ar: 'بكرة', en: 'Tomorrow', days: 1 },
  { id: '3d', ar: 'بعد ٣ أيام', en: 'In 3 days', days: 3 },
  { id: 'week', ar: 'الأسبوع الجاي', en: 'Next week', days: 7 }
];

const DAY = 86_400_000;
const rank = (p) => (PRIORITIES.find((x) => x.id === p) || PRIORITIES[1]).rank;

/** 'YYYY-MM-DD' (Egypt local day) `days` from `now` */
export const dayKeyFrom = (now = Date.now(), days = 0) => localDayKey(new Date(now + days * DAY));

export const dueFromPreset = (presetId, now = Date.now()) => {
  const p = DUE_PRESETS.find((x) => x.id === presetId) || DUE_PRESETS[0];
  return dayKeyFrom(now, p.days);
};

const DUE_RE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/;

/**
 * Why this task can't be saved, in words for the form; '' when it can. A task needs a title, a day (today or
 * later — a day already passed would land it in the overdue list the moment it is created) and someone
 * responsible (the assignee, else the person adding it).
 */
export function taskProblem({ title, dueAt, assignee, me } = {}, isAr = true, now = Date.now()) {
  if (!String(title ?? '').trim()) return isAr ? 'اكتب المهمة الأول' : 'Write the task first';
  const due = String(dueAt ?? '');
  if (!DUE_RE.test(due)) return isAr ? 'حدد ميعاد المهمة' : 'Pick a date for the task';
  if (due.slice(0, 10) < dayKeyFrom(now)) return isAr ? 'التاريخ ده فات، اختار يوم من النهارده' : 'That day has passed; pick today or later';
  if (!assignee?.uid && !me?.uid) return isAr ? 'حدد المسؤول عن المهمة' : 'Choose who is responsible';
  return '';
}

/**
 * A task payload ready to store, or null when it has no title, no date or nobody responsible.
 * `me`/`assignee`: { uid, name }. `area`: a main or sub-area id to file the task under (a call or
 * a paper never needs one); when left out, it is read off the lead itself (`lead.area`/`lead.details.area`)
 * so a viewing or meeting gets its area for free, without the lead's other fields (phone included) ever
 * being copied into the task.
 */
export function buildTask({ title, note = '', dueAt = '', priority = 'normal', kind = 'other', lead = null, area = '', assignee, me, now = Date.now() } = {}) {
  if (taskProblem({ title, dueAt, assignee, me }, true, now)) return null;
  const t = String(title ?? '').trim().replace(/\s+/g, ' ').slice(0, 140);
  const to = assignee?.uid ? assignee : me;
  const due = String(dueAt);
  const iso = new Date(now).toISOString();
  const leadArea = lead?.area || lead?.details?.area || '';
  return {
    title: t,
    note: String(note ?? '').trim().slice(0, 1000),
    dueAt: due,
    priority: PRIORITIES.some((p) => p.id === priority) ? priority : 'normal',
    status: 'open',
    kind: KINDS.some((k) => k.id === kind) ? kind : 'other',
    // The client's id and name only (never a phone): the name is for the list, the id opens the client
    leadId: lead?.id ? String(lead.id) : '',
    leadName: lead?.name ? String(lead.name).slice(0, 80) : '',
    area: String(area || leadArea || '').slice(0, 40),
    assigneeUid: String(to.uid),
    assigneeName: String(to.name || '').slice(0, 80),
    createdBy: String(me.uid),
    createdByName: String(me.name || '').slice(0, 80),
    createdAt: iso,
    doneAt: '',
    doneBy: '',
    updatedAt: iso
  };
}

/** 'overdue' | 'today' | 'upcoming' | 'nodate' | 'done' */
export const bucketOf = (task, now = Date.now()) => bucketAt(task, localClock(now));

const byDue = (a, b) => String(a.dueAt || '9999').localeCompare(String(b.dueAt || '9999'));
const byUrgency = (a, b) => rank(a.priority) - rank(b.priority) || byDue(a, b);

/** The open task of this client that is due first (a task with no date comes last), or null */
export function nextTaskFor(tasks = [], leadId) {
  const mine = tasks.filter((t) => t && t.status !== 'done' && String(t.leadId) === String(leadId));
  return mine.sort((a, b) => byDue(a, b))[0] || null;
}


/** { overdue, today, upcoming, nodate, done }, each in the order it should be worked */
export function groupTasks(tasks = [], now = Date.now()) {
  const out = { overdue: [], today: [], upcoming: [], nodate: [], done: [] };
  for (const t of tasks) out[bucketOf(t, now)].push(t);
  out.overdue.sort(byDue);
  out.today.sort(byUrgency);
  out.upcoming.sort(byDue);
  out.nodate.sort(byUrgency);
  out.done.sort((a, b) => String(b.doneAt || '').localeCompare(String(a.doneAt || '')));
  out.done = out.done.slice(0, 20);
  return out;
}

/**
 * Resolves the area of a task by prioritizing the property's area, lead's property interest, or lead's area.
 */
export function resolveTaskArea(task = {}, { getLead = null, properties = [], areas = [] } = {}) {
  if (task?.area) {
    const direct = normalizeAreaKey(task.area);
    if (direct) return direct;
  }

  const lead = task?.leadId && getLead ? getLead(task.leadId) : null;
  if (lead) {
    // 1. Direct property linked to lead (viewing, interest, inquiry)
    const propId = lead.propertyId || lead.targetPropertyId || lead.convertedPropertyId ||
      lead.viewingPropertyId || lead.listingId || lead.details?.propertyId ||
      lead.details?.targetPropertyId || lead.details?.convertedPropertyId ||
      lead.details?.listingId || lead.details?.propertyCode;

    if (propId && Array.isArray(properties) && properties.length > 0) {
      const prop = properties.find((p) =>
        String(p.id) === String(propId) ||
        (p.propertyCode && String(p.propertyCode).toLowerCase() === String(propId).toLowerCase())
      );
      if (prop) {
        const propArea = prop.areaKey || prop.area || prop.location || prop.district;
        const normalized = normalizeAreaKey(propArea);
        if (normalized) return normalized;
      }
    }

    // 2. Property owned by lead (seller / owner)
    if (Array.isArray(properties) && properties.length > 0) {
      const leadPhoneClean = String(lead.phone || '').replace(/\D/g, '');
      const matchedProp = properties.find((p) =>
        String(p.sourceLeadId) === String(lead.id) ||
        (leadPhoneClean && p.ownerPhone && String(p.ownerPhone).replace(/\D/g, '') === leadPhoneClean)
      );
      if (matchedProp) {
        const propArea = matchedProp.areaKey || matchedProp.area || matchedProp.location || matchedProp.district;
        const normalized = normalizeAreaKey(propArea);
        if (normalized) return normalized;
      }
    }

    // 3. Fallback to area recorded on the lead
    const leadArea = lead.area || lead.areaKey || lead.details?.area || lead.details?.areaKey || lead.location || lead.details?.district;
    if (leadArea) {
      const normalized = normalizeAreaKey(leadArea);
      if (normalized) return normalized;
    }
  }

  // 4. Mention in title or note
  if (Array.isArray(areas) && areas.length > 0) {
    const text = `${task.title || ''} ${task.note || ''}`;
    for (const a of areas) {
      if (a.name_ar && text.includes(a.name_ar)) return a.id;
      if (a.name_en && text.toLowerCase().includes(a.name_en.toLowerCase())) return a.id;
    }
  }

  return '';
}

/**
 * Open tasks grouped by area instead of by day, for planning a round of viewings or meetings by
 * geography: a sub-area's tasks join their main area's group, so the list stays short. `areas` orders
 * the groups the same way the area list itself is ordered; a task with no area lands in `none`.
 */
export function groupTasksByArea(tasks = [], areas = [], options = {}) {
  const order = new Map(areas.map((a, i) => [a.id, i]));
  const buckets = new Map();
  const none = [];
  for (const t of tasks) {
    if (t.status === 'done') continue;
    const taskArea = t.area || (options.getLead ? resolveTaskArea(t, options) : '');
    if (!taskArea) { none.push(t); continue; }
    const main = mainAreaOf(taskArea, areas);
    const key = main ? main.id : taskArea;
    if (!buckets.has(key)) buckets.set(key, { areaId: key, area: main, tasks: [] });
    buckets.get(key).tasks.push(t);
  }
  const groups = [...buckets.values()].sort((a, b) => (order.get(a.areaId) ?? 999) - (order.get(b.areaId) ?? 999));
  groups.forEach((g) => g.tasks.sort(byUrgency));
  none.sort(byUrgency);
  return { groups, none };
}

/** What the badge and the digest say for one person */
export function taskCounts(tasks = [], uid, now = Date.now()) {
  let overdue = 0;
  let today = 0;
  let open = 0;
  for (const t of tasks) {
    // no uid: the whole list (the team view)
    if ((uid && t.assigneeUid !== uid) || t.status === 'done') continue;
    open += 1;
    const b = bucketOf(t, now);
    if (b === 'overdue') overdue += 1;
    else if (b === 'today') today += 1;
  }
  return { overdue, today, open, due: overdue + today };
}

/** The new due value for «بعد يوم»: from today, keeping the time of day if there was one */
export function snoozed(task, days = 1, now = Date.now()) {
  const time = String(task.dueAt || '').length > 10 ? String(task.dueAt).slice(10) : '';
  const base = String(task.dueAt || '').slice(0, 10);
  const today = dayKeyFrom(now);
  // a task due in the future moves from its own day; a late or undated one moves from today
  const from = base && base > today ? Date.parse(`${base}T12:00:00`) : now;
  return `${dayKeyFrom(from, days)}${time}`;
}

/** The completion patch (the service adds nothing else) */
export const completion = (me, now = Date.now()) => ({ status: 'done', doneAt: new Date(now).toISOString(), doneBy: String(me?.uid || ''), updatedAt: new Date(now).toISOString() });
export const reopening = (now = Date.now()) => ({ status: 'open', doneAt: '', doneBy: '', updatedAt: new Date(now).toISOString() });

export const dueLabel = (task, isAr = true, now = Date.now()) => {
  const due = String(task.dueAt || '');
  if (!due) return isAr ? 'من غير ميعاد' : 'No date';
  const day = due.slice(0, 10);
  const today = dayKeyFrom(now);
  const time = due.length > 10 ? ` ${due.slice(11)}` : '';
  if (day === today) return `${isAr ? 'النهارده' : 'Today'}${time}`;
  if (day === dayKeyFrom(now, 1)) return `${isAr ? 'بكرة' : 'Tomorrow'}${time}`;
  if (day === dayKeyFrom(now, -1)) return `${isAr ? 'إمبارح' : 'Yesterday'}${time}`;
  const late = daysLate(task, now);
  if (late > 1) return isAr ? `متأخرة ${late} أيام` : `${late} days late`;
  return `${day.slice(5).replace('-', '/')}${time}`;
};

const ENDED = new Set(['closed', 'lost', 'inactive']);
/** Open tasks of a client who has since closed or been lost: nobody should keep chasing them */
export function tasksOfEndedLeads(tasks = [], leads = []) {
  const ended = new Set(leads.filter((l) => l && ENDED.has(l.status)).map((l) => String(l.id)));
  return tasks.filter((t) => t && t.status === 'open' && t.leadId && ended.has(String(t.leadId)));
}
/** The patch that closes such a task on its own (doneBy says it was not a person) */
export const autoCompletion = (now = Date.now()) => ({ ...completion({ uid: 'auto' }, now), doneBy: 'auto' });

// ── The «مهامي» screen's tools ──────────────────────────────────────────────

/** One-tap starters for the add form: the title, the kind and when */
export const TEMPLATES = [
  { id: 'call', ar: 'اتصل بالعميل', kind: 'call', priority: 'high', due: 'today' },
  { id: 'wa', ar: 'ابعت الكتالوج واتساب', kind: 'whatsapp', priority: 'normal', due: 'today' },
  { id: 'visit', ar: 'رتّب معاينة', kind: 'visit', priority: 'normal', due: 'tomorrow' },
  { id: 'docs', ar: 'اطلب الأوراق', kind: 'docs', priority: 'normal', due: '3d' },
  { id: 'follow', ar: 'متابعة بعد المعاينة', kind: 'call', priority: 'normal', due: 'tomorrow' }
];

/** «أجّلها»: how far to move a task */
export const SNOOZE_OPTIONS = [
  { id: 'tomorrow', ar: 'بكرة', en: 'Tomorrow', days: 1 },
  { id: '3d', ar: 'بعد ٣ أيام', en: 'In 3 days', days: 3 },
  { id: 'week', ar: 'الأسبوع الجاي', en: 'Next week', days: 7 }
];

export const RECURRENCE_OPTIONS = [
  { id: 'none', ar: 'بدون تكرار', en: 'None', days: 0 },
  { id: 'daily', ar: 'يومي', en: 'Daily', days: 1 },
  { id: 'weekly', ar: 'أسبوعي', en: 'Weekly', days: 7 },
  { id: 'monthly', ar: 'شهري', en: 'Monthly', days: 30 }
];

/** Parse plain note, interactive checklist items and recurrence from task note text */
export function parseTaskNote(note = '') {
  const lines = String(note || '').split('\n');
  const checklist = [];
  const plainLines = [];
  let recurrence = 'none';

  for (const raw of lines) {
    const line = raw.trim();
    const recMatch = line.match(/^\[(?:repeat|تكرار):\s*(daily|weekly|monthly|none)\]$/i);
    if (recMatch) {
      recurrence = recMatch[1].toLowerCase();
      continue;
    }
    const chkMatch = line.match(/^-\s*\[([ xX])\]\s*(.+)$/);
    if (chkMatch) {
      checklist.push({
        id: `chk-${checklist.length}`,
        done: chkMatch[1].toLowerCase() === 'x',
        text: chkMatch[2].trim()
      });
      continue;
    }
    plainLines.push(raw);
  }
  return {
    plainNote: plainLines.join('\n').trim(),
    checklist,
    recurrence
  };
}

/** Formats note, checklist items and recurrence into a single string within the 1000-char limit */
export function formatTaskNote(plainNote = '', checklist = [], recurrence = 'none') {
  const parts = [];
  if (recurrence && recurrence !== 'none') {
    parts.push(`[repeat:${recurrence}]`);
  }
  if (plainNote && plainNote.trim()) {
    parts.push(plainNote.trim());
  }
  if (Array.isArray(checklist) && checklist.length > 0) {
    checklist.forEach((item) => {
      if (item && item.text) {
        parts.push(`- [${item.done ? 'x' : ' '}] ${item.text.trim()}`);
      }
    });
  }
  return parts.join('\n').slice(0, 1000);
}

/** Calculate next due date for recurring task */
export function nextRecurringDue(dueAt, recurrence = 'daily', now = Date.now()) {
  const rec = RECURRENCE_OPTIONS.find((r) => r.id === recurrence) || RECURRENCE_OPTIONS[1];
  const days = rec.days || 1;
  const time = String(dueAt || '').length > 10 ? String(dueAt).slice(10) : '';
  const base = String(dueAt || '').slice(0, 10);
  const startMs = base ? Date.parse(`${base}T12:00:00`) : now;
  const candidateDay = dayKeyFrom(Number.isFinite(startMs) ? startMs : now, days);
  const today = dayKeyFrom(now);
  // If the task was already overdue enough that base + days is still in the past,
  // schedule the next occurrence starting from today so buildTask never silently drops it.
  const finalDay = candidateDay < today ? dayKeyFrom(now, days) : candidateDay;
  return `${finalDay}${time}`;
}


/** Whole days a task is late (0 when it is not) */
export function daysLate(task, now = Date.now()) {
  if (bucketOf(task, now) !== 'overdue') return 0;
  const day = String(task.dueAt || '').slice(0, 10);
  const today = dayKeyFrom(now);
  return Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / DAY));
}

/** Tasks matching a search text (title, client, note), a kind, a priority and a person; empty filters pass everything */
export function filterTasks(tasks = [], { q = '', kind = '', priority = '', assignee = '', area = '', areas = [] } = {}) {
  const needle = String(q).trim().toLowerCase();
  return tasks.filter((t) => (!kind || t.kind === kind)
    && (!priority || t.priority === priority)
    && (!assignee || t.assigneeUid === assignee)
    && (!area || recordInArea({ area: t.area }, area, areas))
    && (!needle || [t.title, t.leadName, t.note, t.assigneeName].some((x) => String(x || '').toLowerCase().includes(needle))));
}

/** { done, total }: tasks due today or earlier that are done today / still open, for the day's progress ring */
export function dayProgress(tasks = [], uid, now = Date.now()) {
  const today = dayKeyFrom(now);
  let done = 0;
  let open = 0;
  for (const t of tasks) {
    if (uid && t.assigneeUid !== uid) continue;
    if (t.status === 'done') { if (String(t.doneAt || '').length >= 10 && dayKeyFrom(Date.parse(t.doneAt)) === today) done += 1; continue; }
    const b = bucketOf(t, now);
    if (b === 'overdue' || b === 'today') open += 1;
  }
  return { done, total: done + open };
}

/** The patch that moves every given task to tomorrow (a late one keeps its time of day) */
export const pushAllPatch = (task, now = Date.now()) => ({ dueAt: snoozed(task, 1, now), updatedAt: new Date(now).toISOString() });

/**
 * Editable fields of a task, validated like buildTask (null when the title is empty, or the date was moved
 * into the past). `currentDueAt`: the task's own due value before this edit — an already-late task can still be
 * edited (priority, note…) without touching its date; only *moving* the date itself behind today is refused,
 * the same rule buildTask applies when a task is first made.
 */
export function editPatch({ title, dueAt, priority, kind, note, area = '' }, now = Date.now(), currentDueAt = '') {
  const t = String(title ?? '').trim().replace(/\s+/g, ' ').slice(0, 140);
  // Editing never leaves a task without a date
  if (!t || !DUE_RE.test(String(dueAt))) return null;
  const newDay = String(dueAt).slice(0, 10);
  const oldDay = String(currentDueAt || '').slice(0, 10);
  if (newDay !== oldDay && newDay < dayKeyFrom(now)) return null;
  return {
    title: t,
    dueAt: String(dueAt),
    priority: PRIORITIES.some((p) => p.id === priority) ? priority : 'normal',
    kind: KINDS.some((k) => k.id === kind) ? kind : 'other',
    note: String(note ?? '').trim().slice(0, 1000),
    area: String(area || '').slice(0, 40),
    updatedAt: new Date(now).toISOString()
  };
}

/** A due value for the audit log: the raw day/time, not a relative word (an edit log should never say «بكرة» for a date that has since passed) */
const plainDueText = (dueAt, isAr = true) => {
  const d = String(dueAt || '');
  if (!d) return isAr ? 'من غير ميعاد' : 'no date';
  return d.length > 10 ? `${d.slice(0, 10)} ${d.slice(11)}` : d;
};

/**
 * What an edit changed, in words for the client's own activity log — an edit is never silent when it touches the
 * date, the title or the priority. '' when nothing worth logging changed (note-only edits stay quiet).
 */
export function taskEditLogText(before = {}, patch = {}, isAr = true) {
  const bits = [];
  if (patch.dueAt && patch.dueAt !== before.dueAt) {
    bits.push(isAr
      ? `الميعاد من ${plainDueText(before.dueAt, isAr)} لـ ${plainDueText(patch.dueAt, isAr)}`
      : `due date: ${plainDueText(before.dueAt, isAr)} → ${plainDueText(patch.dueAt, isAr)}`);
  }
  if (patch.title && patch.title !== before.title) bits.push(isAr ? `العنوان اتغيّر لـ «${patch.title}»` : `title → "${patch.title}"`);
  if (patch.priority && patch.priority !== before.priority) {
    const p = PRIORITIES.find((x) => x.id === patch.priority);
    bits.push(isAr ? `الأولوية بقت ${p?.ar || patch.priority}` : `priority → ${patch.priority}`);
  }
  if (!bits.length) return '';
  return isAr ? `تعديل مهمة «${before.title || ''}»: ${bits.join('، ')}` : `Task edited (${before.title || ''}): ${bits.join(', ')}`;
}

/** What a delete removes, for the client's own activity log — a deleted task leaves a trace there even though the task document itself is gone */
export function taskDeleteLogText(task = {}, now = Date.now(), isAr = true) {
  const late = daysLate(task, now);
  return isAr
    ? `حذف مهمة: ${task.title || ''}${late > 0 ? ` (كانت متأخرة ${late} يوم)` : ''}`
    : `Task deleted: ${task.title || ''}${late > 0 ? ` (${late}d late)` : ''}`;
}

/**
 * Instead of a hard delete: a task that is overdue (or already done) when someone tries to remove it is kept as a
 * closed record instead of disappearing without a trace — `doneBy` says it was archived, not actually finished, and
 * the note keeps how late it was. A task that is not yet late can still be hard-deleted as before.
 */
export function archiveTaskPatch(task = {}, me = {}, now = Date.now()) {
  const late = daysLate(task, now);
  const iso = new Date(now).toISOString();
  const tag = late > 0 ? ` (كانت متأخرة ${late} يوم)` : '';
  return {
    status: 'done',
    doneAt: iso,
    doneBy: `archived:${String(me?.uid || '')}`.slice(0, 128),
    note: `${task.note ? `${task.note}\n` : ''}[أُرشِفت بدل الحذف${tag}]`.slice(0, 1000),
    updatedAt: iso
  };
}
/** A task closed by archiveTaskPatch, not a real completion */
export const isArchivedDone = (t) => String(t?.doneBy || '').startsWith('archived:');

/** Reasons for «لسه ما نفذتهاش»: the task was not done, on purpose or not — said plainly instead of left blank */
export const DEFERRAL_REASONS = [
  { id: 'busy', ar: 'كنت مشغول' },
  { id: 'client_unavailable', ar: 'العميل مش متاح دلوقتي' },
  { id: 'cancelled', ar: 'المهمة مبقتش محتاجة' },
  { id: 'other', ar: 'سبب تاني' }
];
/** The task stays open, just pushed to tomorrow — a deferral is not a completion */
export const deferralDue = (task, now = Date.now()) => snoozed(task, 1, now);
/** The client's own activity log line for a deferral, with its reason */
export function deferralLogText(reasonId, isAr = true) {
  const r = DEFERRAL_REASONS.find((x) => x.id === reasonId);
  return isAr ? `لسه ما نُفّذتش: ${r?.ar || 'سبب غير محدد'} — اتأجلت المهمة لبكرة` : `Not done yet: ${r?.ar || 'no reason given'} — pushed to tomorrow`;
}


/** Tries a client gets before «غير متفاعل» is the next step (utils/stageGate MAX_ATTEMPTS) */
export const MAX_CALL_ATTEMPTS = 3;

/**
 * When to try again after a «لم يرد»: later the same day for the second try (the next morning when it is already
 * evening), the next morning for the third.
 */
export function nextAttemptDue(attemptNo, now = Date.now()) {
  const d = new Date(now);
  if (attemptNo <= 2 && d.getHours() < 17) {
    const at = new Date(now + 3 * 3600000);
    return `${dayKeyFrom(at.getTime())}T${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes() >= 30 ? 30 : 0).padStart(2, '0')}`;
  }
  return `${dayKeyFrom(now, 1)}T11:00`;
}

/**
 * The follow-up task a «لم يرد» creates: the next call, up to the third try. null once the tries are used up (the
 * client can then be moved to غير متفاعل). `attempts` = «لم يرد» so far, this one included.
 * [{ id, task }]: a fixed id, so a retry or a second device writes the same task.
 */
export function nextAttemptTask({ lead, attempts, me, now = Date.now() } = {}) {
  const next = Number(attempts) + 1;
  if (!lead?.id || !(attempts >= 1) || next > MAX_CALL_ATTEMPTS) return null;
  const who = lead.name ? ` — ${String(lead.name).split(' ').slice(0, 2).join(' ')}` : '';
  const task = buildTask({ title: `محاولة اتصال ${next} من ${MAX_CALL_ATTEMPTS}${who}`, dueAt: nextAttemptDue(next, now), priority: 'high', kind: 'call', lead, me, now });
  return task ? { id: `retry-${lead.id}-${next}`, task } : null;
}

// ── Giving tasks to colleagues, and following them ────────────────────────────

/** A task one person made for another (a manager's «كلّف زميلك بمهمة») */
export const isDelegated = (t) => Boolean(t?.createdBy) && t.createdBy !== t.assigneeUid;

/** The tasks this person gave to colleagues, open ones and done ones */
export const assignedByMe = (tasks = [], uid) => (uid ? tasks.filter((t) => isDelegated(t) && t.createdBy === uid) : []);

/** Open tasks someone gave to this person that they have not opened yet */
export const newAssignmentsFor = (tasks = [], uid) => (uid
  ? tasks.filter((t) => t.status !== 'done' && t.assigneeUid === uid && isDelegated(t) && !t.seenAt)
  : []);

/** The patch that says the assignee has seen the task (the assigner reads it as «اتشافت») */
export const seenPatch = (now = Date.now()) => ({ seenAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString() });

/** Open tasks this person gave to colleagues that are late: what the assigner has to chase */
export const delegatedLate = (tasks = [], uid, now = Date.now()) => assignedByMe(tasks, uid)
  .filter((t) => t.status !== 'done' && bucketOf(t, now) === 'overdue').length;

/**
 * One row per person who has tasks (or is on the team): how many are open, late, due today, done this week, and how
 * many were given by someone else and not opened yet. Most behind first; `members`: [{ uid, name }].
 */
export function workload(tasks = [], members = [], now = Date.now()) {
  const weekAgo = now - 7 * DAY;
  const byUid = new Map();
  const row = (uid, name) => {
    if (!byUid.has(uid)) byUid.set(uid, { uid, name: name || '', open: 0, overdue: 0, today: 0, doneWeek: 0, unseen: 0 });
    const r = byUid.get(uid);
    if (name && !r.name) r.name = name;
    return r;
  };
  for (const m of members) if (m?.uid) row(m.uid, m.name || m.email || '');
  for (const t of tasks) {
    if (!t?.assigneeUid) continue;
    const r = row(t.assigneeUid, t.assigneeName);
    if (t.status === 'done') {
      if (Date.parse(t.doneAt || '') >= weekAgo) r.doneWeek += 1;
      continue;
    }
    r.open += 1;
    const b = bucketOf(t, now);
    if (b === 'overdue') r.overdue += 1;
    else if (b === 'today') r.today += 1;
    if (isDelegated(t) && !t.seenAt) r.unseen += 1;
  }
  return [...byUid.values()]
    .filter((r) => r.open > 0 || r.doneWeek > 0)
    .sort((a, b) => b.overdue - a.overdue || b.open - a.open || String(a.name).localeCompare(String(b.name)));
}

/** The push the assignee gets when a colleague gives them a task */
export function assignmentPayload(task) {
  const who = String(task.createdByName || '').trim() || 'زميلك';
  const day = String(task.dueAt || '').slice(0, 10);
  const time = String(task.dueAt || '').length > 10 ? String(task.dueAt).slice(11, 16) : '';
  return {
    title: `كلّفك ${who} بمهمة`.slice(0, 120),
    body: [task.title, task.leadName, [day, time].filter(Boolean).join(' ')].filter(Boolean).join(' · '),
    url: '/crm?tab=tasks',
    tag: `assigned-${task.id}`
  };
}

/** The few tasks to do first: everything late (oldest first), then today's by urgency */
export function focusTasks(tasks = [], now = Date.now(), limit = 3) {
  const g = groupTasks(tasks, now);
  return [...g.overdue, ...g.today].slice(0, limit);
}

/** Tasks this person finished in the last 7 days (no uid: the whole list) */
export function doneThisWeek(tasks = [], uid, now = Date.now()) {
  const from = now - 7 * DAY;
  let n = 0;
  for (const t of tasks) {
    if (t.status !== 'done' || (uid && t.assigneeUid !== uid)) continue;
    const at = Date.parse(t.doneAt || '');
    if (Number.isFinite(at) && at >= from && at <= now) n += 1;
  }
  return n;
}

// =============================================================
//  Stage Playbook Task Templates (قوالب المهام التلقائية لمراحل الصفقات)
// =============================================================
export const STAGE_TASK_PLAYBOOKS = {
  site_visit: [
    {
      titleSuffix: 'تأكيد موعد المعاينة وإرسال اللوكيشن للعميل',
      kind: 'whatsapp',
      priority: 'high',
      dueOffsetHours: 4,
      note: 'تأكيد الحضور وإرسال إحداثيات Google Maps للموقع والتنبيه على المستشار المرافق.'
    },
    {
      titleSuffix: 'تجهيز ملف فحص العقار وسند الملكية والبروشور',
      kind: 'docs',
      priority: 'normal',
      dueOffsetHours: 8,
      note: 'طباعة أو تجهيز ملف الوحدة القانوني وصور المعاينة ونموذج 10 للتصالح.'
    },
    {
      titleSuffix: 'استيفاء استمارة الفحص الميداني والتثمين المعتمد',
      kind: 'visit',
      priority: 'high',
      dueOffsetHours: 24,
      note: 'تثبيت الـ GPS وفحص المرافق (عدادات، غاز، مصعد) واعتماد تقرير الفحص الميداني.'
    },
    {
      titleSuffix: 'متابعة ما بعد المعاينة وتقييم عرض الشراء',
      kind: 'call',
      priority: 'normal',
      dueOffsetHours: 48,
      note: 'استطلاع رأي العميل حول الوحدة وسرعة تقديم عرض مالي للمالك قبل مرور 48 ساعة.'
    }
  ],
  negotiating: [
    {
      titleSuffix: 'إعداد مذكرة عرض الشراء والتفاوض مع المالك',
      kind: 'meeting',
      priority: 'high',
      dueOffsetHours: 12,
      note: 'تحديد هامش السعر وطريقة السداد (كاش/أقساط) والاتفاق على موعد جلسة التفاوض.'
    },
    {
      titleSuffix: 'مراجعة الموقف القانوني والتصالح والتوكيلات الرسمية',
      kind: 'docs',
      priority: 'high',
      dueOffsetHours: 24,
      note: 'فحص أصول المستندات في الشهر العقاري أو جهاز المدينة والتأكد من خلو الذمة المالية.'
    }
  ],
  contacted: [
    {
      titleSuffix: 'إرسال 3 عروض عقارية مطابقة لمواصفات وميزانية العميل',
      kind: 'whatsapp',
      priority: 'normal',
      dueOffsetHours: 4,
      note: 'ترشيح وحدات مفحوصة ومطابقة لطلب العميل وحثه على حجز موعد معاينة ميدانية.'
    },
    {
      titleSuffix: 'متابعة تفاعل العميل مع العروض المرشحة',
      kind: 'call',
      priority: 'normal',
      dueOffsetHours: 24,
      note: 'استيضاح أي تعديل في المواصفات وتحديد موعد أقرب جولة ميدانية.'
    }
  ]
};

/**
 * Generates an array of ready-to-save task objects for a stage transition
 */
export function generatePlaybookTasksForStage(lead = {}, targetStage = '', actor = {}, now = Date.now()) {
  const templates = STAGE_TASK_PLAYBOOKS[targetStage];
  if (!Array.isArray(templates) || templates.length === 0) return [];

  const leadName = String(lead.name || 'العميل').trim();
  if (!actor?.uid) return []; // the database takes a task only from the signed-in person who makes it
  // Whoever has the client does the work, when the person moving the stage may give tasks to others
  const mayAssign = actor.role === 'super_admin' || canAssignTasks(actor.perms || []);
  const assignee = mayAssign && lead.ownerUid ? { uid: lead.ownerUid, name: lead.ownerName || '' } : actor;

  return templates.map((tmpl) => {
    const dueTime = new Date(now + tmpl.dueOffsetHours * 3600 * 1000);
    const dueAt = `${localDayKey(dueTime)}T${String(dueTime.getHours()).padStart(2, '0')}:${String(dueTime.getMinutes()).padStart(2, '0')}`; // local time, as every task's hour is read
    return buildTask({
      title: `[${leadName}] ${tmpl.titleSuffix}`,
      note: tmpl.note,
      dueAt,
      priority: tmpl.priority,
      kind: tmpl.kind,
      lead,
      assignee,
      me: actor,
      now
    });
  }).filter(Boolean);
}

// =============================================================
//  SLA Escalation Engine (محرك كشف وتصعيد المهام المتأخرة الحساسة)
// =============================================================
export function checkSlaEscalations(tasks = [], leads = [], now = Date.now()) {
  const leadsById = new Map((leads || []).map((l) => [String(l.id), l]));
  const escalatedTasks = [];
  const assigneeOverdueCount = new Map();

  for (const t of tasks) {
    if (!t || t.status === 'done' || !t.dueAt) continue;
    const l = t.leadId ? leadsById.get(String(t.leadId)) : null;
    const dealVal = Number(l?.dealValue || l?.budget || l?.details?.askingPrice || 0);
    const isBigDeal = dealVal >= 5_000_000;
    const dueMs = Date.parse(t.dueAt);
    if (!Number.isFinite(dueMs) || dueMs >= now) continue;

    const overdueHours = Math.round((now - dueMs) / (3600 * 1000));
    let severity = null;
    let reason = '';

    // Critical: High priority overdue >= 24h OR Big Deal (>= 5M) overdue >= 12h
    if (isBigDeal && overdueHours >= 12) {
      severity = 'critical';
      reason = `مهمة لصفقة كبرى (${(dealVal / 1e6).toFixed(1)} مليون) متأخرة ${overdueHours} ساعة`;
    } else if (t.priority === 'high' && overdueHours >= 24) {
      severity = 'critical';
      reason = `مهمة عاجلة متأخرة لأكثر من 24 ساعة (${overdueHours} ساعة)`;
    } else if (overdueHours >= 48) {
      severity = 'warning';
      reason = `مهمة عادية متأخرة لأكثر من يومين (${overdueHours} ساعة)`;
    }

    if (severity) {
      escalatedTasks.push({
        ...t,
        severity,
        overdueHours,
        escalationReason: reason,
        dealValue: dealVal,
        isBigDeal
      });

      const uid = t.assigneeUid || 'unassigned';
      assigneeOverdueCount.set(uid, (assigneeOverdueCount.get(uid) || 0) + (severity === 'critical' ? 2 : 1));
    }
  }

  // Assignees with score >= 3 are SLA-locked (prevent new lead distribution)
  const lockedAssignees = new Set();
  for (const [uid, score] of assigneeOverdueCount.entries()) {
    if (score >= 3 && uid !== 'unassigned' && uid !== 'system') {
      lockedAssignees.add(uid);
    }
  }

  return {
    escalatedTasks: escalatedTasks.sort((a, b) => (b.severity === 'critical' ? 1 : 0) - (a.severity === 'critical' ? 1 : 0) || b.overdueHours - a.overdueHours),
    criticalCount: escalatedTasks.filter((t) => t.severity === 'critical').length,
    warningCount: escalatedTasks.filter((t) => t.severity === 'warning').length,
    lockedAssignees,
    isSlaBreached: escalatedTasks.some((t) => t.severity === 'critical')
  };
}

/**
 * The manager push when a task crosses into "critical": buyer and owner tasks counted separately, never mixed
 * (the standing «افصل بين عميل الشراء و المالك» rule). `leadsById`: Map(leadId -> lead), to tell which side a
 * task is on. null when nothing critical is open.
 */
export function slaEscalationPayload(escalatedTasks = [], leadsById = new Map()) {
  const critical = escalatedTasks.filter((t) => t.severity === 'critical');
  if (!critical.length) return null;
  const sellerCount = critical.filter((t) => isSellerLead(leadsById.get(String(t.leadId)) || {})).length;
  const buyerCount = critical.length - sellerCount;
  const parts = [];
  if (buyerCount) parts.push(`${buyerCount} مهمة شراء`);
  if (sellerCount) parts.push(`${sellerCount} مهمة بيع`);
  const top = critical.slice(0, 2).map((t) => t.title).filter(Boolean).join('، ');
  return {
    title: `${critical.length} مهمة حرجة متأخرة محتاجة قرارك`,
    body: `${parts.join(' و')}${top ? ` — ${top}` : ''}`,
    url: '/crm?tab=tasks&sla=1',
    tag: 'sla-critical'
  };
}

/**
 * Merge the open-tasks and recently-done-tasks streams into a single deduplicated array.
 * If the same task id appears in both during a transition, the copy with the newer updatedAt wins.
 */
export function mergeTaskLists(openTasks = [], doneTasks = []) {
  const byId = new Map();
  const put = (t) => {
    if (!t?.id) return;
    const prev = byId.get(String(t.id));
    if (!prev || String(t.updatedAt || '') >= String(prev.updatedAt || '')) {
      byId.set(String(t.id), t);
    }
  };
  for (const t of openTasks || []) put(t);
  for (const t of doneTasks || []) put(t);
  return Array.from(byId.values());
}
