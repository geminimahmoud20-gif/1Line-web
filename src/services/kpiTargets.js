import { db, isFirebaseConfigured } from '../firebase.js';
import { doc, getDoc, serverTimestamp } from 'firebase/firestore';
import { setDoc } from './offlineWrites.js';

// The three conversion KPI targets per side (crm_kpi_targets/current, shape and access in
// firestore.rules): staff read them (the KPI screen colours against them), a lead manager writes.

/** { buyer: { key: { good, ok } }, seller: {...} } or null when none are set (or the read is not allowed) */
export async function loadKpiTargets() {
  if (!isFirebaseConfigured() || !db) return null;
  try {
    const snap = await getDoc(doc(db, 'crm_kpi_targets', 'current'));
    return snap.exists() ? snap.data() : null;
  } catch (e) {
    console.warn('loadKpiTargets failed:', e?.code || e?.message);
    return null;
  }
}

/** true when saved */
export async function saveKpiTargets({ buyer, seller }, uid = '') {
  if (!isFirebaseConfigured() || !db) return false;
  try {
    await setDoc(doc(db, 'crm_kpi_targets', 'current'), { buyer, seller, updatedAt: serverTimestamp(), updatedBy: String(uid || '') });
    return true;
  } catch (e) {
    console.warn('saveKpiTargets failed:', e?.code || e?.message);
    return false;
  }
}
