// =============================================================
//  Changes saved on this device that the server has not confirmed yet. Firestore keeps and sends the changes
//  themselves; this list is what the CRM can show («3 تعديلات مستنية»), and how a change the server refused hours
//  later is still reported, even after the page was closed (services/offlineSync.js checks it).
//  Kept in localStorage, erased on sign-out. tests/unit/sync-journal.test.mjs
// =============================================================
export const JOURNAL_KEY = 'oneline_sync_journal';
const MAX = 500;
/** Entries of this page: their own save promise reports the result, so they are not checked again */
export const PAGE_ID = Math.random().toString(36).slice(2, 10);

const listeners = new Set();
let cache = null;

const load = () => {
  try { const l = JSON.parse(localStorage.getItem(JOURNAL_KEY) || '[]'); return Array.isArray(l) ? l : []; } catch { return []; }
};
const emit = () => { cache = null; listeners.forEach((l) => l()); };
const save = (list) => {
  try {
    if (list.length) localStorage.setItem(JOURNAL_KEY, JSON.stringify(list.slice(-MAX)));
    else localStorage.removeItem(JOURNAL_KEY);
  } catch { /* storage full: the change itself is safe in Firestore's own queue */ }
  emit();
};

export const readJournal = () => { if (!cache) cache = load(); return cache; };
export const subscribeJournal = (l) => { listeners.add(l); return () => listeners.delete(l); };
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (!e.key || e.key === JOURNAL_KEY) emit(); });

const keep = (v) => (typeof v === 'string' && v.length <= 300) || typeof v === 'number' || typeof v === 'boolean';
/** The plain values of a write: enough to recognise it on the server, and to read what was lost */
export const plainFields = (data) => Object.fromEntries(Object.entries(data || {}).filter(([, v]) => keep(v)).slice(0, 40));

/** ops: [{ type: 'set' | 'update' | 'delete', path, data }] → the entry's id */
export function addEntry(ops, now = Date.now()) {
  const id = `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  save([...load(), { id, at: now, page: PAGE_ID, state: 'queued', ops: ops.map((o) => ({ type: o.type, path: o.path, f: plainFields(o.data) })) }]);
  return id;
}
export const removeEntries = (ids) => { const gone = new Set(ids); save(load().filter((e) => !gone.has(e.id))); };
export const rejectEntry = (id, code = '') => save(load().map((e) => (e.id === id ? { ...e, state: 'rejected', code } : e)));
export const clearJournal = () => save([]);

export const pendingCount = (list = readJournal()) => list.filter((e) => e.state === 'queued').length;

/**
 * Entries whose result nobody waited for (the page was closed): did the server take them? `docs`: path → its data,
 * null when it does not exist; a path that could not be read is left out and counts as saved.
 * A later change to the same field replaces an earlier one, so each field is checked only on its last entry.
 */
export function unsavedEntries(entries, docs) {
  const lastWriter = new Map(); // path → { field → entry id }, '' for the document itself
  for (const e of entries) for (const o of e.ops) {
    const m = lastWriter.get(o.path) || {};
    m[''] = e.id;
    for (const k of Object.keys(o.f || {})) m[k] = e.id;
    lastWriter.set(o.path, m);
  }
  return entries.filter((e) => e.ops.some((o) => {
    if (!docs.has(o.path)) return false;
    const now = docs.get(o.path);
    const writer = lastWriter.get(o.path);
    if (o.type === 'delete') return writer[''] === e.id && now !== null;
    if (now === null) return writer[''] === e.id;
    const mine = Object.entries(o.f || {}).filter(([k]) => writer[k] === e.id);
    // Someone may have edited a field or two since: only a write with most of its values missing was refused
    return mine.length > 0 && mine.filter(([k, v]) => now[k] === v).length * 2 < mine.length;
  }));
}

const KINDS = {
  leads: 'عميل', lead_contacts: 'رقم عميل', demands: 'طلب شراء', public_demands: 'طلب شراء على الموقع', request_contacts: 'رقم صاحب طلب',
  crm_tasks: 'مهمة', properties: 'عقار', projects: 'مشروع', property_private: 'بيانات مالك', property_meta: 'بيانات عقار', deals: 'صفقة',
  crm_notes: 'رسالة فريق', crm_mentions: 'منشن', chats: 'رسالة', remote_inspections: 'طلب معاينة', trade_ins: 'طلب استبدال'
};
/** What a person would call this change: «عميل: أحمد علي» */
export function entryLabel(entry) {
  const o = entry.ops[0] || {};
  const kind = KINDS[String(o.path || '').split('/')[0]] || 'تعديل';
  const f = Object.assign({}, ...entry.ops.map((x) => x.f || {}));
  const name = f.name || f.clientName || f.title_ar || f.title || f.leadName || '';
  return `${o.type === 'delete' ? 'حذف ' : ''}${kind}${name ? `: ${name}` : ''}${f.phone ? ` (${f.phone})` : ''}`;
}
/** Background bookkeeping (activity log) is sent like the rest but never shown as someone's lost work */
export const isQuiet = (entry) => entry.ops.every((o) => /^(audit_logs|staff_prefs|team_directory)\//.test(o.path));
