import { db, isFirebaseConfigured } from '../firebase.js';
import { collection, doc, getDocs, limit, orderBy, query, serverTimestamp } from 'firebase/firestore';
import { setDoc } from './offlineWrites.js';

// Decision-pipeline daily snapshots (decision_snapshots/{dateKey}, shape and access in
// firestore.rules): staff read, a lead manager writes. One doc per calendar day, overwritten
// through that same day, then left alone once the date rolls over — a frozen reading.

/** The last `days` snapshots, oldest first (empty when none are saved, or the read isn't allowed). */
export async function loadDecisionSnapshots(days = 14) {
  if (!isFirebaseConfigured() || !db) return [];
  try {
    const snap = await getDocs(query(collection(db, 'decision_snapshots'), orderBy('dateKey', 'desc'), limit(days)));
    return snap.docs.map((d) => d.data()).sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  } catch (e) {
    console.warn('loadDecisionSnapshots failed:', e?.code || e?.message);
    return [];
  }
}

/** true when saved */
export async function saveDecisionSnapshot(dateKey, data, uid = '') {
  if (!isFirebaseConfigured() || !db) return false;
  try {
    await setDoc(doc(db, 'decision_snapshots', dateKey), { ...data, dateKey, updatedAt: serverTimestamp(), updatedBy: String(uid || '') });
    return true;
  } catch (e) {
    console.warn('saveDecisionSnapshot failed:', e?.code || e?.message);
    return false;
  }
}
