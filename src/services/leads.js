import { swapArea } from '../utils/areaLookup.js';
import { db, auth, isFirebaseConfigured } from '../firebase.js';
import { DESK_BY_ROLE, UNASSIGNED_DESK } from '../utils/rbacRules.js';
import { enqueuePendingLead, readPendingLeads, writePendingLeads } from '../utils/leadQueue.js';
import { arrayUnion, collection, getCountFromServer, getDocs, getDocsFromCache, getDocsFromServer, getDoc, doc, query, where, orderBy, limit, onSnapshot, serverTimestamp, deleteField, documentId, Timestamp, startAfter, runTransaction } from 'firebase/firestore';
import { writeBatch } from './offlineWrites.js';
import { onAuthStateChanged } from 'firebase/auth';
import { getUserClaims } from './auth.js';
import { notifyStaff, requestAutoAssign } from './staffNotify.js';
import { hasServerRoute, isRefused, submitPublicLead } from './publicLead.js';
import { sentByVisitor } from './visitorSession.js';
import { reportError } from '../utils/errorReporter.js';
import { phoneVariants } from '../utils/phoneVariants.js';
import { CONTACT_FIELDS, withoutContactFields } from '../utils/leadContactFields.js';
import { offlineNow } from '../utils/offlineSession.js';
import { newestFirst } from '../utils/leadHistoryMerge.js';
import { planLeadSave } from '../utils/leadSave.js';
import { increment } from 'firebase/firestore';

// ===================== LEADS & OFFLINE SYNC QUEUE =====================

// Guard against concurrent background synchronization tasks
let isSyncingPendingLeads = false;

// ── Lead contacts ────────────────────────────────────────────────────────────
// Client phone/WhatsApp/email live in lead_contacts/{leadId} (managers + the lead's desk only),
// not on the lead itself, which read-only roles can list. Keep in sync with contactFields() in
// firestore.rules. The contact doc mirrors the lead's desk in assignedTo.
export const LEAD_CONTACT_FIELDS = CONTACT_FIELDS;
const CLIENT_ONLY_FIELDS = ['_cloud', '_inlineContact', 'queuedAt', 'syncTries', 'id'];

const splitLeadFields = (fields) => {
  const lead = {};
  const contact = {};
  for (const [key, value] of Object.entries(fields || {})) {
    if (CLIENT_ONLY_FIELDS.includes(key) || value === undefined) continue;
    if (LEAD_CONTACT_FIELDS.includes(key)) {
      if (value !== null && value !== '') contact[key] = String(value);
    } else if (key === 'details') {
      lead.details = value && typeof value === 'object' ? withoutContactFields(value) : value;
    } else {
      lead[key] = value;
    }
  }
  return { lead, contact };
};
const deskOf = (data) => data?.assignedTo || UNASSIGNED_DESK;
// createdAt is a Firestore Timestamp (cloud writes) or an ISO string (older / offline-queued leads)
const createdMillis = (lead) => {
  const c = lead?.createdAt;
  if (c && typeof c.toMillis === 'function') return c.toMillis();
  const t = Date.parse(c || lead?.timestamp || '');
  return Number.isNaN(t) ? 0 : t;
};

// One Firestore write for a lead: the lead and its contact doc in one batch. Document id = app
// lead id, so updateLeadField/deleteLead (which use lead.id) reach it, and a retried write lands
// on the same doc instead of a duplicate.
const writeLead = async (rawLead, extra = {}) => {
  // A visitor's request goes through /api/lead (Turnstile + limits + one commit on the server); the database takes
  // new clients from the team only. A client signed in to their own account is a visitor too.
  if (await sentByVisitor()) {
    if (!hasServerRoute()) throw Object.assign(new Error('no-server'), { code: 'no-server' });
    const fields = Object.fromEntries(Object.entries({ ...rawLead, ...extra }).filter(([k, v]) => v !== undefined && (k === 'id' || !CLIENT_ONLY_FIELDS.includes(k))));
    const sent = await submitPublicLead(fields);
    if (sent.status === 'saved') {
      // A server that does not do it itself yet (a page newer than the function): ask as before
      if (!sent.handled) { notifyStaff('leads', sent.id); requestAutoAssign(sent.id); }
      return { ...rawLead, id: sent.id, duplicate: sent.duplicate };
    }
    // The server already has a request from this same phone within the last few minutes (someone
    // tapping WhatsApp/Call a few times in a row): there is already a request to answer.
    if (sent.reason === 'slow-down-repeat') {
      // …except for a request still waiting in this device's queue: those recent tries are its own failed ones
      if (extra.syncedFromOfflineQueue) throw new Error('slow-down-repeat');
      return { ...rawLead, id: rawLead?.id || '', duplicate: true };
    }
    // Refused, limited, no answer or a server that is down: it waits on this device and goes to the server again (saveLead, syncPendingLeads)
    throw Object.assign(new Error(sent.reason), { code: isRefused(sent.reason) ? 'invalid-argument' : sent.reason });
  }
  const { lead, contact } = splitLeadFields(rawLead);
  const asSent = { ...lead, ...extra, createdAt: serverTimestamp() };
  const write = async (id, payload) => {
    const batch = writeBatch(db);
    batch.set(doc(db, 'leads', id), payload);
    batch.set(doc(db, 'lead_contacts', id), { ...contact, assignedTo: deskOf(payload) });
    await batch.commit();
    notifyStaff('leads', id);
    requestAutoAssign(id);
    return { ...rawLead, id };
  };
  const appId = rawLead?.id;
  const hasId = appId !== undefined && appId !== null && appId !== '';
  return write(hasId ? String(appId) : doc(collection(db, 'leads')).id, asSent);
};

const MAX_SYNC_TRIES = 20;

/**
 * Synchronizes all locally queued leads to Firebase Firestore when connection is live.
 * Guarded against duplicate concurrent task executions. A lead the rules reject is a real client all the
 * same, so it stays for later visits (a fixed site may accept it) and is only given up after MAX_SYNC_TRIES.
 */
export const syncPendingLeads = async () => {
  if (!isFirebaseConfigured() || !db || isSyncingPendingLeads) return 0;
  isSyncingPendingLeads = true;
  let synced = 0;
  try {
    const list = readPendingLeads();
    if (list.length === 0) return 0;

    const remaining = [];
    for (const lead of list) {
      try {
        await writeLead(lead, { syncedFromOfflineQueue: true });
        synced++;
      } catch (error) {
        if (['permission-denied', 'invalid-argument'].includes(error?.code)) {
          const syncTries = (Number(lead.syncTries) || 0) + 1;
          console.error(`Queued lead rejected (${syncTries}/${MAX_SYNC_TRIES}):`, error.code);
          if (syncTries < MAX_SYNC_TRIES) remaining.push({ ...lead, syncTries });
        } else {
          remaining.push(lead);
        }
      }
    }

    writePendingLeads(remaining);
  } catch (err) {
    console.error('Error syncing pending leads:', err);
  } finally {
    isSyncingPendingLeads = false;
  }
  return synced;
};

// While the page stays open a request that did not go through is tried again: soon, then after the server's limit window
const RETRY_AFTER_MS = [20_000, 2 * 60_000, 11 * 60_000];
const retrySoon = () => { if (typeof window !== 'undefined') RETRY_AFTER_MS.forEach((ms) => setTimeout(syncPendingLeads, ms)); };

// Retry on every page load: a visitor may have closed the tab while offline.
// Reconnects are handled by PropertiesContext, which also tells the visitor.
if (typeof window !== 'undefined') {
  setTimeout(syncPendingLeads, 4000);
}

/**
 * Save a new lead to Firestore (with automatic offline fallback queue).
 */
export const saveLead = async (lead) => {
  if (isFirebaseConfigured() && db) {
    try {
      return await writeLead(lead);
    } catch (error) {
      console.error('Firebase saveLead error, enqueuing for background retry:', error);
      if (error?.code === 'invalid-argument') reportError('error', { message: `A request was refused: ${error.message}`, source: 'saveLead' });
      if (enqueuePendingLead(lead)) retrySoon();
      return lead;
    }
  }
  enqueuePendingLead(lead);
  return lead;
};

/**
 * Load all leads from Firestore.
 * Returns null if Firebase is not configured (use localStorage).
 */
export const loadLeads = async (maxCount = 150) => {
  if (isFirebaseConfigured() && db) {
    try {
      const q = query(collection(db, 'leads'), orderBy('createdAt', 'desc'), limit(maxCount));
      const snapshot = await getDocs(q);
      return snapshot.docs.map(d => ({ ...d.data(), id: d.id }));
    } catch (error) {
      console.error('Firebase loadLeads error:', error);
      return null;
    }
  }
  return null; // signal to use localStorage
};

// Desk agents may only read their own queue (firestore.rules → leadDesk()), so their listener
// must ask for exactly that slice; an unfiltered query would be rejected as a whole.
/**
 * Subscribe to real-time lead updates from Firestore (capped to prevent client memory bloat).
 * Follows the signed-in user: re-subscribes on login/logout with the query their role may read.
 * Returns an unsubscribe function, or null if Firebase isn't configured.
 */
export const subscribeToLeads = (callback, maxCount = 150) => {
  if (!isFirebaseConfigured() || !db) return null;
  let unsubSnapshot = null;
  let authVersion = 0;

  // Leads + (for roles allowed to see them) their contact docs, merged into one list.
  // contactsMode: 'desk' → the desk's contact docs by assignedTo; 'all' → contact docs of the
  // listed leads by id (30 per query); null → none (read-only roles never receive phones).
  const listen = (desk, contactsMode) => {
    let leads = null; // null until the first leads snapshot — never emit contacts alone
    let meta = { fromCache: true };
    let contacts = new Map();
    let contactUnsubs = [];
    const stopContacts = () => { contactUnsubs.forEach((u) => u()); contactUnsubs = []; };

    const emit = () => leads && callback(leads.map((l) => {
      const merged = { ...l };
      if (LEAD_CONTACT_FIELDS.some((f) => f in l)) merged._inlineContact = true;
      const c = contacts.get(String(l.id));
      if (c) LEAD_CONTACT_FIELDS.forEach((f) => { if (c[f]) merged[f] = c[f]; });
      return merged;
    }), meta);

    const onContactsError = (err) => {
      if (err?.code !== 'permission-denied') console.warn('Firebase lead contacts warning:', err);
    };

    if (contactsMode === 'desk') {
      contactUnsubs.push(onSnapshot(
        query(collection(db, 'lead_contacts'), where('assignedTo', 'in', [desk, UNASSIGNED_DESK]), limit(maxCount * 4)),
        (snap) => { contacts = new Map(snap.docs.map((d) => [d.id, d.data()])); emit(); },
        onContactsError
      ));
    }

    // A manager's list also follows each client's private contact document. Only the clients not followed yet
    // get a new listener: a new lead (or "load more") must not restart, and so re-read, every contact document.
    const followedIds = new Set();
    const followLeadIds = () => {
      if (contactsMode !== 'all') return;
      const fresh = leads.map((l) => String(l.id)).filter((id) => !followedIds.has(id));
      if (!fresh.length) return;
      fresh.forEach((id) => followedIds.add(id));
      for (let i = 0; i < fresh.length; i += 30) {
        const chunk = fresh.slice(i, i + 30);
        contactUnsubs.push(onSnapshot(
          query(collection(db, 'lead_contacts'), where(documentId(), 'in', chunk)),
          (snap) => {
            chunk.forEach((id) => contacts.delete(id));
            snap.docs.forEach((d) => contacts.set(d.id, d.data()));
            emit();
          },
          onContactsError
        ));
      }
    };

    const base = collection(db, 'leads');
    // A desk's queue, newest first on the server (index assignedTo + createdAt). Until that index
    // is published the query fails with failed-precondition; it then falls back to the unordered
    // filter (sorted here), which only sees an arbitrary slice of a large desk.
    let deskOrdered = true;
    const buildQuery = () => (desk
      ? (deskOrdered
        ? query(base, where('assignedTo', 'in', [desk, UNASSIGNED_DESK]), orderBy('createdAt', 'desc'), limit(maxCount))
        : query(base, where('assignedTo', 'in', [desk, UNASSIGNED_DESK]), limit(maxCount * 4)))
      : query(base, orderBy('createdAt', 'desc'), limit(maxCount)));
    // includeMetadataChanges: also hear "now confirmed by the server" (fromCache true → false),
    // which the CRM needs to know the list is complete
    let unsubLeads = () => {};
    const start = () => { unsubLeads = onSnapshot(buildQuery(), { includeMetadataChanges: true }, (snapshot) => {
      leads = snapshot.docs.map(d => newestFirst({ ...d.data(), id: d.id }));
      if (desk) leads = leads.sort((x, y) => createdMillis(y) - createdMillis(x)).slice(0, maxCount);
      // fromCache snapshots can hold only this device's pending writes — not the full list
      meta = { fromCache: snapshot.metadata.fromCache };
      followLeadIds();
      emit();
    }, (err) => {
      if (desk && deskOrdered && err?.code === 'failed-precondition') {
        deskOrdered = false;
        start();
        return;
      }
      // Guests and site accounts are refused too (expected). The CRM decides whether to show it: a team member who
      // gets no clients at all used to see empty pages and zeros with no reason (App Check, quota, rules).
      if (err?.code !== 'permission-denied') console.warn('Firebase subscribeToLeads snapshot warning:', err);
      callback(null, { error: err?.code || 'unknown' });
    }); };
    start();
    return () => { unsubLeads(); stopContacts(); };
  };

  const stopSnapshot = () => {
    if (unsubSnapshot) unsubSnapshot();
    unsubSnapshot = null;
  };

  try {
    if (!auth) {
      unsubSnapshot = listen(null, null);
      return stopSnapshot;
    }
    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      const version = ++authVersion;
      stopSnapshot();
      if (!user) {
        callback([], { signedOut: true });
        return;
      }
      let claims = {};
      try {
        claims = await getUserClaims(user);
      } catch { /* treat as no desk; rules decide */ }
      if (version !== authVersion) return; // a newer auth change already took over
      const desk = claims.desk || DESK_BY_ROLE[claims.role] || null;
      const seesAllContacts = claims.admin === true
        || ['admin', 'super_admin', 'sales_manager'].includes(claims.role)
        || claims.perms?.includes('ld.manage')
        || (claims.perms?.includes('ld.all') && claims.perms?.includes('ld.phone'));
      unsubSnapshot = listen(desk, desk ? 'desk' : (seesAllContacts ? 'all' : null));
    });
    return () => {
      authVersion++;
      unsubAuth();
      stopSnapshot();
    };
  } catch (error) {
    console.error('Firebase subscribeToLeads error:', error);
    return null;
  }
};

const READ_MS = 3000;
/** The server's copy of a client, or null when it does not come in time */
const readLeadNow = (leadRef) => Promise.race([
  getDoc(leadRef).then((snap) => (snap.exists() ? { ...snap.data() } : null)).catch(() => null),
  new Promise((resolve) => { setTimeout(resolve, READ_MS, null); })
]);

/**
 * Save changes to a client (utils/leadSave.js: only what changed, and lists gain lines instead of being replaced).
 * `base` is the copy the change was made on; `live` says that copy follows the server. When it does not, the server's
 * copy is read first, and a field a colleague changed meanwhile comes back as { conflict, saved } with nothing written.
 * → true | false | { conflict: { fields, by }, saved }
 */
export const updateLeadField = async (leadId, fieldUpdates, { base = null, live = false } = {}) => {
  if (isFirebaseConfigured() && db) {
    try {
      const leadRef = doc(db, 'leads', leadId);
      const { lead: next, contact } = splitLeadFields(fieldUpdates);
      const saved = live || offlineNow() ? null : await readLeadNow(leadRef);
      const plan = planLeadSave({ next, base: base ? splitLeadFields(base).lead : null, saved });
      if (plan.conflict) return { conflict: plan.conflict, saved: newestFirst({ ...saved, id: leadId }) };
      const lead = { ...plan.fields };
      for (const [list, lines] of Object.entries(plan.append)) lead[list] = arrayUnion(...lines);
      if ('version' in next) lead.version = increment(1);
      // A changed desk moves the contact doc with it (rules check both in the same batch)
      const touchesContact = Object.keys(contact).length > 0 || 'assignedTo' in lead;
      const batch = writeBatch(db);
      // merge also supports leads that were created locally before Firebase
      // was connected, instead of failing because the document does not exist.
      batch.set(leadRef, { ...lead, updatedAt: serverTimestamp() }, { merge: true });
      if (touchesContact) {
        let desk = lead.assignedTo;
        if (desk === undefined) {
          const snap = await getDoc(leadRef);
          desk = deskOf(snap.exists() ? snap.data() : {});
        }
        batch.set(doc(db, 'lead_contacts', leadId), { ...contact, assignedTo: desk || UNASSIGNED_DESK }, { merge: true });
      }
      await batch.commit();
      return true;
    } catch (error) {
      console.error('Firebase updateLeadField error:', error);
      return false;
    }
  }
  return false;
};

/**
 * Move contact fields still stored on lead docs (written before the split, or by an older
 * build) into lead_contacts. Managers' CRM sessions call this; returns how many were moved.
 */
export const migrateInlineLeadContacts = async (leads) => {
  if (!isFirebaseConfigured() || !db || !Array.isArray(leads)) return 0;
  let moved = 0;
  for (const item of leads) {
    if (!item?._inlineContact || !item.id) continue;
    try {
      const leadRef = doc(db, 'leads', String(item.id));
      const snap = await getDoc(leadRef);
      if (!snap.exists()) continue;
      const data = snap.data();
      const { contact } = splitLeadFields(data);
      const batch = writeBatch(db);
      batch.set(doc(db, 'lead_contacts', String(item.id)), { ...contact, assignedTo: deskOf(data) }, { merge: true });
      batch.update(leadRef, Object.fromEntries(LEAD_CONTACT_FIELDS.filter((f) => f in data).map((f) => [f, deleteField()])));
      await batch.commit();
      moved++;
    } catch (error) {
      console.error('Firebase migrateInlineLeadContacts error:', error);
    }
  }
  return moved;
};

/**
 * Delete one or multiple leads from Firestore using atomic batched writes.
 * messagesOf: the records whose WhatsApp messages go too (a deleted document does not take its sub-collections with it).
 */
export const deleteLeads = async (leadIds, messagesOf = []) => {
  const ids = Array.isArray(leadIds) ? leadIds : [leadIds];
  if (!isFirebaseConfigured() || !db || ids.length === 0) return false;
  try {
    // Messages first: once the client is gone nobody could find them. A refusal does not hold the deletion
    for (const id of messagesOf) {
      try {
        const snap = await getDocs(query(collection(db, 'leads', String(id), 'wa_messages'), limit(450)));
        if (snap.empty) continue;
        const batch = writeBatch(db);
        snap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      } catch (error) {
        console.error('Firebase deleteLeads messages error:', error?.code || error);
      }
    }
    // 2 writes per lead (leads + lead_contacts); 200 per batch <= 500 limit
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      const batch = writeBatch(db);
      for (const id of chunk) {
        batch.delete(doc(db, 'leads', String(id)));
        batch.delete(doc(db, 'lead_contacts', String(id)));
      }
      await batch.commit();
    }
    return true;
  } catch (error) {
    console.error('Firebase deleteLeads error:', error);
    return false;
  }
};

/**
 * Delete a single lead from Firestore.
 */
export const deleteLead = async (leadId) => deleteLeads([leadId]);

/**
 * Staff file import: many leads, each with its contact doc, in batched writes. Unlike saveLead
 * (public forms) it sends no staff alert per lead — an import of 200 clients isn't 200 new
 * inquiries. Returns { ok, written, ids, reason? }.
 */
export const importLeads = async (leads = []) => {
  if (!isFirebaseConfigured() || !db) return { ok: false, written: 0, ids: [], reason: 'not-configured' };
  const ids = [];
  let written = 0;
  try {
    // 2 writes per lead (lead + contact); 200 leads per batch stays under the 500-write limit
    for (let i = 0; i < leads.length; i += 200) {
      const batch = writeBatch(db);
      for (const raw of leads.slice(i, i + 200)) {
        const { lead, contact } = splitLeadFields(raw);
        const id = doc(collection(db, 'leads')).id;
        const payload = { ...lead, createdBy: auth?.currentUser?.uid || 'import', createdAt: serverTimestamp() };
        batch.set(doc(db, 'leads', id), payload);
        batch.set(doc(db, 'lead_contacts', id), { ...contact, assignedTo: deskOf(payload) });
        ids.push(id);
      }
      await batch.commit();
      written = ids.length;
    }
    return { ok: true, written, ids };
  } catch (error) {
    console.error('Firebase importLeads error:', error);
    return { ok: false, written, ids: ids.slice(0, written), reason: error?.code || 'error' };
  }
};

/**
 * Restore leads from a CRM JSON backup into Firestore, keeping their original ids.
 * Only leads missing from the database are written: a lead that still exists is never
 * overwritten by an older copy. Returns { ok, restored, skipped, invalid, reason? }.
 */
const RESTORE_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const restoredCreatedAt = (value) => {
  if (value && typeof value === 'object' && Number.isFinite(value.seconds)) return Timestamp.fromMillis(value.seconds * 1000);
  if (typeof value === 'string' || typeof value === 'number') return value;
  return serverTimestamp();
};

/**
 * Loads the complete leads database from Firestore (all documents + matching contacts)
 * for a true 100% full backup export. Returns an array of all leads or null on failure/offline.
 */
export const fetchAllLeadsForBackup = async () => {
  if (!isFirebaseConfigured() || !db) return null;
  try {
    const leadDocs = [];
    let lastDoc = null;
    while (true) {
      const q = lastDoc
        ? query(collection(db, 'leads'), orderBy('createdAt', 'desc'), startAfter(lastDoc), limit(500))
        : query(collection(db, 'leads'), orderBy('createdAt', 'desc'), limit(500));
      const snap = await getDocsFromServer(q);
      if (snap.empty) break;
      snap.docs.forEach((d) => leadDocs.push({ id: d.id, ...d.data() }));
      if (snap.docs.length < 500) break;
      lastDoc = snap.docs[snap.docs.length - 1];
    }
    if (leadDocs.length === 0) return [];

    // Fetch matching lead_contacts docs in chunks of 30 to re-attach private contact numbers
    const ids = leadDocs.map((l) => l.id);
    const contactsMap = new Map();
    for (let i = 0; i < ids.length; i += 30) {
      const chunk = ids.slice(i, i + 30);
      try {
        const cSnap = await getDocsFromServer(query(collection(db, 'lead_contacts'), where(documentId(), 'in', chunk)));
        cSnap.docs.forEach((cd) => contactsMap.set(cd.id, cd.data()));
      } catch (err) {
        console.warn('Backup fetch contacts chunk warning:', err);
      }
    }

    return leadDocs.map((l) => {
      const merged = { ...l };
      if (LEAD_CONTACT_FIELDS.some((f) => f in l)) merged._inlineContact = true;
      const c = contactsMap.get(String(l.id));
      if (c) {
        LEAD_CONTACT_FIELDS.forEach((f) => {
          if (c[f]) merged[f] = c[f];
        });
      }
      return merged;
    });
  } catch (err) {
    console.error('Firebase fetchAllLeadsForBackup error:', err);
    return null;
  }
};

export const restoreLeads = async (leads = []) => {
  if (!isFirebaseConfigured() || !db) return { ok: false, restored: 0, skipped: 0, invalid: 0, reason: 'not-configured' };

  // Issue 2: Verify user authentication and staff identity before allowing batch restore writes
  if (!auth?.currentUser) {
    return { ok: false, restored: 0, skipped: 0, invalid: 0, reason: 'unauthorized' };
  }

  const valid = leads.filter((l) => l && typeof l === 'object' && RESTORE_ID_RE.test(String(l.id || '')) && String(l.name || '').trim().length >= 2);
  const invalid = leads.length - valid.length;

  // Issue 3: Deduplicate valid leads by id up-front so duplicates in the same backup file are not counted twice
  const seenIds = new Set();
  const uniqueValid = [];
  let intraFileDuplicates = 0;
  for (const l of valid) {
    const id = String(l.id);
    if (seenIds.has(id)) {
      intraFileDuplicates += 1;
    } else {
      seenIds.add(id);
      uniqueValid.push(l);
    }
  }

  let restored = 0;
  let skipped = intraFileDuplicates;
  const writtenInSession = new Set();

  try {
    for (let i = 0; i < uniqueValid.length; i += 30) {
      const chunk = uniqueValid.slice(i, i + 30);
      const existing = await getDocsFromServer(query(collection(db, 'leads'), where(documentId(), 'in', chunk.map((l) => String(l.id)))));
      const present = new Set(existing.docs.map((d) => d.id));
      const batch = writeBatch(db);
      let writes = 0;
      for (const raw of chunk) {
        const id = String(raw.id);
        if (present.has(id) || writtenInSession.has(id)) { skipped += 1; continue; }
        const { lead, contact } = splitLeadFields(raw);
        const payload = { ...lead, createdAt: restoredCreatedAt(raw.createdAt), restoredAt: serverTimestamp() };
        batch.set(doc(db, 'leads', id), payload);
        batch.set(doc(db, 'lead_contacts', id), { ...contact, assignedTo: deskOf(payload) });
        writtenInSession.add(id);
        present.add(id);
        writes += 1;
      }
      if (writes) await batch.commit();
      restored += writes;
    }
    return { ok: true, restored, skipped, invalid };
  } catch (error) {
    console.error('Firebase restoreLeads error:', error);
    return { ok: false, restored, skipped, invalid, reason: error?.code || 'error' };
  }
};

/**
 * Area deleted in the CRM: move every lead that points at it (lead.area or details.area) to
 * another area, across the whole database (not only the leads loaded on screen).
 * Returns { ok, moved }.
 */
export const moveLeadsToArea = async (fromArea, toArea) => {
  if (!isFirebaseConfigured() || !db || !fromArea || !toArea) return { ok: false, moved: 0 };
  try {
    const [byArea, byDetails, byRequest] = await Promise.all([
      getDocsFromServer(query(collection(db, 'leads'), where('area', '==', fromArea))),
      getDocsFromServer(query(collection(db, 'leads'), where('details.area', '==', fromArea))),
      getDocsFromServer(query(collection(db, 'leads'), where('details.matchAnswers.areas', 'array-contains', fromArea))),
    ]);
    const changes = new Map();
    byArea.docs.forEach((d) => changes.set(d.id, { area: toArea }));
    byDetails.docs.forEach((d) => changes.set(d.id, { ...(changes.get(d.id) || {}), 'details.area': toArea }));
    // The areas written in the client's request are what the matching reads
    byRequest.docs.forEach((d) => changes.set(d.id, { ...(changes.get(d.id) || {}), 'details.matchAnswers.areas': swapArea(d.data().details.matchAnswers.areas, fromArea, toArea) }));
    const entries = [...changes];
    for (let i = 0; i < entries.length; i += 400) {
      const batch = writeBatch(db);
      entries.slice(i, i + 400).forEach(([id, fields]) => batch.update(doc(db, 'leads', id), { ...fields, updatedAt: serverTimestamp() }));
      await batch.commit();
    }
    return { ok: true, moved: entries.length };
  } catch (error) {
    console.error('Firebase moveLeadsToArea error:', error);
    return { ok: false, moved: 0 };
  }
};

/**
 * Merge duplicates in one atomic batch: the kept lead (and its contact doc) gets the merged
 * fields and the duplicates (with their contact docs) are deleted — all or nothing.
 */
export const mergeLeads = async (keepId, mergedFields, removeIds = []) => {
  if (!isFirebaseConfigured() || !db || !keepId) return false;
  try {
    const keepRef = doc(db, 'leads', String(keepId));
    const { lead, contact } = splitLeadFields(mergedFields);
    let desk = lead.assignedTo;
    if (desk === undefined) {
      const snap = await getDoc(keepRef);
      desk = deskOf(snap.exists() ? snap.data() : {});
    }
    const batch = writeBatch(db);
    batch.set(keepRef, { ...lead, updatedAt: serverTimestamp() }, { merge: true });
    batch.set(doc(db, 'lead_contacts', String(keepId)), { ...contact, assignedTo: desk || UNASSIGNED_DESK }, { merge: true });
    for (const id of removeIds) {
      if (String(id) === String(keepId)) continue;
      batch.delete(doc(db, 'leads', String(id)));
      batch.delete(doc(db, 'lead_contacts', String(id)));
    }
    await batch.commit();
    return true;
  } catch (error) {
    console.error('Firebase mergeLeads error:', error);
    return false;
  }
};

/**
 * «دمج كل المكرر»: for each plan (utils/dedupePlan) one batch, all or nothing per client: the kept request gets
 * the merged fields and the others are archived with mergedInto (never deleted, so it can be undone from the
 * archive). Returns { done, failed } counts of clients.
 */
export const mergeDuplicateGroups = async (plans = []) => {
  const out = { done: 0, failed: 0 };
  if (!isFirebaseConfigured() || !db) return { done: 0, failed: plans.length };
  for (const plan of plans) {
    try {
      const keepId = String(plan.keep.id);
      const { lead, contact } = splitLeadFields(plan.merged);
      const desk = lead.assignedTo || deskOf(plan.keep);
      const batch = writeBatch(db);
      batch.set(doc(db, 'leads', keepId), { ...lead, updatedAt: serverTimestamp() }, { merge: true });
      batch.set(doc(db, 'lead_contacts', keepId), { ...contact, assignedTo: desk || UNASSIGNED_DESK }, { merge: true });
      for (const o of plan.others) {
        if (String(o.id) === keepId) continue;
        batch.set(doc(db, 'leads', String(o.id)), { ...plan.archive, updatedAt: serverTimestamp() }, { merge: true });
      }
      await batch.commit();
      out.done += 1;
    } catch (error) {
      console.error('Firebase mergeDuplicateGroups error:', error);
      out.failed += 1;
    }
  }
  return out;
};

/**
 * One client by id, with their phone when this account may see it. The live list holds only the
 * newest 150, so a unit's owner who came in earlier isn't in it (the listing form's «صاحب الوحدة»).
 * Returns { status: 'ok', lead } | { status: 'missing' } (deleted or merged away) |
 * { status: 'denied' } (another desk's client) | { status: 'error' }.
 */
export const fetchLeadById = async (leadId) => {
  if (!isFirebaseConfigured() || !db || !leadId) return { status: 'error' };
  try {
    const snap = await getDoc(doc(db, 'leads', String(leadId)));
    if (!snap.exists()) return { status: 'missing' };
    let contact = {};
    try {
      const c = await getDoc(doc(db, 'lead_contacts', String(leadId)));
      if (c.exists()) contact = c.data();
    } catch { /* this role doesn't see client phones */ }
    const { assignedTo: _desk, ...phones } = contact;
    return { status: 'ok', lead: newestFirst({ ...snap.data(), ...phones, id: snap.id }) };
  } catch (error) {
    return { status: error?.code === 'permission-denied' ? 'denied' : 'error' };
  }
};

/**
 * Query all requests across Firestore associated with a phone or WhatsApp number.
 * Solves the memory-only limit of the 150 leads window, unifying the client's past requests.
 */
export const fetchClientOtherRequests = async (phoneOrWhatsapp, excludeLeadId = '') => {
  if (!isFirebaseConfigured() || !db || !phoneOrWhatsapp) return [];
  try {
    const variants = phoneVariants(String(phoneOrWhatsapp));
    if (!variants || variants.length === 0) return [];

    // A desk's person may only query their own queue: without this filter the rules refuse the whole query
    let claims = {};
    try { claims = await getUserClaims(auth?.currentUser); } catch { /* rules decide */ }
    const desk = claims?.desk || DESK_BY_ROLE[claims?.role] || null;
    const deskFilter = desk ? [where('assignedTo', 'in', [desk, UNASSIGNED_DESK])] : [];

    // The numbers live in lead_contacts, not on the lead: keep them, the client file matches requests by phone
    const contacts = new Map();
    for (const field of ['phone', 'whatsapp', 'altPhone']) {
      try {
        const snap = await getDocs(query(collection(db, 'lead_contacts'), where(field, 'in', variants.slice(0, 10)), ...deskFilter, limit(20)));
        snap.docs.forEach((d) => {
          if (String(d.id) !== String(excludeLeadId)) contacts.set(d.id, d.data());
        });
      } catch { /* rule limits or index */ }
    }

    if (contacts.size === 0) return [];

    const results = [];
    await Promise.all(
      [...contacts.keys()].slice(0, 15).map(async (id) => {
        try {
          const lSnap = await getDoc(doc(db, 'leads', id));
          if (!lSnap.exists()) return;
          const lead = { ...lSnap.data(), id };
          LEAD_CONTACT_FIELDS.forEach((f) => { if (contacts.get(id)[f]) lead[f] = contacts.get(id)[f]; });
          results.push(lead);
        } catch { /* skip */ }
      })
    );

    return results.sort((a, b) => createdMillis(b) - createdMillis(a));
  } catch (err) {
    console.warn('fetchClientOtherRequests failed:', err);
    return [];
  }
};

// Whose leads the totals cover: every lead, or a salesperson's desk and the shared queue
const statsScope = async () => {
  let claims = {};
  try { claims = await getUserClaims(auth.currentUser); } catch { /* rules decide */ }
  const desk = claims.desk || DESK_BY_ROLE[claims.role] || null;
  return { desk: desk || '', scope: desk ? [where('assignedTo', 'in', [desk, UNASSIGNED_DESK])] : [] };
};
const asStatsLead = (d) => newestFirst({ ...d.data(), id: d.id, _cloud: true });

/**
 * Every lead this account may read (no contact docs), for dashboard totals. The live list only
 * holds the newest 150, so numbers computed from it alone go wrong once there are more.
 * Paged by document id (500 a page) up to `max`. Returns { ok, leads, truncated }.
 */
export const loadAllLeadsForStats = async (max = 20000) => {
  if (!isFirebaseConfigured() || !db || !auth?.currentUser) return { ok: false, leads: [], truncated: false };
  const { scope } = await statsScope();
  const out = [];
  let last = null;
  try {
    while (out.length < max) {
      const page = await getDocsFromServer(query(collection(db, 'leads'), ...scope, orderBy(documentId()), ...(last ? [startAfter(last)] : []), limit(500)));
      page.docs.forEach((d) => out.push(asStatsLead(d)));
      if (page.docs.length < 500) return { ok: true, leads: out, truncated: false };
      last = page.docs[page.docs.length - 1];
    }
    return { ok: true, leads: out, truncated: true };
  } catch (error) {
    console.warn('Firebase loadAllLeadsForStats error:', error?.code || error);
    return { ok: false, leads: out, truncated: true };
  }
};

/** The same leads as this device kept them (no database read), and whose they are: { key, leads } */
export const loadKeptLeadsForStats = async () => {
  if (!isFirebaseConfigured() || !db || !auth?.currentUser) return { key: '', leads: [] };
  const { desk, scope } = await statsScope();
  const key = `${auth.currentUser.uid}:${desk}`;
  try {
    const snap = await getDocsFromCache(query(collection(db, 'leads'), ...scope));
    return { key, leads: snap.docs.map(asStatsLead) };
  } catch {
    return { key, leads: [] };
  }
};

/** How many leads the totals should hold (one read per thousand), or null when it could not be counted */
export const countLeadsForStats = async () => {
  if (!isFirebaseConfigured() || !db || !auth?.currentUser) return null;
  try {
    const { scope } = await statsScope();
    return (await getCountFromServer(query(collection(db, 'leads'), ...scope))).data().count;
  } catch {
    return null;
  }
};

/**
 * How many clients this account may read, counted by the server (one read per thousand counted, no documents sent).
 * `desk` = a salesperson's queue. Equality filters only, so no composite index is needed.
 * { ok, all, archived, sides: { lost | closed | inactive: { all, archived } } }
 */
export const countLeads = async (desk = '') => {
  if (!isFirebaseConfigured() || !db || !auth?.currentUser || offlineNow()) return { ok: false };
  const scope = desk ? [where('assignedTo', 'in', [desk, UNASSIGNED_DESK])] : [];
  const n = async (...filters) => (await getCountFromServer(query(collection(db, 'leads'), ...scope, ...filters))).data().count;
  const archivedOnly = where('isArchived', '==', true);
  try {
    const [all, archived, ...rows] = await Promise.all([
      n(), n(archivedOnly),
      ...['lost', 'closed', 'inactive'].map(async (s) => [s, { all: await n(where('status', '==', s)), archived: await n(where('status', '==', s), archivedOnly) }])
    ]);
    return { ok: true, all, archived, sides: Object.fromEntries(rows) };
  } catch (error) {
    console.warn('countLeads:', error?.code || error);
    return { ok: false };
  }
};

/**
 * Leads created or changed after `sinceMs` (server time), so the dashboard refreshes its totals by reading only what
 * moved instead of every lead again. A salesperson's query needs the index assignedTo + updatedAt (firestore.indexes.json);
 * until it is published the answer is { ok: false, noIndex: true } and they read in full, at a slower pace.
 * Returns { ok, leads, truncated }.
 */
export const loadLeadChangesSince = async (sinceMs, max = 1000) => {
  if (!isFirebaseConfigured() || !db || !auth?.currentUser) return { ok: false, leads: [], truncated: false };
  const since = Timestamp.fromMillis(Math.max(0, Number(sinceMs) || 0));
  try {
    const { scope } = await statsScope();
    const pages = await Promise.all(['createdAt', 'updatedAt'].map((field) =>
      getDocsFromServer(query(collection(db, 'leads'), ...scope, where(field, '>', since), orderBy(field, 'desc'), limit(max)))));
    const byId = new Map();
    pages.forEach((page) => page.docs.forEach((d) => byId.set(d.id, asStatsLead(d))));
    return { ok: true, leads: [...byId.values()], truncated: pages.some((page) => page.docs.length >= max) };
  } catch (error) {
    console.warn('Firebase loadLeadChangesSince error:', error?.code || error);
    return { ok: false, leads: [], truncated: false, noIndex: error?.code === 'failed-precondition' };
  }
};

// ===================== SEARCH BEYOND THE LOADED LIST =====================
// The CRM keeps only the newest leads live; these find any client on the server.

/**
 * Leads matching a phone number (exact, any common format) or the start of a name, across all the
 * leads this account may read. Returns up to `max` leads with their contacts merged in.
 * { ok: true, leads } | { ok: false, error: 'index' | 'denied' | 'error' }
 */
export const searchLeads = async (term, max = 25) => {
  const text = String(term || '').trim();
  if (!isFirebaseConfigured() || !db || !auth?.currentUser || text.length < 2) return { ok: true, leads: [] };
  let claims = {};
  try { claims = await getUserClaims(auth.currentUser); } catch { /* rules decide */ }
  const desk = claims.desk || DESK_BY_ROLE[claims.role] || null;
  const seesAllContacts = claims.admin === true
    || ['admin', 'super_admin', 'sales_manager'].includes(claims.role)
    || claims.perms?.includes('ld.manage')
    || (claims.perms?.includes('ld.all') && claims.perms?.includes('ld.phone'));
  const deskFilter = desk ? [where('assignedTo', 'in', [desk, UNASSIGNED_DESK])] : [];
  const found = new Map();

  try {
    const digits = text.replace(/\D/g, '');
    if (digits.length >= 7) {
      // Phones live in lead_contacts, readable by managers and (their queue) desk agents only
      if (!seesAllContacts && !desk) return { ok: true, leads: [] };
      const variants = phoneVariants(text);
      for (const field of ['phone', 'whatsapp', 'altPhone']) {
        const snap = await getDocs(query(collection(db, 'lead_contacts'), where(field, 'in', variants), ...deskFilter, limit(max)));
        snap.docs.forEach((d) => found.set(d.id, { contact: d.data() }));
      }
      await Promise.all([...found.keys()].map(async (id) => {
        const leadSnap = await getDoc(doc(db, 'leads', id)).catch(() => null);
        if (leadSnap?.exists()) found.get(id).lead = newestFirst({ ...leadSnap.data(), id });
      }));
    } else {
      const snap = await getDocs(query(collection(db, 'leads'), ...deskFilter, where('name', '>=', text), where('name', '<=', `${text}\uf8ff`), limit(max)));
      snap.docs.forEach((d) => found.set(d.id, { lead: newestFirst({ ...d.data(), id: d.id }) }));
      if (seesAllContacts || desk) {
        await Promise.all([...found.keys()].map(async (id) => {
          const c = await getDoc(doc(db, 'lead_contacts', id)).catch(() => null);
          if (c?.exists()) found.get(id).contact = c.data();
        }));
      }
    }
  } catch (err) {
    if (err?.code === 'failed-precondition') return { ok: false, error: 'index' };
    if (err?.code === 'permission-denied') return { ok: false, error: 'denied' };
    console.warn('Lead search error:', err);
    return { ok: false, error: 'error' };
  }

  const leads = [...found.values()].filter((x) => x.lead).map(({ lead, contact }) => {
    const merged = { ...lead };
    if (contact) LEAD_CONTACT_FIELDS.forEach((f) => { if (contact[f]) merged[f] = contact[f]; });
    return merged;
  });
  return { ok: true, leads: leads.sort((a, b) => createdMillis(b) - createdMillis(a)).slice(0, max) };
};

/**
 * Atomically claims a lead for a staff member using a Firestore transaction.
 * Reads the document, rejects if assignedTo already exists and differs from staffName,
 * then sets assignedTo and assignedAt: serverTimestamp().
 * Note: Does NOT modify status to 'contacted' (الاستلام ≠ تواصل).
 * Returns { ok: true, lead } or { ok: false, reason: 'already_claimed', claimedBy }.
 */
export const claimLeadAtomic = async (leadId, staffName, options = {}) => {
  const targetDb = options.db || db;
  if (!targetDb) return { ok: false, reason: 'no-db' };
  if (!leadId || !staffName) return { ok: false, reason: 'invalid-argument' };
  // First come, first served needs the server: a claim made offline could take a client a colleague already has
  if (offlineNow()) return { ok: false, reason: 'offline' };

  const leadRef = doc(targetDb, 'leads', String(leadId));
  const contactRef = doc(targetDb, 'lead_contacts', String(leadId));

  const TEAM_DESKS = [
    'Sales Team A',
    'Sales Team B',
    'Sales Management',
    'Sales Advisor Team',
    'Dr. Mahmoud Elbaz',
    'Unassigned',
    UNASSIGNED_DESK
  ];

  try {
    return await runTransaction(targetDb, async (txn) => {
      // 1. ALL READS BEFORE WRITES (Strict Firestore Transaction Contract)
      const [leadSnap, contactSnap] = await Promise.all([
        txn.get(leadRef),
        txn.get(contactRef)
      ]);

      if (!leadSnap.exists()) {
        return { ok: false, reason: 'not-found' };
      }

      const data = leadSnap.data();
      const currentOwner = data.ownerName || data.claimedBy;
      const currentAssignee = data.assignedTo;

      // A lead is claimed if it has an assigned individual owner,
      // or if assignedTo was set to a specific employee name (not a general desk)
      const isClaimed = Boolean(
        currentOwner && currentOwner !== UNASSIGNED_DESK && currentOwner !== 'Unassigned'
      ) || Boolean(
        currentAssignee && !TEAM_DESKS.includes(currentAssignee)
      );

      const existingClaimant = currentOwner || currentAssignee;
      if (isClaimed && existingClaimant !== staffName && !options.override) {
        return {
          ok: false,
          reason: 'already_claimed',
          claimedBy: existingClaimant
        };
      }

      // 2. ALL WRITES AFTER READS
      // Retain desk if already assigned to a team (so desk routing/rules are not broken)
      const desk = (currentAssignee && currentAssignee !== 'Unassigned' && currentAssignee !== UNASSIGNED_DESK)
        ? currentAssignee
        // A salesperson's claim stays on their team (the rules refuse a person's name there from them)
        : (options.desk || staffName);

      const leadUpdates = {
        ownerName: staffName,
        claimedBy: staffName,
        assignedTo: desk,
        claimedAt: serverTimestamp(),
        assignedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };

      if (options.staffUid) {
        leadUpdates.ownerUid = options.staffUid;
      }

      // Atomic write to lead doc (status is strictly preserved: الاستلام ≠ تواصل)
      txn.update(leadRef, leadUpdates);

      // Keep contact mirror doc in sync if it exists
      if (contactSnap.exists()) {
        txn.update(contactRef, { assignedTo: desk });
      }

      return {
        ok: true,
        staffName,
        claimedBy: staffName,
        lead: {
          ...data,
          id: String(leadId),
          ownerName: staffName,
          claimedBy: staffName,
          assignedTo: desk
        }
      };
    });
  } catch (error) {
    console.error('Firebase claimLeadAtomic error:', error);
    return { ok: false, reason: error?.code || error?.message || 'error' };
  }
};

