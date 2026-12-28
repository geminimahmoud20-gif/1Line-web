// =============================================================
//  What each salesperson actually did in a period, counted the same way everywhere (the team report,
//  a salesperson's own card and the year plan).
//   - an attempt is a logged result (ردّ / لم يرد …), credited to whoever logged it
//   - «لم يرد» tapped again within ten minutes is one attempt
//   - a task called off, or closed by the system, is nobody's work
//   - deals and commission belong to the client's owner, on the day the deal closed
//  Pure: tests/unit/activity-stats.test.mjs
// =============================================================
import { toMs, leadCreatedMs, isSignupOnly } from './crmLeadViews.js';
import { OUTCOME_OF_CALL, SAME_TRY_MS } from './stageGate.js';
import { outcomeMs } from './stageHistory.js';
import { leadCommission } from './commission.js';
import { dayOf, inRange, eachDay, addDays } from './reportPeriods.js';
import { bucketOf, isArchivedDone } from './tasks.js';

const NOT_AN_ATTEMPT = new Set(['viewing_done', 'closed_reason']);
const NOT_ANSWERED = new Set(['no_answer', 'wrong_number']);

/** Every logged result across the files, once each, oldest first: [{ lead, id, at, by, via }] */
export function activityEvents(leads = []) {
  const seen = new Set();
  const out = [];
  for (const lead of leads) {
    if (!lead) continue;
    const calls = new Map((Array.isArray(lead.callOutcomes) ? lead.callOutcomes : []).map((c) => [`${OUTCOME_OF_CALL[c?.o]}@${toMs(c?.at)}`, c]));
    const own = (Array.isArray(lead.outcomes) ? lead.outcomes : []).map((e) => {
      const key = `${e?.id}@${toMs(e?.at)}`;
      const twin = calls.get(key);
      calls.delete(key); // the call prompt saves the same answer twice: it is one call
      return { lead, id: e?.id, at: toMs(e?.at), by: e?.by || twin?.by || '', via: e?.via || (twin ? 'call' : '') };
    });
    const rest = [...calls.values()].map((c) => ({ lead, id: OUTCOME_OF_CALL[c.o], at: toMs(c.at), by: c.by || '', via: 'call' }));
    for (const e of [...own, ...rest]) {
      if (!e.id || !e.at) continue;
      // Two copies of one client (merged files) carry the same history
      const key = `${e.by}|${e.id}|${e.at}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(e);
    }
  }
  out.sort((a, b) => a.at - b.at);
  const lastTry = new Map();
  return out.filter((e) => {
    const k = `${e.by}|${e.lead.id}`;
    const prev = lastTry.get(k);
    lastTry.set(k, e);
    return !(e.id === 'no_answer' && prev?.id === 'no_answer' && e.at - prev.at <= SAME_TRY_MS);
  });
}

export const ACTIVITY_METRICS = ['contacts', 'calls', 'whatsapp', 'answered', 'viewingsSet', 'viewings', 'offers', 'tasksDone', 'tasksLate', 'newClients', 'deals', 'commission'];
const emptyRow = (uid, name, role = '') => ({ uid, name, role, ...Object.fromEntries(ACTIVITY_METRICS.map((m) => [m, 0])), lists: {} });

/** Days the office works (all but Friday) from the start of the range to its end or today, whichever is first */
export function workDays(range, now = Date.now(), { finished = false } = {}) {
  const today = dayOf(now);
  const last = finished ? addDays(today, -1) : today;
  const to = range.to < last ? range.to : last;
  if (range.from > to) return 0;
  return eachDay(range.from, to).filter((d) => new Date(`${d}T12:00:00Z`).getUTCDay() !== 5).length;
}

/**
 * { people: [row], total: row }. A row has one number per ACTIVITY_METRICS, `answerRate` (null with no attempt)
 * and `lists[metric]`: the clients behind a number. Work with no recorded person is in the total only.
 */
export function teamActivity({ leads = [], tasks = [], members = [], range, now = Date.now() } = {}) {
  const rows = new Map(members.filter((m) => m?.uid).map((m) => [m.uid, emptyRow(m.uid, m.name || m.email || '', m.role || '')]));
  const total = emptyRow('', '');
  const rowOf = (uid, name) => {
    if (!uid) return null;
    if (!rows.has(uid)) rows.set(uid, emptyRow(uid, name || ''));
    const r = rows.get(uid);
    if (!r.name && name) r.name = name;
    return r;
  };
  const add = (uid, name, metric, lead, n = 1) => {
    for (const r of [rowOf(uid, name), total]) {
      if (!r) continue;
      r[metric] += n;
      if (lead) (r.lists[metric] ||= new Map()).set(String(lead.id), lead);
    }
  };
  const byId = new Map(leads.filter(Boolean).map((l) => [String(l.id), l]));

  for (const e of activityEvents(leads)) {
    if (!inRange(e.at, range)) continue;
    if (e.id === 'viewing_done') add(e.by, '', 'viewings', e.lead);
    if (e.id === 'viewing_set') add(e.by, '', 'viewingsSet', e.lead);
    if (e.id === 'offer') add(e.by, '', 'offers', e.lead);
    if (NOT_AN_ATTEMPT.has(e.id)) continue;
    add(e.by, '', 'contacts', e.lead);
    if (e.via === 'call') add(e.by, '', 'calls', e.lead);
    if (e.via === 'whatsapp') add(e.by, '', 'whatsapp', e.lead);
    if (!NOT_ANSWERED.has(e.id)) add(e.by, '', 'answered', e.lead);
  }
  for (const t of tasks) {
    if (!t) continue;
    const lead = t.leadId ? byId.get(String(t.leadId)) : null;
    if (t.status === 'done') {
      // closed by the system, or archived instead of deleted: not work anyone did
      if (t.doneBy !== 'auto' && !isArchivedDone(t) && inRange(toMs(t.doneAt), range)) add(t.doneBy || t.assigneeUid, t.doneBy && t.doneBy !== t.assigneeUid ? '' : t.assigneeName, 'tasksDone', lead);
    } else if (bucketOf(t, now) === 'overdue') add(t.assigneeUid, t.assigneeName, 'tasksLate', lead);
  }
  for (const l of leads) {
    if (!l || l.isArchived) continue;
    const name = l.ownerName || '';
    if (!isSignupOnly(l) && inRange(leadCreatedMs(l), range)) add(l.ownerUid, name, 'newClients', l);
    if (l.status === 'closed' && inRange(outcomeMs(l, 'closed'), range)) {
      add(l.ownerUid, name, 'deals', l);
      add(l.ownerUid, name, 'commission', l, leadCommission(l).gross);
    }
  }
  const finish = (r) => ({
    ...r,
    answerRate: r.contacts ? Math.round((r.answered / r.contacts) * 100) : null,
    lists: Object.fromEntries(Object.entries(r.lists).map(([k, v]) => [k, [...v.values()]]))
  });
  return { people: [...rows.values()].map(finish).sort((a, b) => b.deals - a.deals || b.contacts - a.contacts), total: finish(total) };
}

/** Fewest attempts before anything is said about how someone is doing */
export const MIN_ATTEMPTS = 10;

/** Whose attempts are counted against the daily target: salespeople (and anyone whose role is not known) */
export const hasContactTarget = (role) => !role || /agent|^sales$/.test(role);

/** The weakest step of one person's work, in words, or null with too little to judge. `target`: attempts expected by the end of yesterday */
export function verdictOf(row, team, target = 0) {
  if (target > 0 && row.contacts < target * 0.7) return { tone: 'bad', ar: 'التواصل أقل من المطلوب', en: 'Below the contact target' };
  if (row.contacts < MIN_ATTEMPTS) return null;
  if (row.answerRate < (team.answerRate ?? 0) - 15) return { tone: 'warn', ar: 'نسبة الرد أقل من الفريق: جرّب أوقات تانية', en: 'Answer rate below the team' };
  if (row.answered >= MIN_ATTEMPTS && team.answered && row.viewings / row.answered < (team.viewings / team.answered) / 2) return { tone: 'warn', ar: 'الردود مش بتتحول لمعاينات', en: 'Answers are not turning into viewings' };
  if (row.viewings >= 5 && row.deals === 0) return { tone: 'warn', ar: 'معاينات من غير صفقات', en: 'Viewings without deals' };
  return { tone: 'good', ar: 'ماشي كويس', en: 'On track' };
}
