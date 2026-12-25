#!/usr/bin/env node
// =============================================================
//  Encrypted backup of the Firestore database (every collection and sub-collection except raw
//  visitor analytics and the browser error log — see SKIP below).
//
//  Usage: BACKUP_PASSPHRASE=… GOOGLE_APPLICATION_CREDENTIALS=key.json \
//           node scripts/backup-firestore.mjs [out-dir]
//  Writes <out-dir>/firestore-<UTC date-time>.1lbk and prints how many documents each collection has.
//  Restore: scripts/restore-firestore.mjs. Daily run: .github/workflows/backup.yml.
//  (needs `npm install --no-save firebase-admin`)
// =============================================================

import fs from 'node:fs';
import path from 'node:path';
import { encrypt, encodeValue, initAdmin, checkPassphrase, PARENTS, SAMPLE, GROUPS } from './backup-format.mjs';

const passphrase = process.env.BACKUP_PASSPHRASE;
try { checkPassphrase(passphrase); } catch (e) { console.error(e.message); process.exit(1); }

const outDir = path.resolve(process.argv[2] || 'backups');
const admin = await initAdmin();
const db = admin.firestore();

// One entry per run, so the CRM's "النسخ الاحتياطي والبيانات" tab can show this job's history
// next to the manual backups it logs itself (src/services/backupService.js). Never throws: a
// logging failure must not turn a good backup into a failed run, or hide a real failure.
async function logRun(fields) {
  try {
    await db.collection('backups').add({
      type: 'scheduled', source: 'github_actions', at: admin.firestore.FieldValue.serverTimestamp(), ...fields
    });
  } catch (err) {
    console.warn('Could not log backup run to Firestore (non-blocking):', err?.message || err);
  }
}

// { [collectionPath]: [{ id, data }] } — sub-collections appear under their full path
const collections = {};
let total = 0;

// Asking a document for its sub-collections costs a read, so asking every one doubled what the backup reads
async function dumpNested(name, refs) {
  if (GROUPS[name]) return; // their messages come from dumpGroup
  let found = PARENTS.has(name);
  for (let i = 0; i < refs.length && (found || i < SAMPLE); i += 1) {
    for (const sub of await refs[i].listCollections()) { found = true; await dumpCollection(sub); }
  }
}

async function dumpCollection(ref) {
  const docs = [];
  const nested = []; // documents whose sub-collections were not asked about yet
  // Page through so large collections don't load in one request
  let last = null;
  for (;;) {
    let q = ref.orderBy(admin.firestore.FieldPath.documentId()).limit(500);
    if (last) q = q.startAfter(last);
    const snap = await q.get();
    for (const d of snap.docs) {
      docs.push({ id: d.id, data: encodeValue(d.data(), admin) });
      nested.push(d.ref);
    }
    if (snap.size < 500) break;
    last = snap.docs[snap.docs.length - 1];
  }
  collections[ref.path] = docs;
  total += docs.length;
  await dumpNested(ref.id, nested);
}

// A sub-collection found by its own name, without asking each parent for it: WhatsApp messages under clients
async function dumpGroup(id) {
  let last = null;
  for (;;) {
    let q = db.collectionGroup(id).orderBy(admin.firestore.FieldPath.documentId()).limit(500);
    if (last) q = q.startAfter(last);
    const snap = await q.get();
    for (const d of snap.docs) (collections[d.ref.parent.path] ||= []).push({ id: d.id, data: encodeValue(d.data(), admin) });
    total += snap.size;
    if (snap.size < 500) return;
    last = snap.docs[snap.docs.length - 1];
  }
}

try {
  // Raw visitor analytics are left out: they expire anyway (scripts/cleanup-analytics.mjs), hold
  // most of the documents, and re-reading them every night would use up the free plan's daily reads.
  // Daily totals and per-listing counters are still backed up.
  // client_errors (visitors' browser errors) is a log too: it had grown to 10,795 of a backup's 14,879 reads, a fifth
  // of the day's free 50,000, and the CRM shows no data once those run out.
  const SKIP = new Set(['analytics_sessions', 'analytics_visitors', 'client_errors']);
  for (const ref of await db.listCollections()) if (!SKIP.has(ref.id)) await dumpCollection(ref);
  for (const id of Object.values(GROUPS)) await dumpGroup(id);

  const now = new Date();
  const backup = {
    format: 1,
    project: admin.app().options.projectId || process.env.FIREBASE_PROJECT || 'line-c9601',
    createdAt: now.toISOString(),
    collections
  };

  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, `firestore-${now.toISOString().replace(/[:.]/g, '-')}.1lbk`);
  const encrypted = encrypt(backup, passphrase);
  fs.writeFileSync(file, encrypted);

  for (const [name, docs] of Object.entries(collections).sort()) console.log(`${String(docs.length).padStart(6)}  ${name}`);
  console.log(`✔ ${total} documents in ${Object.keys(collections).length} collections → ${path.relative(process.cwd(), file)} (${(encrypted.length / 1024).toFixed(1)} KB, encrypted)`);

  await logRun({
    status: 'success',
    totalDocuments: total,
    collectionsCount: Object.keys(collections).length,
    sizeBytes: encrypted.length,
    fileName: path.basename(file)
  });
  process.exit(0);
} catch (err) {
  console.error(err);
  await logRun({ status: 'failed', error: String(err?.message || err).slice(0, 500) });
  process.exit(1);
}
