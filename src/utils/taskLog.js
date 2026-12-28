// =============================================================
//  A task that is called off is not a task that was done: it leaves one «ألغى مهمة» line on the client,
//  and no result, no attempt, no contact time. Pure: tests/unit/activity-log.test.mjs
// =============================================================

/** The history line for tasks of one client that were called off */
export function cancelLine(tasks = [], me = {}, at = new Date().toISOString(), verb = 'ألغى') {
  const titles = tasks.map((t) => String(t.title || 'مهمة'));
  const action = titles.length === 1 ? `${verb} مهمة: ${titles[0]}` : `${verb} ${titles.length} مهام: ${titles.join('، ')}`;
  return {
    timestamp: at,
    action: action.slice(0, 300),
    kind: 'cancel',
    ...(me.uid ? { by: String(me.uid) } : {}),
    ...(me.name ? { agent: String(me.name) } : {})
  };
}

/** One save per client, however many of their tasks were removed (two saves to one file would clash) */
export function logCancelled(tasks = [], getLead, onUpdateLead, me, verb = 'ألغى') {
  if (!onUpdateLead) return;
  const byLead = new Map();
  for (const t of tasks) if (t?.leadId) byLead.set(String(t.leadId), [...(byLead.get(String(t.leadId)) || []), t]);
  for (const [leadId, list] of byLead) {
    const lead = getLead(leadId);
    if (!lead) continue;
    const logs = Array.isArray(lead.activityLogs) ? lead.activityLogs : [];
    onUpdateLead(lead.id, { activityLogs: [cancelLine(list, me, new Date().toISOString(), verb), ...logs].slice(0, 100) }, lead.version);
  }
}
