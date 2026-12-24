// =============================================================
//  How a request that comes from the public site is stored: always at the first stage, «عميل محتمل».
//  The database refuses any other stage from someone who is not on the team, and the whole CRM reads
//  «new» as "nobody has answered yet" (reply clock, escalation, auto-assign, daily report).
//  Shared by the browser (services/leads.js) and the server (api/_lead-core.js). Pure, tests/unit/visitor-lead.test.mjs.
// =============================================================
import { initialStageHistory } from './stageHistory.js';

const isIsoTime = (v) => typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v));

export function asVisitorLead(lead = {}, nowIso = new Date().toISOString()) {
  const since = isIsoTime(lead.timestamp) ? lead.timestamp : nowIso;
  return { ...lead, status: 'new', stageHistory: initialStageHistory(since) };
}
