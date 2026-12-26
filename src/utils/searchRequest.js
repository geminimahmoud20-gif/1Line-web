// =============================================================
//  «طلب بحث»: when the listings don't cover what a client wants, a colleague is asked to find some within a
//  week. The request is kept on the client (searchRequest), reaches the colleague as an @mention on the
//  client's notes, and leaves a follow-up task with whoever opened it. It used to be a flag on the client that
//  nobody was told about. Pure: tests/unit/search-request.test.mjs.
// =============================================================
import { kindOf } from './buyerMatch.js';
import { requestAreaText } from './buyerRequest.js';
import { buildNote } from './teamNotes.js';
import { buildTask } from './tasks.js';
import { localDayKey, parseMoney } from './crmLeadViews.js';
import { isManagerRole } from './stageGate.js';

export const SEARCH_DAYS = 7;
const DAY = 86_400_000;
const fmt = (n) => `${Math.round(n).toLocaleString('en-US')} ج.م`;

/** What the client wants in one line (never his phone) */
export function requestLine(request, areas = []) {
  const a = request.answers;
  const pay = a.payment === 'cash' || !(parseMoney(a.down) || parseMoney(a.monthly))
    ? (parseMoney(a.budget) ? `${a.payment === 'cash' ? 'كاش' : 'تقسيط بإجمالي'} لحد ${fmt(parseMoney(a.budget))}` : '')
    : [parseMoney(a.down) ? `مقدم ${fmt(parseMoney(a.down))}` : '', parseMoney(a.monthly) ? `قسط ${fmt(parseMoney(a.monthly))} شهرياً` : ''].filter(Boolean).join(' و');
  return [
    a.kind ? kindOf(a.kind).ar : 'عقار',
    `المنطقة: ${a.areas?.length || a.anyArea ? requestAreaText(request, areas) : 'لسه مش محددة'}`,
    pay,
    parseMoney(a.minSize) ? `من ${parseMoney(a.minSize)} م²` : ''
  ].filter(Boolean).join(' · ');
}

/** Who can be asked to search, the listings manager first, then the managers, then everyone else */
export function searchersOf(people = [], selfUid = '') {
  const rank = (p) => (p.role === 'property_manager' ? 0 : isManagerRole(p.role) ? 1 : 2);
  return people.filter((p) => p?.uid && p.name && p.uid !== selfUid)
    .sort((x, y) => rank(x) - rank(y) || String(x.name).localeCompare(String(y.name), 'ar'));
}

/**
 * Where a client's search stands. `sent`: a colleague was told (requests from before this had nobody).
 * { open, sent, late, to, daysLeft }
 */
export function searchState(lead = {}, now = Date.now()) {
  const r = lead.searchRequest || null;
  const open = Boolean(lead.hasOpenSearchRequest || (r && r.status !== 'closed')) && r?.status !== 'closed';
  const deadline = Date.parse(r?.deadline || '');
  const daysLeft = Number.isFinite(deadline) ? Math.ceil((deadline - now) / DAY) : null;
  return { open, sent: Boolean(open && r?.sentTo?.uid), to: r?.sentTo?.name || '', late: open && daysLeft !== null && daysLeft <= 0, daysLeft };
}

/** Everything opening a search writes: the client's patch, the colleague's note + mention, the opener's task */
export function buildSearch({ lead, request, areas = [], found = 0, to, me, now = Date.now() }) {
  const opened = new Date(now).toISOString();
  const deadline = new Date(now + SEARCH_DAYS * DAY).toISOString();
  const day = localDayKey(new Date(now + SEARCH_DAYS * DAY));
  const line = requestLine(request, areas);
  const taskId = `search-${lead.id}-${localDayKey(new Date(now))}`;
  const { note, mentions } = buildNote({
    entityType: 'lead', entityId: lead.id, entityName: lead.name,
    text: `@${to.name} طلب بحث للعميل ${lead.name || ''}: ${line}. المناسب عندنا دلوقتي: ${found}. مطلوب عقارات قبل ${day}.`,
    author: me, people: [to], now: new Date(now)
  });
  const task = buildTask({ title: `تابع طلب البحث مع ${to.name}`, note: line, dueAt: day, priority: 'normal', kind: 'other', lead, me, now });
  const searchRequest = {
    status: 'open', openedAt: opened, deadline, openedBy: me.uid, taskId,
    sentTo: { uid: to.uid, name: String(to.name).slice(0, 80) }, wanted: line, matchedInventoryCount: found
  };
  return { note, mentions, taskId, task, patch: { hasOpenSearchRequest: true, searchRequest, searchRequestOpenedAt: opened, lastActivityAt: opened } };
}

export const closeSearchPatch = (lead, me, now = Date.now()) => {
  const at = new Date(now).toISOString();
  return { hasOpenSearchRequest: false, searchRequest: { ...(lead.searchRequest || {}), status: 'closed', closedAt: at, closedBy: String(me?.uid || '') }, lastActivityAt: at };
};
