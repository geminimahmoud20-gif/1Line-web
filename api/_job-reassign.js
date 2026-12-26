// =============================================================
//  An auto-assigned client nobody answered in 15 minutes moves once to another salesperson.
//
//    • Off unless settings/automation has reassignUnanswered: true (CRM → الأتمتة).
//    • Only while the office is open (src/utils/officeTime.js: nights, Fridays and holidays are out). When nobody is
//      answering, moving clients would just shuffle them.
//    • Only clients the SYSTEM assigned (autoAssigned: true), still «new», with no contact, call outcome or
//      earlier automatic move (api/_assign-core.js needsReassign). A manager's choice is never undone.
//    • The new person is picked by the same rule as the first assignment, never the current owner.
//    • The move is written on the client's history, in audit_logs, and the follow-up tasks (cad-<id>-n) go to the
//      new owner. Nothing is deleted.
//
//  Run every 15 minutes by api/jobs.js, or by hand: node scripts/run-job.mjs reassign-unanswered [--dry-run] [--force]
// =============================================================
import webpush from 'web-push';
import { needsReassign, chooseReplacement, reassignFields, sellersOf, loadOf, OPEN_STAGES, MAX_OPEN_COUNT } from './_assign-core.js';
import { toMember } from './_team-core.js';
import { SUBJECT, sendToDevices } from './_push-core.js';
import { newClientPayload, toldMark } from '../src/utils/clientPush.js';
import { isOfficeOpen } from '../src/utils/officeTime.js';
import { cadenceTasks, cadenceTaskIds } from '../src/utils/followUpCadence.js';

export async function reassignUnanswered({ db, admin, now = new Date(), dryRun = false, force = false, log = console.log }) {
  if (!force && !isOfficeOpen(now.getTime())) {
    log('the office is closed: nothing moved');
    return;
  }
  const flags = (await db.doc('settings/automation').get()).data() || {};
  if (flags.reassignUnanswered !== true && !force) {
    log('reassignUnanswered is off (CRM → الأتمتة): nothing moved');
    return;
  }

  // Clients that are new and were given by the system
  const snap = await db.collection('leads').where('status', '==', 'new').where('autoAssigned', '==', true).get();
  const nowMs = now.getTime();
  const stuck = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((l) => needsReassign(l, nowMs));
  log(`${snap.size} auto-assigned new clients, ${stuck.length} unanswered past 15 minutes`);
  if (!stuck.length) return;

  // The people who can take them (the same list api/assign.js uses)
  const access = (await db.doc('settings/access').get()).data();
  let config;
  try { config = access?.json ? JSON.parse(access.json) : null; } catch { config = null; }
  const members = [];
  let pageToken;
  do {
    const page = await admin.auth().listUsers(1000, pageToken);
    for (const u of page.users) {
      members.push(toMember({ localId: u.uid, email: u.email, displayName: u.displayName, disabled: u.disabled, customAttributes: JSON.stringify(u.customClaims || {}) }, config));
    }
    pageToken = page.pageToken;
  } while (pageToken);
  const sellers = sellersOf(members);
  if (sellers.length < 2) {
    log('fewer than two salespeople on teams: nothing to move to');
    return;
  }

  // Each person's load (open clients, the untouched ones counting extra), the same rule as a new client's first assignment.
  // COUNT queries bill one read per thousand entries; reading the clients is only the fallback.
  const counts = {};
  for (const s of sellers) {
    let c;
    try {
      const mine = db.collection('leads').where('ownerUid', '==', s.uid);
      const [open, archOpen, fresh, archFresh] = await Promise.all([
        mine.where('status', 'in', OPEN_STAGES).count().get(),
        mine.where('status', 'in', OPEN_STAGES).where('isArchived', '==', true).count().get(),
        mine.where('status', '==', 'new').count().get(),
        mine.where('status', '==', 'new').where('isArchived', '==', true).count().get()
      ]);
      c = {
        open: Math.max(0, open.data().count - archOpen.data().count),
        fresh: Math.max(0, fresh.data().count - archFresh.data().count)
      };
    } catch {
      const rows = await db.collection('leads').where('ownerUid', '==', s.uid).select('status', 'isArchived').limit(MAX_OPEN_COUNT).get();
      const open = rows.docs.filter((d) => !d.data().isArchived && OPEN_STAGES.includes(d.data().status || 'new'));
      c = { open: open.length, fresh: open.filter((d) => !d.data().status || d.data().status === 'new').length };
    }
    counts[s.uid] = loadOf(c);
  }

  let canPush = false;
  if (!dryRun) {
    try {
      const vapid = (await db.doc('push_private/vapid').get()).data();
      if (vapid?.privateKey && vapid?.publicKey) {
        webpush.setVapidDetails(SUBJECT, vapid.publicKey, vapid.privateKey);
        canPush = true;
      }
    } catch { /* no push: the move itself still happens */ }
  }

  let moved = 0;
  for (const lead of stuck) {
    const to = chooseReplacement(lead, sellers, counts, config?.teams || []);
    if (!to) { log(`${lead.id}: nobody else to give it to`); continue; }
    const nowIso = now.toISOString();
    const fields = reassignFields(to, lead, nowIso);
    log(`${dryRun ? '[dry run] ' : ''}${lead.id}: ${lead.ownerName || lead.ownerUid} → ${fields.ownerName}`);
    if (dryRun) continue;
    // The lead first, guarded by the owner we read: if someone took it meanwhile, nothing is written
    const ref = db.doc(`leads/${lead.id}`);
    const ok = await db.runTransaction(async (tx) => {
      const cur = (await tx.get(ref)).data();
      if (!cur || cur.ownerUid !== lead.ownerUid || cur.firstContactedAt || cur.lastContactedAt) return false;
      tx.update(ref, { ...fields, updatedAt: new Date() }); // a time, so the CRM's totals see the change (utils/leadStatsSync)
      return true;
    });
    if (!ok) { log(`${lead.id}: changed meanwhile, left alone`); continue; }
    counts[to.uid] = (counts[to.uid] || 0) + 3;
    counts[lead.ownerUid] = Math.max(0, (counts[lead.ownerUid] || 1) - 3);
    moved += 1;
    // The follow-up tasks + audit log go atomically in one batch
    const batch = db.batch();
    // The ones already made move as they are, however many there were; the steps may have been edited since
    const made = (await db.getAll(...cadenceTaskIds(lead.id).map((id) => db.doc(`crm_tasks/${id}`)))).filter((d) => d.exists);
    for (const d of made) if (d.data().status === 'open') batch.update(d.ref, { assigneeUid: to.uid, assigneeName: String(to.name || '').slice(0, 80), updatedAt: nowIso });
    if (!made.length && flags.cadence !== false) {
      for (const { id, task } of cadenceTasks({ lead, seller: to, now: nowMs, settings: flags })) batch.set(db.doc(`crm_tasks/${id}`), task);
    }
    const auditRef = db.collection('audit_logs').doc();
    batch.set(auditRef, {
      actorId: 'system', actorUid: 'system', actorEmail: 'auto-reassign',
      action: 'LEAD_AUTO_REASSIGNED', type: 'LEAD_AUTO_REASSIGNED', actionType: 'LEAD_AUTO_REASSIGNED',
      entityType: 'leads', targetCollection: 'leads', entityId: lead.id, targetId: lead.id,
      createdAt: nowIso, timestamp: now,
      details: { from: lead.ownerUid, to: to.uid, afterMinutes: 15 }
    });
    await batch.commit();

    if (canPush) {
      try {
        const subs = (await db.doc(`push_subscriptions/${to.uid}`).get()).data()?.subs || [];
        const { delivered } = await sendToDevices(subs, newClientPayload(lead, nowMs), { urgent: true, who: to.uid });
        // Not told: the reminder job finds the client by assignedAt and tries again
        if (delivered) await db.doc('push_state/_newclients').set({ told: { [lead.id]: toldMark(to.uid, nowMs) } }, { merge: true });
      } catch { /* non-fatal: push failure should not block reassignment */ }
    }
  }
  log(`${moved} client${moved === 1 ? '' : 's'} moved with their follow-up tasks`);
}
