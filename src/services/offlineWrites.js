// =============================================================
//  Firestore's write functions for the CRM services, same names and arguments, that also work without internet.
//  Firestore answers a save only when the server confirms it, so with no connection every «حفظ» waited forever.
//  On a device whose copy of the data survives closing the page (firebase.js → isDurable):
//    • no connection, or no answer in 8 seconds: the change is safe on the device and counts as saved; it is listed
//      as waiting (utils/syncJournal.js) and Firestore sends it when the connection returns.
//    • settings, targets and numbered records don't wait: a stale copy sent hours later would overwrite newer
//      work, so they fail at once and the form says so.
//  A visitor's page has no saved copy: everything passes through unchanged.
// =============================================================
import * as fs from 'firebase/firestore';
import { isDurable } from '../firebase.js';
import { offlineNow } from '../utils/offlineSession.js';
import { addEntry, removeEntries, rejectEntry } from '../utils/syncJournal.js';

const OFFLINE_MS = 250; // long enough for Firestore to refuse a malformed write
const SLOW_MS = 8000;

const CAN_WAIT = new Set([
  'leads', 'lead_contacts', 'demands', 'public_demands', 'request_contacts', 'remote_inspections', 'trade_ins',
  'crm_tasks', 'properties', 'projects', 'property_private', 'property_meta', 'deals', 'contact_intents',
  'crm_notes', 'crm_mentions', 'chats', 'team_directory', 'audit_logs', 'staff_prefs'
]);
const canWait = (ops) => ops.every((o) => CAN_WAIT.has(o.path.split('/')[0]));

/** Runs `write` now; resolves when the server confirms or, on a durable device, when it is safely waiting */
async function send(ops, write) {
  if (!(await isDurable())) return write();
  if (!canWait(ops)) {
    if (offlineNow()) throw Object.assign(new Error('offline'), { code: 'unavailable' });
    return write();
  }
  const result = write().then(() => ({ ok: true }), (error) => ({ ok: false, error }));
  const first = await Promise.race([result, new Promise((r) => { setTimeout(r, offlineNow() ? OFFLINE_MS : SLOW_MS, null); })]);
  if (first) {
    if (!first.ok) throw first.error;
    return undefined;
  }
  const id = addEntry(ops);
  result.then((r) => (r.ok ? removeEntries([id]) : rejectEntry(id, r.error?.code || 'error')));
  return undefined;
}

export const setDoc = (ref, data, ...options) => send([{ type: 'set', path: ref.path, data }], () => fs.setDoc(ref, data, ...options));
export const updateDoc = (ref, data) => send([{ type: 'update', path: ref.path, data }], () => fs.updateDoc(ref, data));
export const deleteDoc = (ref) => send([{ type: 'delete', path: ref.path }], () => fs.deleteDoc(ref));
export const addDoc = async (collectionRef, data) => {
  const ref = fs.doc(collectionRef);
  await send([{ type: 'set', path: ref.path, data }], () => fs.setDoc(ref, data));
  return ref;
};

export const writeBatch = (db) => {
  const batch = fs.writeBatch(db);
  const ops = [];
  const wrapped = {
    set(ref, data, ...options) { ops.push({ type: 'set', path: ref.path, data }); batch.set(ref, data, ...options); return wrapped; },
    update(ref, data) { ops.push({ type: 'update', path: ref.path, data }); batch.update(ref, data); return wrapped; },
    delete(ref) { ops.push({ type: 'delete', path: ref.path }); batch.delete(ref); return wrapped; },
    commit: () => (ops.length ? send(ops, () => batch.commit()) : batch.commit())
  };
  return wrapped;
};
