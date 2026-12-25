// A client's activity log and stage history are lists saved whole. Changes made without internet add their own lines
// instead (services/leads.js updateLeadField), which land at the end of the list. tests/unit/lead-history-merge.test.mjs
const keyOf = (v) => (v && typeof v === 'object' && !Array.isArray(v)
  ? `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${k}:${keyOf(v[k])}`).join()}}`
  : JSON.stringify(v));
/** Equal by content, whatever the order of the keys */
export const sameValue = (a, b) => a === b || keyOf(a) === keyOf(b);

const FULL = 40; // the shorter of the two lists' caps (utils/stageHistory; the activity log holds 100)

/** The lines `next` adds to `saved`; null when there is nothing to add or `next` is not simply `saved` plus new lines */
export function addedEntries(saved, next) {
  if (!Array.isArray(next) || !next.length) return null;
  const old = new Set((Array.isArray(saved) ? saved : []).map(keyOf));
  const added = next.filter((e) => !old.has(keyOf(e)));
  const kept = next.length - added.length;
  // Lines are missing: removed or edited on purpose, unless the list is full and the new line pushed the oldest out
  if (kept < old.size && !(next.length === old.size && next.length >= FULL)) return null;
  return added.length ? added : null;
}

/** A client's log newest first, ready for `[line, ...logsOf(lead)].slice(0, 100)`: stored lines may sit in any order */
export const logsOf = (lead) => (Array.isArray(lead?.activityLogs) ? newestFirst({ activityLogs: lead.activityLogs }).activityLogs : []);

const time = (e) => Date.parse(e?.timestamp || '');
/** The log newest first and the stages oldest first, as every screen expects them */
export function newestFirst(lead) {
  const logs = lead.activityLogs;
  const stages = lead.stageHistory;
  const fixLogs = Array.isArray(logs) && logs.some((e, i) => i > 0 && time(e) > time(logs[i - 1]));
  const fixStages = Array.isArray(stages) && stages.some((e, i) => i > 0 && Date.parse(e?.at) < Date.parse(stages[i - 1]?.at));
  if (!fixLogs && !fixStages) return lead;
  return {
    ...lead,
    ...(fixLogs ? { activityLogs: [...logs].sort((a, b) => (time(b) || 0) - (time(a) || 0)) } : {}),
    ...(fixStages ? { stageHistory: [...stages].sort((a, b) => (Date.parse(a?.at) || 0) - (Date.parse(b?.at) || 0)) } : {})
  };
}
