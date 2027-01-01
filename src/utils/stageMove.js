// =============================================================
//  Moving a client to another stage from a list (the board, the clients table): which outcomes open the stage, and
//  a save that can really be taken back. Pure apart from the functions passed in: tests/unit/stage-move.test.mjs
//  The lock itself is utils/stageGate. Nothing here logs an outcome by itself: a person says what happened.
// =============================================================
import { same } from './leadSave.js';
import { checkStageChange, stageRule, outcomePatchFor } from './stageGate.js';

/** The outcomes a person may pick from so the client can enter `to`, the stage's own one first */
export function outcomeChoices(lead, to) {
  if ((lead?.status || 'new') === 'inactive') return ['reached', 'interested'];
  const rule = stageRule(to);
  return Array.isArray(rule?.entry) ? rule.entry : (rule?.outcomes || []);
}

/** '' when the stage is open, otherwise what stops it: 'outcome' | 'manager' | 'value' | 'reason', with its message */
export function moveBlock(lead, to, { isManager = false, fields = {} } = {}) {
  const gate = checkStageChange(lead, { ...fields, status: to }, { isManager });
  return gate.ok ? { code: '', message: '' } : { code: gate.code, message: gate.message };
}

/** A stage requirement the person has just filled in says what happened by itself */
export const OUTCOME_OF_DELIVERABLE = {
  site_visit_report: 'viewing_done',
  gate2_and_written_offer: 'offer',
  gate3_and_executed_price: 'agreed',
  seller_executed_price: 'agreed'
};

/** The outcome's fields without its own history line: the move writes one line for both */
export function outcomeFields(lead, entry) {
  const patch = outcomePatchFor(lead, entry);
  if (!patch) return {};
  const { activityLogs, ...fields } = patch;
  return { ...fields, _logAction: activityLogs[0].action };
}

const arr = (v) => (Array.isArray(v) ? v : []);
const SCALARS = ['lastOutcome', 'lastOutcomeAt', 'outcomeAttempts', 'lastContactedAt', 'firstContactedAt'];
const STAGE_FIELDS = ['statusUpdatedAt', 'lastActivityAt', 'latestHandoffTask', 'lostReason', 'lostNote', 'lostAt', 'closedAt'];
const HANDLED = new Set([...SCALARS, ...STAGE_FIELDS, 'status', 'outcomes', 'stageHistory', '_logAction']);
const old = (lead, keys) => Object.fromEntries(keys.map((k) => [k, lead?.[k] ?? null]));

/**
 * What puts the client back as it was: [first, second]. `before` is the client before the move, `now` its latest
 * copy, `entry` the outcome the move logged (if any). An outcome a colleague logged meanwhile stays.
 * The server refuses a salesperson's stage change on a client with no outcome left, so when none is left the stage
 * goes back first and the outcome after it (second). `written` is what the move saved: a report, an offer or a price
 * filled in for it goes back too, unless someone changed it since.
 */
export function undoPatches(before, now, entry = null, written = {}) {
  const to = now?.status;
  const history = arr(now?.stageHistory);
  const mine = Object.keys(written).filter((k) => !HANDLED.has(k) && same(now?.[k], written[k]));
  const back = {
    ...old(before, mine),
    status: before?.status || 'new',
    ...old(before, STAGE_FIELDS),
    ...(history.length ? { stageHistory: history[history.length - 1]?.s === to ? history.slice(0, -1) : history } : {})
  };
  const rest = arr(now?.outcomes).filter((e) => !(entry && e?.id === entry.id && e?.at === entry.at));
  const someoneElse = rest.length > arr(before?.outcomes).length;
  const facts = { ...(entry ? { outcomes: rest } : {}), ...(someoneElse ? {} : old(before, SCALARS)) };
  if (entry && !rest.length && !arr(now?.callOutcomes).length) return [back, { ...facts, lastActivityAt: back.lastActivityAt }];
  return [{ ...back, ...facts }, null];
}

/**
 * Saves the move, then creates the stage's tasks. null when it was refused (nothing was written), otherwise
 * { undo }, which puts the client back and removes the tasks this move created ('moved' = the client has moved again).
 */
export async function saveStageMove({ lead, before = lead, updates, entry = null, tasks = [], onUpdateLead, latest, addTask, removeTask }) {
  if ((await onUpdateLead(lead.id, updates, before.version)) === false) return null;
  const made = tasks.filter(Boolean).map((t) => Promise.resolve(addTask(t)).catch(() => null));
  const undo = async () => {
    const now = latest?.(lead.id) || { ...lead, ...updates };
    if (now.status !== updates.status) return 'moved'; // moved again since: taking back this older move would mix the two
    const [first, second] = undoPatches(before, now, entry, updates);
    if ((await onUpdateLead(lead.id, { ...first, _undo: true }, null)) === false) return false;
    if (second) await onUpdateLead(lead.id, { ...second, _undo: true }, null);
    const ids = (await Promise.all(made)).filter(Boolean);
    await Promise.all(ids.map((id) => removeTask(id)));
    return true;
  };
  return { undo };
}
