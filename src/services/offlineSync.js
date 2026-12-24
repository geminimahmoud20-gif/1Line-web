// After the connection returns: wait until Firestore has sent everything, then check the changes of pages that were
// closed meanwhile. The server may have refused one (a role changed, a client deleted), and nobody was there to hear it.
import { doc, getDocFromServer, waitForPendingWrites } from 'firebase/firestore';
import { db, isDurable } from '../firebase.js';
import { offlineNow } from '../utils/offlineSession.js';
import { PAGE_ID, readJournal, rejectEntry, removeEntries, unsavedEntries } from '../utils/syncJournal.js';

let running = null;

export const settleQueuedWrites = () => {
  running ||= (async () => {
    if (!db || offlineNow() || !(await isDurable())) return;
    await waitForPendingWrites(db);
    const entries = readJournal().filter((e) => e.state === 'queued' && e.page !== PAGE_ID);
    if (!entries.length) return;
    const docs = new Map();
    for (const path of new Set(entries.flatMap((e) => e.ops.map((o) => o.path)))) {
      try {
        const snap = await getDocFromServer(doc(db, path));
        docs.set(path, snap.exists() ? snap.data() : null);
      } catch (error) {
        if (error?.code !== 'permission-denied') return; // connection dropped again: next time
      }
    }
    const lost = new Set(unsavedEntries(entries, docs).map((e) => e.id));
    lost.forEach((id) => rejectEntry(id, 'not-found-after-sync'));
    removeEntries(entries.filter((e) => !lost.has(e.id)).map((e) => e.id));
  })().catch(() => {}).finally(() => { running = null; });
  return running;
};

/** True when every change reached the server within `ms` */
export const allWritesSent = async (ms = 5000) => {
  if (!db || !(await isDurable())) return true;
  if (offlineNow()) return false;
  return Promise.race([waitForPendingWrites(db).then(() => true, () => false), new Promise((r) => { setTimeout(r, ms, false); })]);
};
