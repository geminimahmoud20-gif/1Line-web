import { db, isFirebaseConfigured } from '../firebase.js';
import { doc, getDoc, serverTimestamp } from 'firebase/firestore';
import { setDoc } from './offlineWrites.js';

// Department headcount/capacity/budget config (department_ops/current, shape and access in
// firestore.rules): staff read, a lead manager writes. Mirrors crm_goals (services/goals.js).

/** { departments } or null when none are set (or the read is not allowed) */
export async function loadDepartmentOps() {
  if (!isFirebaseConfigured() || !db) return null;
  try {
    const snap = await getDoc(doc(db, 'department_ops', 'current'));
    return snap.exists() ? snap.data() : null;
  } catch (e) {
    console.warn('loadDepartmentOps failed:', e?.code || e?.message);
    return null;
  }
}

/** true when saved */
export async function saveDepartmentOps(departments, uid = '') {
  if (!isFirebaseConfigured() || !db) return false;
  try {
    await setDoc(doc(db, 'department_ops', 'current'), { departments, updatedAt: serverTimestamp(), updatedBy: String(uid || '') });
    return true;
  } catch (e) {
    console.warn('saveDepartmentOps failed:', e?.code || e?.message);
    return false;
  }
}
