import { db, isFirebaseConfigured } from '../firebase.js';
import { collection, doc, getDocs, onSnapshot, query, where, limit } from 'firebase/firestore';
import { setDoc, addDoc, updateDoc, deleteDoc } from './offlineWrites.js';

// CRM tasks (crm_tasks/{id}, shape and access in firestore.rules). A salesperson subscribes to the tasks
// assigned to them; a manager to everyone's. Changing the assignee is the manager's.

import { mergeTaskLists } from '../utils/tasks.js';

const OPEN_MAX = 1000;
const DONE_MAX = 300;
const RECENT_DONE_DAYS = 14;
const LEGACY_MAX = 500;

/** callback(tasks[], meta) on every change; returns the unsubscribe. `all`: the manager's view of the whole team */
export function subscribeToTasks({ uid, all = false } = {}, callback, onError) {
  if (!isFirebaseConfigured() || !db || !uid) { callback([]); return () => {}; }
  const base = collection(db, 'crm_tasks');

  let active = true;
  let unsubs = [];
  let fellBack = false;

  const stopAll = () => {
    unsubs.forEach((u) => { try { u?.(); } catch { /* ignore */ } });
    unsubs = [];
  };

  const startLegacyFallback = () => {
    if (!active || fellBack) return;
    fellBack = true;
    stopAll();
    const q = all ? query(base, limit(LEGACY_MAX)) : query(base, where('assigneeUid', '==', uid), limit(LEGACY_MAX));
    const u = onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snap) => callback(snap.docs.map((d) => ({ id: d.id, ...d.data() })), { fromCache: snap.metadata.fromCache }),
      (err) => { console.warn('tasks subscription (fallback):', err?.code || err?.message); onError?.(err); callback([]); }
    );
    unsubs.push(u);
  };

  const recentSinceIso = new Date(Date.now() - RECENT_DONE_DAYS * 86_400_000).toISOString();
  const openQ = all
    ? query(base, where('status', '==', 'open'), limit(OPEN_MAX))
    : query(base, where('status', '==', 'open'), where('assigneeUid', '==', uid), limit(OPEN_MAX));
  const doneQ = all
    ? query(base, where('status', '==', 'done'), where('doneAt', '>=', recentSinceIso), limit(DONE_MAX))
    : query(base, where('assigneeUid', '==', uid), where('status', '==', 'done'), where('doneAt', '>=', recentSinceIso), limit(DONE_MAX));

  let openDocs = [];
  let doneDocs = [];
  let openCache = true;
  let doneCache = true;

  const emit = () => {
    if (!active || fellBack) return;
    callback(mergeTaskLists(openDocs, doneDocs), { fromCache: openCache || doneCache });
  };

  const handleErr = (label) => (err) => {
    if (!active || fellBack) return;
    if (err?.code === 'failed-precondition') {
      console.warn(`tasks ${label} missing index — falling back to single query:`, err?.message);
      startLegacyFallback();
      return;
    }
    console.warn(`tasks ${label} subscription:`, err?.code || err?.message);
    onError?.(err);
    callback([]);
  };

  unsubs.push(
    onSnapshot(
      openQ,
      { includeMetadataChanges: true },
      (snap) => {
        openDocs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        openCache = snap.metadata.fromCache;
        emit();
      },
      handleErr('open')
    )
  );
  unsubs.push(
    onSnapshot(
      doneQ,
      { includeMetadataChanges: true },
      (snap) => {
        doneDocs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        doneCache = snap.metadata.fromCache;
        emit();
      },
      handleErr('done')
    )
  );

  return () => { active = false; stopAll(); };
}

/** the new task's id, or null when it was not saved */
export async function addTask(task) {
  if (!isFirebaseConfigured() || !db || !task) return null;
  try {
    const ref = await addDoc(collection(db, 'crm_tasks'), task);
    return ref.id;
  } catch (e) {
    console.warn('addTask failed:', e?.code || e?.message);
    return null;
  }
}

export async function updateTask(id, patch) {
  if (!isFirebaseConfigured() || !db || !id) return false;
  try {
    await updateDoc(doc(db, 'crm_tasks', id), patch);
    return true;
  } catch (e) {
    console.warn('updateTask failed:', e?.code || e?.message);
    return false;
  }
}

export async function removeTask(id) {
  if (!isFirebaseConfigured() || !db || !id) return false;
  try {
    await deleteDoc(doc(db, 'crm_tasks', id));
    return true;
  } catch (e) {
    console.warn('removeTask failed:', e?.code || e?.message);
    return false;
  }
}

/** Create a task under a fixed id (so a second device or a retry writes the same one); true when saved */
export async function addTaskWithId(id, task) {
  if (!isFirebaseConfigured() || !db || !id || !task) return false;
  try {
    await setDoc(doc(db, 'crm_tasks', id), task);
    return true;
  } catch (e) {
    console.warn('addTaskWithId failed:', e?.code || e?.message);
    return false;
  }
}

/** Manager's report: tasks finished since `sinceIso` (the live list holds only the newest few hundred). null on failure */
export async function fetchDoneTasks(sinceIso) {
  if (!isFirebaseConfigured() || !db || !sinceIso) return null;
  try {
    const snap = await getDocs(query(collection(db, 'crm_tasks'), where('doneAt', '>=', sinceIso), limit(3000)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (e) {
    console.warn('fetchDoneTasks failed:', e?.code || e?.message);
    return null;
  }
}
