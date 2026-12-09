// =============================================================
//  A brochure/file download on the public site writes only to `client_downloads` (no lead id, matched by
//  loose name/phone/email strings — see src/services/downloads.js) and never touches a lead's own record.
//  This ties the two together on the CRM side, where a live session already holds the full `leads` list:
//  find which lead the download's phone belongs to, build a log line for their "السجل" tab, and a
//  follow-up task for whoever owns that lead. Pure: tests/unit/download-lead-link.test.mjs.
// =============================================================

import { normalizePhoneNumber } from './securityShield.js';
import { downloadKindLabel } from './newLeadAlerts.js';
import { cairoDay } from './followUpCadence.js';

/** The lead (if any) whose phone/whatsapp matches this download's self-reported phone number */
export function matchLeadForDownload(download, leads = []) {
  const phone = normalizePhoneNumber(download?.clientPhone || '');
  if (!phone) return null;
  return leads.find((l) => l?.id && !l.isArchived && normalizePhoneNumber(l.phone || l.whatsapp || '') === phone) || null;
}

/** An activityLogs-shaped entry recording this download, for the matched lead's own log */
export function downloadLogEntry(download, { isAr = true, nowIso = new Date().toISOString() } = {}) {
  const what = downloadKindLabel(download?.kind, isAr);
  const title = download?.itemTitle ? `: ${download.itemTitle}` : '';
  return {
    timestamp: nowIso,
    action: isAr ? `📥 حمّل ${what}${title}` : `📥 Downloaded ${what}${title}`
  };
}

const firstName = (lead) => String(lead?.name || '').trim().replace(/\s+/g, ' ').split(' ').slice(0, 2).join(' ').slice(0, 40) || 'العميل';

/**
 * A follow-up task for the lead's own agent, same shape as a task made in the CRM (src/utils/tasks.js,
 * firestore.rules crm_tasks). Not created temperature: it is unset until a person judges it, defaulting
 * it here would inflate the hot count exactly the way an earlier fix removed. `null` when the lead has
 * nobody assigned yet — there is nobody to hand the follow-up to.
 */
export function downloadFollowUpTask({ lead, download, createdBy, createdByName = 'المتابعة التلقائية', now = Date.now() } = {}) {
  if (!lead?.id || !lead?.ownerUid || !download?.id || !createdBy) return null;
  const name = firstName(lead);
  const what = downloadKindLabel(download.kind, true);
  const at = new Date(now).toISOString();
  return {
    id: `dl-${String(lead.id).slice(0, 60)}-${String(download.id).slice(0, 40)}`,
    task: {
      title: `تابع ${name}: حمّل ${what}`.slice(0, 140),
      note: '',
      dueAt: cairoDay(now, 0),
      priority: 'normal',
      status: 'open',
      kind: 'call',
      leadId: String(lead.id),
      leadName: name,
      assigneeUid: String(lead.ownerUid),
      assigneeName: String(lead.ownerName || '').slice(0, 80),
      createdBy: String(createdBy),
      createdByName,
      createdAt: at,
      doneAt: '',
      doneBy: '',
      updatedAt: at
    }
  };
}
