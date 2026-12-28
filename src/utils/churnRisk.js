// =============================================================
//  "Will this client slip away?" — built on signals the CRM already keeps (leadScore's own negative reasons,
//  isStale, whether a next-step task is open), not a second scoring system invented from scratch.
//  A closed/lost/archived lead carries no risk (it already ended), and neither does a brand-new, not-yet-contacted
//  one — that gap is already the "طلب من غير موظف مسؤول"/"بدون رد" alerts, not churn.
// =============================================================
import { isOpenLead, isStale, leadCreatedMs, leadScore } from './crmLeadViews.js';

export const CHURN_RISK_HIGH = 60;
export const CHURN_RISK_MEDIUM = 30;
const DAY_MS = 24 * 3600 * 1000;

/**
 * { level: 'high'|'medium'|'low', score: 0-100 (higher = more at risk), reasons: [text] }
 * `hasOpenTask`: whether a next-step task is still open for this lead (the caller already knows this —
 * TasksPanel/LeadsTab both index tasks by leadId once, not re-scanned here per lead).
 */
export function churnRisk(lead = {}, { hasOpenTask = false, now = Date.now() } = {}) {
  if (!isOpenLead(lead) || !lead.status || lead.status === 'new') return null;
  const stale = isStale(lead, now);
  const ageMs = now - leadCreatedMs(lead);
  const { parts } = leadScore(lead, now);

  let risk = 0;
  const reasons = [];
  if (stale) { risk += 45; reasons.push('العميل راكد من غير نشاط'); }
  if (!hasOpenTask && ageMs > 3 * DAY_MS) { risk += 25; reasons.push('مفيش خطوة جاية متجدولة له من كذا يوم'); }
  for (const p of parts.filter((x) => x.points < 0)) { risk += Math.min(10, -p.points); reasons.push(p.why); }
  risk = Math.max(0, Math.min(100, risk));

  const level = risk >= CHURN_RISK_HIGH ? 'high' : risk >= CHURN_RISK_MEDIUM ? 'medium' : 'low';
  return { level, score: risk, reasons };
}

/** Every open lead at "high" churn risk, split buyer/owner («دايما دايما افصل») for a report or an alert count */
export function highChurnRiskLeads(leads = [], openTaskLeadIds = new Set(), now = Date.now()) {
  return leads
    .map((l) => ({ lead: l, risk: churnRisk(l, { hasOpenTask: openTaskLeadIds.has(String(l.id)), now }) }))
    .filter((r) => r.risk?.level === 'high');
}
