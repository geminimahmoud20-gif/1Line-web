// =============================================================
//  Hourly phone reminders for the sales team (Web Push): one short message per person who has
//  clients waiting past the reply target, follow-ups due today / late and tasks (crm_tasks) due today or late
//  (src/utils/reminderDigest.js).
//
//    • The first run creates the push key pair: the private half in push_private/vapid (no client
//      can read it), the public half in settings/push for the CRM to subscribe devices with.
//    • The digest goes out only while the office is open (src/utils/officeTime.js: no Fridays, no holidays), and only when the digest changed or the last one is over
//      4 hours old. Dead subscriptions (404/410) are removed.
//    • Runs every 15 minutes, but every open task and the leads that matter (follow-up due by today, and clients still
//      «new») are read only once an hour, for the digest (push_state/_digest remembers when). The runs between read just
//      the tasks about to be due and the ones given in the last day, so a day stays far inside the free plan's reads.
//
//    • Also tells a salesperson when a listing that just went live fits their buyers (utils/matchAlerts): the new
//      listings (approvedAt since the last run, tracked in push_state/_matching) are scored against the open
//      buyers, and the leads are read only when there is something new. The first run starts from «now».
//
//    • And the other way round: a brand-new buyer lead (createdAt since the last run, tracked in
//      push_state/_buyermatch) that already fits a live listing tells their own salesperson right away — the
//      live catalog is only fetched (from /api/catalog, no extra Firestore reads) when there is a new buyer.
//
//    • Tells the managers once a day when an exclusive agreement is about to end (14, 7, 3 days, and the day it ends;
//      utils/exclusivity), from property_private (only the exclusive listings are read). Remembered in push_state/_exclusive.
//
//    • Tells a salesperson when a client opens a listing link the team sent them (utils/linkTracking → api/link-open.js
//      writes link_opens/{lead__listing}; the opens changed since the last run are read, tracked in push_state/_linkopens).
//
//    • Tells a salesperson about a client given to them: api/_push-core.js does it at once for the automatic assignment,
//      this job covers the rest (a manager's choice, a handover, the night). Remembered in push_state/_newclients.
//
//    • An alert that reached none of a person's phones waits in push_state/{uid}.pending and is sent again on the next
//      runs, for that person only, until PENDING_FOR_MS. (The digest and the tasks are worked out again each run instead.)
//
//  Run by api/jobs.js, or by hand: node scripts/run-job.mjs followup-reminders [--dry-run] [--force]
// =============================================================
import webpush from 'web-push';
import { digestFor, endOfDayIso, shouldSend } from '../src/utils/reminderDigest.js';
import { dueSoonFor, taskAlertPayload } from '../src/utils/nextStep.js';
import { assignmentPayload, autoCompletion, tasksOfEndedLeads, checkSlaEscalations, slaEscalationPayload } from '../src/utils/tasks.js';
import { isSignupOnly } from '../src/utils/crmLeadViews.js';
import { cadenceTasks, cadenceToStop, leadsNeedingCadence } from '../src/utils/followUpCadence.js';
import { freshListings, matchAlerts, matchAlertPayload, freshBuyers, buyerMatchAlerts, buyerMatchAlertPayload, OPEN_BUYER_STAGES } from '../src/utils/matchAlerts.js';
import { linkOpenAlerts, linkOpenPayload, linkOpenLogEntry, linkOpenFollowUpTask } from '../src/utils/linkOpenAlerts.js';
import { logsOf } from '../src/utils/leadHistoryMerge.js';
import { SUBJECT, TTL, cairoHour, phonesMayRing, sendToDevices } from './_push-core.js';
import { untoldClients, assignedPayload, toldMark, forgetTold, OVERLAP_MS, TOLD_FOR_MS } from '../src/utils/clientPush.js';
import { isOfficeOpen } from '../src/utils/officeTime.js';
import { exclusiveAlerts, exclusiveAlertPayload, cleanExclusive, todayKey } from '../src/utils/exclusivity.js';


const pad = (n) => String(n).padStart(2, '0');
/** The clock's own day and time, as a task's dueAt is written (the job runs with TZ=Africa/Cairo) */
const localMinute = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const HOUR = 3600_000;
/** An alert that could not be sent is old news after this */
const PENDING_FOR_MS = 12 * HOUR;
/** A client assigned this recently may still be on its way from api/assign.js */
const SETTLE_MS = 2 * 60_000;

/** Every open task, or only the ones a run between two digests can announce: due about now, or given in the last day */
export async function readTasks(db, now, all) {
  const col = db.collection('crm_tasks');
  const rows = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  if (all) return rows(await col.where('status', '==', 'open').get());
  const ms = now.getTime();
  const [soon, given] = await Promise.all([
    // Announced from an hour before (a viewing) until half an hour after
    col.where('dueAt', '>=', localMinute(ms - HOUR)).where('dueAt', '<=', localMinute(ms + 1.5 * HOUR)).get(),
    col.where('createdAt', '>=', new Date(ms - 24 * HOUR).toISOString()).get()
  ]);
  return [...new Map([...rows(soon), ...rows(given)].map((t) => [t.id, t])).values()].filter((t) => t.status === 'open');
}

export async function sendReminders({ db, admin, now = new Date(), dryRun = false, force = false, log = console.log }) {
  // ── The key pair, created once ──
  let vapid = (await db.doc('push_private/vapid').get()).data();
  if (!vapid?.privateKey || !vapid?.publicKey) {
    const keys = webpush.generateVAPIDKeys();
    vapid = { publicKey: keys.publicKey, privateKey: keys.privateKey, createdAt: new Date().toISOString() };
    if (!dryRun) {
      await db.doc('push_private/vapid').set(vapid);
      await db.doc('settings/push').set({ vapidPublicKey: vapid.publicKey, updatedAt: vapid.createdAt });
    }
    log(`push keys ${dryRun ? 'would be ' : ''}created`);
  } else {
    const published = (await db.doc('settings/push').get()).data();
    if (published?.vapidPublicKey !== vapid.publicKey && !dryRun) {
      await db.doc('settings/push').set({ vapidPublicKey: vapid.publicKey, updatedAt: new Date().toISOString() });
      log('public key republished');
    }
  }
  webpush.setVapidDetails(SUBJECT, vapid.publicKey, vapid.privateKey);

  // ── Working hours (Cairo) ──
  const hour = cairoHour(now);
  // The digest is work to do now, so it keeps to the office's hours; an alert about one thing (a viewing at 08:00
  // reminds at 07:00, a client who opened a link) may come any time a phone may ring
  const digestHours = force || isOfficeOpen(now.getTime());
  const alertHours = force || phonesMayRing(now);
  if (!digestHours && !alertHours) {
    log(`phones do not ring at this hour in Cairo (${hour}h): nothing sent`);
    return;
  }

  const subscribers = (await db.collection('push_subscriptions').get()).docs.filter((d) => Array.isArray(d.data().subs) && d.data().subs.length);
  if (!subscribers.length) {
    log('no devices subscribed yet');
    return;
  }

  // ── What can matter ──
  // The job runs every 15 minutes: a timed task is announced shortly before it is due, and the digest of waiting
  // clients still goes out about once an hour (shouldSend's minimum gap).
  const nowMs = now.getTime();
  let leads = [];
  let autoCfg = null; // settings/automation, read with the digest
  // The digest goes out about once an hour: everything it needs is read then, and only then. The time is remembered for
  // the whole team, because a person with nothing to hear about never gets a digest to remember.
  const GAP_MS = 55 * 60 * 1000;
  const digestRef = db.doc('push_state/_digest');
  const digestAt = Date.parse((await digestRef.get()).data()?.at || '');
  const digestDue = force || !digestAt || nowMs - digestAt >= GAP_MS;
  const fullRead = digestHours && digestDue;
  let tasks = await readTasks(db, now, fullRead);
  // Server-side task cleanup: auto-close open tasks of closed or lost clients. It reads each task's client, so it runs with
  // the digest (about hourly), not every time
  const taskLeadIds = [...new Set(tasks.map((t) => t.leadId).filter(Boolean))];
  let refLeads = [];
  if (digestHours && digestDue) autoCfg = (await db.doc('settings/automation').get()).data();
  if (digestHours && digestDue && taskLeadIds.length) {
    for (let i = 0; i < taskLeadIds.length; i += 100) {
      const chunk = taskLeadIds.slice(i, i + 100).map((id) => db.doc(`leads/${id}`));
      const snaps = await db.getAll(...chunk);
      for (const s of snaps) if (s.exists) refLeads.push({ id: s.id, ...s.data() });
    }
    // …and the automatic follow-ups of a client who has answered
    const ended = [...new Set([...tasksOfEndedLeads(tasks, refLeads), ...cadenceToStop(tasks, refLeads, autoCfg)])];
    if (ended.length) {
      const endedIds = new Set(ended.map((t) => t.id));
      if (!dryRun) {
        const donePatch = autoCompletion(nowMs);
        for (const t of ended) {
          await db.doc(`crm_tasks/${t.id}`).update(donePatch).catch(() => {});
        }
      }
      tasks = tasks.filter((t) => !endedIds.has(t.id));
      log(`auto-closed ${ended.length} open task(s) of ended or answered leads${dryRun ? ' (dry-run)' : ''}`);
    }
  }

  // ── Task SLA escalations: a big-deal or urgent task overdue past its own threshold "locks" its owner out of new
  // leads (settings/automation.slaLockedUids, read by api/assign.js) and the managers hear about it this run,
  // instead of only seeing it if someone opens the team tasks view or the executive digest by hand.
  let slaPayload = null;
  if (digestHours && digestDue) {
    const slaStatus = checkSlaEscalations(tasks, refLeads, nowMs);
    if (!dryRun) await db.doc('settings/automation').set({ slaLockedUids: [...slaStatus.lockedAssignees] }, { merge: true });
    if (slaStatus.criticalCount || slaStatus.lockedAssignees.size) {
      log(`${slaStatus.criticalCount} critical task(s), ${slaStatus.lockedAssignees.size} assignee(s) now locked from new leads`);
    }
    slaPayload = slaEscalationPayload(slaStatus.escalatedTasks, new Map(refLeads.map((l) => [String(l.id), l])));
  }

  if (digestHours && digestDue) {
    const [due, fresh] = await Promise.all([
      db.collection('leads').where('nextFollowUpAt', '<=', endOfDayIso(nowMs)).get(),
      db.collection('leads').where('status', '==', 'new').get()
    ]);
    const byId = new Map();
    for (const d of [...due.docs, ...fresh.docs]) {
      const data = d.data();
      // A bare sign-up is not a client waiting for anyone
      if (!data?.isArchived && !isSignupOnly(data)) byId.set(d.id, { id: d.id, ...data });
    }
    leads = [...byId.values()];

    // Server-side cadence backfill: create follow-up tasks for newly assigned untouched leads even if the rep hasn't opened CRM
    if (autoCfg?.cadence !== false) {
      const owners = new Set(leads.map((l) => l.ownerUid).filter(Boolean));
      let createdCadence = 0;
      for (const ownerUid of owners) {
        const todo = leadsNeedingCadence(leads, tasks, ownerUid, nowMs);
        for (const l of todo.slice(0, 10)) {
          const seller = { uid: ownerUid, name: l.ownerName || l.claimedBy || '' };
          for (const { id, task } of cadenceTasks({ lead: l, seller, now: nowMs, createdBy: 'system', settings: autoCfg })) {
            if (dryRun) { createdCadence += 1; continue; }
            try {
              await db.doc(`crm_tasks/${id}`).create(task);
              tasks.push({ id, ...task });
              createdCadence += 1;
            } catch { /* ALREADY_EXISTS: never reopen or duplicate a finished cadence task */ }
          }
        }
      }
      if (createdCadence) log(`created ${createdCadence} server-side cadence task(s)${dryRun ? ' (dry-run)' : ''}`);
    }
  }
  log(`${leads.length} leads and ${tasks.length} open tasks checked, ${subscribers.length} people with phones`);

  // ── Clients given to someone since the last run whose owner has not heard ──
  // Only the leads assigned since then are read. A person who claims a client themselves is stored as a server time,
  // which this query (text dates) does not return.
  const newRef = db.doc('push_state/_newclients');
  let newByOwner = new Map();
  let told = {};
  if (alertHours) {
    const state = (await newRef.get()).data() || {};
    told = state.told || {};
    if (state.lastRunAt) {
      const since = Math.max(Date.parse(state.lastRunAt) - OVERLAP_MS, nowMs - TOLD_FOR_MS / 2);
      const snap = await db.collection('leads').where('assignedAt', '>', new Date(since).toISOString()).get();
      const settled = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((l) => nowMs - Date.parse(l.assignedAt) >= SETTLE_MS);
      newByOwner = untoldClients(settled, told);
    }
  }

  // ── New listings that fit somebody's buyers ──
  // push_state/_matching remembers when this last ran and which listings it announced. Properties are read only for
  // those approved since then, and the open buyers only when there is a new listing, so a quiet day costs almost nothing.
  const matchRef = db.doc('push_state/_matching');
  let matchState = null;
  let matchFresh = [];
  let matchByOwner = new Map();
  if (alertHours) {
    matchState = (await matchRef.get()).data() || null;
    const since = matchState?.lastRunAt || now.toISOString(); // the first run starts from now: no backlog blast
    const done = new Set(matchState?.processed || []);
    const newSnap = matchState ? await db.collection('properties').where('approvedAt', '>', since).get() : { docs: [] };
    matchFresh = freshListings(newSnap.docs.map((d) => ({ ...d.data(), id: d.data().id ?? d.id })), since, done);
    if (matchFresh.length) {
      const buyers = (await db.collection('leads').where('status', 'in', OPEN_BUYER_STAGES).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
      matchByOwner = matchAlerts(matchFresh, buyers);
      log(`${matchFresh.length} new listing(s) checked against ${buyers.length} open clients: ${matchByOwner.size} salesperson(s) to tell`);
    }
  }

  // ── The other way round: a brand-new buyer lead that already fits a live listing ──
  // push_state/_buyermatch remembers when this last ran; a Firestore range query on createdAt reads only the
  // leads created since then (cheap — not the whole open-buyers collection), and the live catalog is fetched
  // from /api/catalog (CDN-cached, no extra Firestore reads) only when there is a fresh buyer to check.
  const buyerMatchRef = db.doc('push_state/_buyermatch');
  let buyerMatchState = null;
  let freshB = [];
  let buyerMatchByOwner = new Map();
  let catalogOk = true;
  if (alertHours) {
    buyerMatchState = (await buyerMatchRef.get()).data() || null;
    const since = buyerMatchState?.lastRunAt || now.toISOString(); // the first run starts from now: no backlog blast
    const done = new Set(buyerMatchState?.processed || []);
    const newLeadsSnap = buyerMatchState
      ? await db.collection('leads').where('createdAt', '>', admin.firestore.Timestamp.fromDate(new Date(since))).get()
      : { docs: [] };
    freshB = freshBuyers(newLeadsSnap.docs.map((d) => ({ id: d.id, ...d.data() })), done);
    if (freshB.length) {
      catalogOk = false;
      let liveProps = [];
      try {
        const res = await fetch(`${SUBJECT}/api/catalog`);
        if (res.ok) {
          const data = await res.json();
          liveProps = Array.isArray(data.properties) ? data.properties : [];
          catalogOk = true;
        }
      } catch (err) { console.error('catalog fetch failed:', err.message); }
      if (liveProps.length) {
        buyerMatchByOwner = buyerMatchAlerts(freshB, liveProps);
        log(`${freshB.length} new buyer(s) checked against ${liveProps.length} live listings: ${buyerMatchByOwner.size} salesperson(s) to tell`);
      }
    }
  }

  // ── Exclusive agreements about to end: the managers are told once a day, once per threshold ──
  const exclusiveRef = db.doc('push_state/_exclusive');
  const hasManagers = subscribers.some((d) => d.data().manager);
  let exclusivePayload = null;
  let exclusiveNext = null;
  if (digestHours && hasManagers) {
    const exclusiveState = (await exclusiveRef.get()).data() || {};
    const today = todayKey(nowMs);
    if (force || exclusiveState.day !== today) {
      const snap = await db.collection('property_private').where('exclusive', '==', true).get();
      const entries = new Map(snap.docs.map((d) => [d.id, cleanExclusive(d.data())]));
      const { fresh, next } = exclusiveAlerts(entries, exclusiveState.alerted || {}, today);
      exclusiveNext = { day: today, alerted: next };
      if (fresh.length) {
        const titles = {};
        for (const f of fresh.slice(0, 3)) {
          const p = (await db.doc(`properties/${f.id}`).get()).data();
          titles[f.id] = p?.title_ar || p?.title_en || '';
        }
        exclusivePayload = exclusiveAlertPayload(fresh, titles);
        log(`${fresh.length} exclusive agreement(s) to announce`);
      }
    }
  }

  // ── Clients who opened a listing link the team sent them ──
  // Only the link_opens documents changed since the last run are read (first run: from now), then the clients and listings they name.
  const linkRef = db.doc('push_state/_linkopens');
  let linkState = null;
  let linkByOwner = new Map();
  let linkNext = null;
  let linkLastAt = now.toISOString();
  if (alertHours) {
    linkState = (await linkRef.get()).data() || null;
    const since = linkState?.lastRunAt || now.toISOString();
    const snap = linkState ? await db.collection('link_opens').where('lastAt', '>', since).orderBy('lastAt', 'asc').limit(40).get() : { docs: [] };
    const opens = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (opens.length) {
      if (opens.length >= 40) linkLastAt = String(opens[opens.length - 1].lastAt || linkLastAt);
      const leadIds = [...new Set(opens.map((o) => o.leadId))];
      const leadMap = new Map();
      for (const id of leadIds) {
        const l = (await db.doc(`leads/${id}`).get()).data();
        if (l) leadMap.set(id, { name: l.name, ownerUid: l.ownerUid, status: l.status, isArchived: l.isArchived, activityLogs: l.activityLogs || [] });
      }
      const titles = {};
      for (const id of [...new Set(opens.map((o) => o.propertyId))]) {
        const p = (await db.doc(`properties/${id}`).get()).data();
        titles[id] = p?.title_ar || p?.title_en || '';
      }
      const res = linkOpenAlerts(opens, leadMap, titles, linkState?.notified || {});
      linkByOwner = res.byOwner;
      linkNext = res.next;
      log(`${opens.length} link open(s) since the last run: ${res.byOwner.size} salesperson(s) to tell`);

      // Log the open on the lead's own record atomically so concurrent agent edits are preserved
      if (!dryRun) {
        for (const entries of linkByOwner.values()) {
          for (const entry of entries) {
            const lref = db.doc(`leads/${entry.leadId}`);
            await db.runTransaction(async (tx) => {
              const snapLead = await tx.get(lref);
              if (!snapLead.exists) return;
              const curLogs = logsOf(snapLead.data());
              tx.update(lref, { activityLogs: [linkOpenLogEntry(entry), ...curLogs].slice(0, 100) });
            });
            const ownerName = subscribers.find((d) => d.id === entry.owner)?.data()?.name || '';
            const followUp = linkOpenFollowUpTask(entry, { ownerName });
            if (followUp) {
              try {
                await db.doc(`crm_tasks/${followUp.id}`).create(followUp.task);
              } catch { /* ALREADY_EXISTS: never reset a completed or edited follow-up task */ }
            }
          }
        }
      }
    }
  }

  const openIds = new Set(tasks.map((t) => t.id));
  const { FieldValue } = admin.firestore;
  const nowTold = {};
  let sent = 0;
  for (const doc of subscribers) {
    const data = doc.data();
    const member = { uid: doc.id, name: data.name || '', manager: Boolean(data.manager) };
    const stateRef = db.doc(`push_state/${doc.id}`);
    let subs = data.subs;
    const patch = {};
    const send = async (message, opts) => {
      if (dryRun) { log(`[dry run] ${member.name || doc.id}: ${message.title} — ${message.body}`); return false; }
      if (!subs.length) return false;
      const res = await sendToDevices(subs, message, { who: doc.id, ...opts });
      subs = res.alive;
      if (res.delivered) sent += 1;
      return res.delivered > 0;
    };
    // An alert this run will not work out again: kept for this person when none of their phones took it (deduped by tag)
    const state = alertHours ? (await stateRef.get()).data() || {} : {};
    const pendingList = Array.isArray(state.pending) ? [...state.pending] : [];
    let pendingDirty = false;
    const sendOrKeep = async (message, opts) => {
      if (!message || await send(message, opts) || dryRun || !subs.length) return;
      const tag = message.tag || '';
      const entry = { message, at: now.toISOString() };
      const idx = tag ? pendingList.findIndex((p) => p?.message?.tag === tag) : -1;
      if (idx >= 0) pendingList[idx] = entry;
      else pendingList.push(entry);
      pendingDirty = true;
    };

    // 0. What did not go out before, oldest first (skip stale or duplicate tags)
    const seenTags = new Set();
    const keepPending = [];
    for (const p of pendingList) {
      if (!p?.message || !(nowMs - Date.parse(p.at) < PENDING_FOR_MS)) { pendingDirty = true; continue; }
      const tag = p.message.tag || '';
      if (tag && seenTags.has(tag)) { pendingDirty = true; continue; }
      if (tag) seenTags.add(tag);
      if (await send(p.message)) { pendingDirty = true; continue; }
      keepPending.push(p);
    }
    pendingList.length = 0;
    pendingList.push(...keepPending);

    // 0b. Clients given to this person
    const given = newByOwner.get(doc.id) || [];
    if (given.length) {
      await sendOrKeep(assignedPayload(given, nowMs), { urgent: true });
      for (const l of given) nowTold[l.id] = toldMark(doc.id, nowMs);
    }

    // 1. The digest
    if (digestHours && digestDue) {
      const digest = digestFor(leads, member, { now: nowMs, tasks });
      if (digest && (force || shouldSend(digest, data.lastDigest, nowMs, { minGapMs: GAP_MS }))) {
        const ok = await send({ title: digest.title, body: digest.body, url: digest.url, tag: digest.tag }, { ttl: TTL.digest });
        if (ok) patch.lastDigest = { sig: digest.sig, at: now.toISOString() };
      }
    }

    // 2. Timed tasks that are about to be due (each due value is announced once). What was announced is kept in
    // push_state/{uid}, a collection no client can read or write, so no security rule has to know about it.
    if (alertHours && tasks.some((t) => t.assigneeUid === doc.id && String(t.dueAt || '').length > 10)) {
      const alerted = { ...(state.taskAlerts || {}) };
      let changed = false;
      for (const t of dueSoonFor(tasks, doc.id, nowMs, alerted).slice(0, 3)) {
        if (await send(taskAlertPayload(t), { ttl: TTL.task, urgent: true })) { alerted[t.id] = t.dueAt; changed = true; }
      }
      if (fullRead) for (const id of Object.keys(alerted)) if (!openIds.has(id)) { delete alerted[id]; changed = true; }
      if (changed && !dryRun) await stateRef.set({ taskAlerts: alerted, updatedAt: now.toISOString() }, { merge: true });
    }

    // 3. A colleague gave this person a task and they have not opened it: told once, within 15 minutes of it being given
    const handed = alertHours ? tasks.filter((t) => t.assigneeUid === doc.id && t.createdBy && t.createdBy !== doc.id && !t.seenAt) : [];
    if (handed.length) {
      const announced = { ...(state.taskAssigned || {}) };
      let changed = false;
      for (const t of handed.filter((x) => !announced[x.id]).slice(0, 3)) {
        if (await send(assignmentPayload(t))) { announced[t.id] = true; changed = true; }
      }
      if (fullRead) for (const id of Object.keys(announced)) if (!openIds.has(id)) { delete announced[id]; changed = true; }
      if (changed && !dryRun) await stateRef.set({ taskAssigned: announced }, { merge: true });
    }

    // 4. A listing that just went live fits this person's buyers (one push for everything new in this run)
    await sendOrKeep(matchAlertPayload(matchByOwner.get(doc.id)));

    // 4b. A brand-new buyer lead of theirs already fits a live listing
    await sendOrKeep(buyerMatchAlertPayload(buyerMatchByOwner.get(doc.id)));

    // 5. A client opened a listing link this person sent
    await sendOrKeep(linkOpenPayload(linkByOwner.get(doc.id)));

    // 6. An exclusive agreement is about to end (managers only)
    if (member.manager) await sendOrKeep(exclusivePayload);

    // 7. A task crossed into "critical" — a big-deal or urgent task overdue past its own threshold (managers only;
    // the assignee already hears about their own overdue count in the digest line above)
    if (member.manager) await sendOrKeep(slaPayload, { urgent: true });

    if (pendingDirty && !dryRun) {
      await stateRef.set({ pending: pendingList.slice(-25), updatedAt: now.toISOString() }, { merge: true });
    }
    if (!dryRun && (subs.length !== data.subs.length || Object.keys(patch).length)) await doc.ref.update({ subs, ...patch });
  }

  if (fullRead && !dryRun) await digestRef.set({ at: now.toISOString() });

  // Everything found in this run was sent or is kept for the person it did not reach, so the next run starts from here.
  // (New buyers are looked at again when /api/catalog failed.)
  if (!dryRun && alertHours) {
    const forget = Object.fromEntries(forgetTold(told, nowMs).map((id) => [id, FieldValue.delete()]));
    await newRef.set({ lastRunAt: now.toISOString(), told: { ...forget, ...nowTold } }, { merge: true });
    await linkRef.set({ lastRunAt: linkLastAt, notified: Object.fromEntries(Object.entries(linkNext || linkState?.notified || {}).slice(-300)) });
    await matchRef.set({
      lastRunAt: now.toISOString(),
      processed: [...(matchState?.processed || []), ...matchFresh.map((p) => String(p.id))].slice(-300)
    });
    if (catalogOk) {
      await buyerMatchRef.set({
        lastRunAt: now.toISOString(),
        processed: [...(buyerMatchState?.processed || []), ...freshB.map((l) => String(l.id))].slice(-300)
      });
    }
  }
  if (!dryRun && exclusiveNext) await exclusiveRef.set(exclusiveNext);
  log(`${sent} reminder${sent === 1 ? '' : 's'} sent`);
}
