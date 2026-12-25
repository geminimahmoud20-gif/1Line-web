import { auth, db, isFirebaseConfigured } from '../firebase.js';
import { offlineNow } from '../utils/offlineSession.js';
import { collection, doc, getDocs, limit, query, serverTimestamp } from 'firebase/firestore';
import { setDoc, updateDoc } from './offlineWrites.js';

// Commission payments (CRM → a client's file → العمولة): Firestore `collections`. Finance staff and the super admin
// write, finance viewers read (firestore.rules). Money is recorded online only: a queued copy could be entered twice.

const reasonOf = (error) => (/permission/i.test(String(error?.code || error?.message)) ? 'forbidden' : 'error');
const ready = () => isFirebaseConfigured() && db && auth?.currentUser;

/** { ok, payments } | { ok: false, reason } */
export const loadCommissionPayments = async (max = 5000) => {
  if (!ready()) return { ok: false, reason: 'offline', payments: [] };
  try {
    const snap = await getDocs(query(collection(db, 'collections'), limit(max)));
    return { ok: true, payments: snap.docs.map((d) => ({ ...d.data(), id: d.id })) };
  } catch (error) {
    return { ok: false, reason: reasonOf(error), payments: [] };
  }
};

/** `id` is made once per form, so a second tap writes the same payment again instead of a second one */
export const saveCommissionPayment = async (id, record) => {
  if (!ready() || offlineNow()) return { ok: false, reason: 'offline' };
  try {
    await setDoc(doc(db, 'collections', id), { ...record, createdBy: auth.currentUser.uid, createdAt: serverTimestamp() });
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: reasonOf(error) };
  }
};

export const voidCommissionPayment = async (id, byName = '') => {
  if (!ready() || offlineNow()) return { ok: false, reason: 'offline' };
  try {
    await updateDoc(doc(db, 'collections', id), { voidedAt: serverTimestamp(), voidedBy: auth.currentUser.uid, voidedByName: String(byName).slice(0, 80) });
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: reasonOf(error) };
  }
};
