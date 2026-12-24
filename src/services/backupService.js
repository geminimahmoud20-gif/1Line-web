// =============================================================
//  Manual CRM backup/restore, for Super Admin, and the shared "backups" history log.
//
//  The full Firestore database is already backed up automatically every night, encrypted, by
//  .github/workflows/backup.yml (scripts/backup-firestore.mjs) — that one covers every collection
//  and is restored with scripts/restore-firestore.mjs (docs/CRM_ENTERPRISE_RUNBOOK.md §5).
//
//  This module is the lighter, on-demand version staff can run from the CRM itself: leads (with
//  their private contacts), properties, projects, demands and settings — the records a Super Admin
//  is most likely to need outside the nightly archive. The exported file is encrypted in the
//  browser (src/utils/backupCrypto.js) with a passphrase the admin chooses and must keep.
//
//  Both the nightly job and this manual tool write one entry per run to the `backups` collection
//  (immutable, Super Admin read-only — see firestore.rules) so SystemBackupTab can show one history.
// =============================================================
import { db, auth, isFirebaseConfigured } from '../firebase.js';
import { collection, getDocs, getDocsFromServer, doc, documentId, query, where, orderBy, limit, serverTimestamp } from 'firebase/firestore';
import { writeBatch, addDoc } from './offlineWrites.js';
import { fetchAllLeadsForBackup, restoreLeads } from './leads.js';

/** Collections included in the manual backup/restore, besides leads (handled separately: contacts, dedupe, etc). */
export const MANUAL_BACKUP_COLLECTIONS = ['properties', 'projects', 'demands', 'settings'];

const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

/** Every document of one collection, as { id, ...data }. */
async function fetchAllDocs(name) {
  const snap = await getDocsFromServer(collection(db, name));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/**
 * Full snapshot for the manual backup file: leads (+ private contacts, via the existing helper)
 * plus properties/projects/demands/settings. Returns null if Firebase isn't configured.
 */
export async function fetchFullBackupSnapshot() {
  if (!isFirebaseConfigured() || !db) return null;
  const leads = await fetchAllLeadsForBackup();
  if (!leads) return null; // no connection: an empty file must not look like a backup
  const rest = await Promise.all(MANUAL_BACKUP_COLLECTIONS.map((name) => fetchAllDocs(name).catch(() => [])));
  const snapshot = { leads };
  MANUAL_BACKUP_COLLECTIONS.forEach((name, i) => { snapshot[name] = rest[i]; });
  return snapshot;
}

/** Merge-only restore of one plain collection (no sub-collection of private fields, unlike leads). */
async function restoreCollection(name, docs) {
  const valid = (docs || []).filter((d) => d && typeof d === 'object' && ID_RE.test(String(d.id || '')));
  let restored = 0;
  let skipped = 0;
  const seen = new Set();
  for (let i = 0; i < valid.length; i += 30) {
    const chunk = valid.slice(i, i + 30).filter((d) => {
      const id = String(d.id);
      if (seen.has(id)) { skipped += 1; return false; }
      seen.add(id);
      return true;
    });
    if (!chunk.length) continue;
    const existing = await getDocsFromServer(query(collection(db, name), where(documentId(), 'in', chunk.map((d) => String(d.id)))));
    const present = new Set(existing.docs.map((d) => d.id));
    const batch = writeBatch(db);
    let writes = 0;
    for (const raw of chunk) {
      const id = String(raw.id);
      if (present.has(id)) { skipped += 1; continue; }
      const { id: _drop, ...fields } = raw;
      batch.set(doc(db, name, id), { ...fields, restoredAt: serverTimestamp() });
      writes += 1;
    }
    if (writes) await batch.commit();
    restored += writes;
  }
  return { restored, skipped, invalid: (docs || []).length - valid.length };
}

/**
 * Restores a full manual backup snapshot. Leads go through restoreLeads() (keeps their private
 * contacts logic); the other collections are merge-only here too — nothing existing is overwritten.
 */
export async function restoreFullBackupSnapshot(snapshot) {
  if (!isFirebaseConfigured() || !db) return { ok: false, reason: 'not-configured' };
  if (!auth?.currentUser) return { ok: false, reason: 'unauthorized' };
  const leadsResult = await restoreLeads(Array.isArray(snapshot?.leads) ? snapshot.leads : []);
  const perCollection = {};
  for (const name of MANUAL_BACKUP_COLLECTIONS) {
    try {
      perCollection[name] = await restoreCollection(name, Array.isArray(snapshot?.[name]) ? snapshot[name] : []);
    } catch (err) {
      perCollection[name] = { restored: 0, skipped: 0, invalid: 0, error: err?.message || 'error' };
    }
  }
  return { ok: leadsResult.ok, leads: leadsResult, ...perCollection };
}

// ===================== BACKUP HISTORY LOG =====================
// One entry per run (manual, from here, or scheduled, written by scripts/backup-firestore.mjs
// with the service account — that write bypasses these rules entirely). Never blocks the backup
// it describes: a logging failure is swallowed.

/** Records one manual backup/restore event. Never throws. */
export async function logBackupEvent(entry) {
  if (!isFirebaseConfigured() || !db || !auth?.currentUser) return;
  try {
    await addDoc(collection(db, 'backups'), {
      type: 'manual',
      source: 'crm_ui',
      actorEmail: auth.currentUser.email || '',
      at: serverTimestamp(),
      ...entry
    });
  } catch (err) {
    console.warn('logBackupEvent failed (non-blocking):', err);
  }
}

/** The most recent backup runs (manual + scheduled), newest first. Returns [] on any failure. */
export async function fetchBackupHistory(count = 20) {
  if (!isFirebaseConfigured() || !db) return [];
  try {
    const snap = await getDocs(query(collection(db, 'backups'), orderBy('at', 'desc'), limit(count)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (err) {
    console.warn('fetchBackupHistory failed:', err);
    return [];
  }
}
