// =============================================================
//  «الرد في الميعاد» in one place, so every report, the dashboard and the WhatsApp reports say the same number.
//  Looked at per client who arrived: did he get his first reply within the promise (15 minutes for an ad client,
//  2 hours for the rest, crmLeadViews responseSlaMs)? A client still waiting past the promise counts as late: leaving
//  him out made a team that ignored most of its clients look perfect. Only office hours count (utils/officeTime):
//  a reply to someone who wrote at night, before the office opens, took no time. Pure: tests/unit/reply-stats.test.mjs
// =============================================================
import { leadCreatedMs, toMs, isReplyLate, responseSlaMs } from './crmLeadViews.js';
import { officeElapsedMs } from './officeTime.js';

/** Fewer clients than this behind a percentage and it says nothing (the screens mark it «بيانات قليلة») */
export const MIN_RATE_SAMPLE = 5;

export const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/** The middle value, 0 when there is none */
export const median = (nums) => {
  const v = nums.filter((n) => n >= 0).sort((a, b) => a - b);
  if (!v.length) return 0;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : Math.round((v[m - 1] + v[m]) / 2);
};

// At least 1: a reply before the office opened is the fastest there is, and 0 would read as «no replies»
const replyMsOf = (from, to) => Math.max(1, officeElapsedMs(from, to));

/**
 * { state, ms }: 'in_time' or 'late' (replied, after `ms` of office time), 'waiting_late' (nobody yet, past the promise),
 * 'not_due' (nobody yet, still within it) or 'unknown' (someone dealt with him but when is not recorded, or the
 * recorded time is before he was added). Unknown ones are left out of the percentage rather than guessed.
 */
export function replyState(lead, now = Date.now()) {
  const created = leadCreatedMs(lead);
  if (!created) return { state: 'unknown', ms: -1 };
  const limit = responseSlaMs(lead);
  const first = toMs(lead.firstContactedAt);
  if (first) {
    if (first < created) return { state: 'unknown', ms: -1 };
    const ms = replyMsOf(created, first);
    return { state: ms <= limit ? 'in_time' : 'late', ms };
  }
  // Older client with only the LAST contact saved: the first was no later than that, so early is certain and late is not
  const last = toMs(lead.lastContactedAt);
  if (last) {
    const ms = replyMsOf(created, last);
    return last >= created && ms <= limit ? { state: 'in_time', ms } : { state: 'unknown', ms: -1 };
  }
  if (lead.isArchived || (lead.status && lead.status !== 'new')) return { state: 'unknown', ms: -1 };
  return { state: isReplyLate(lead, now) ? 'waiting_late' : 'not_due', ms: -1 };
}

export const isJudged = (state) => state === 'in_time' || state === 'late' || state === 'waiting_late';
export const isLateReply = (state) => state === 'late' || state === 'waiting_late';

/** The reply numbers of a list of clients: { judged, inTime, replied, waitingLate, unknown, inTimePct, medianReplyMs, replyMs } */
export function replyTally(leads = [], now = Date.now()) {
  const n = { in_time: 0, late: 0, waiting_late: 0, not_due: 0, unknown: 0 };
  const replyMs = [];
  for (const l of leads) {
    const { state, ms } = replyState(l, now);
    n[state] += 1;
    if (ms >= 0) replyMs.push(ms);
  }
  const judged = n.in_time + n.late + n.waiting_late;
  return {
    judged,
    inTime: n.in_time,
    replied: n.in_time + n.late,
    waitingLate: n.waiting_late,
    unknown: n.unknown,
    inTimePct: pct(n.in_time, judged),
    medianReplyMs: median(replyMs),
    replyMs
  };
}

/** «9 من 43», and «بيانات قليلة» when there are too few clients for the percentage to mean anything */
export function shareText(part, whole, isAr = true) {
  const share = isAr ? `${part} من ${whole}` : `${part} of ${whole}`;
  return whole < MIN_RATE_SAMPLE ? `${share} · ${isAr ? 'بيانات قليلة' : 'few data'}` : share;
}

/** «21% (9 من 43)», or «—» when there is nobody to judge */
export const rateText = (part, whole, isAr = true) => (whole > 0 ? `${pct(part, whole)}% (${shareText(part, whole, isAr)})` : '—');
