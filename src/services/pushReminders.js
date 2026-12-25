import { auth, db, isFirebaseConfigured } from '../firebase.js';
import { doc, getDoc } from 'firebase/firestore';
import { setDoc } from './offlineWrites.js';

// Phone reminders for follow-ups and late replies (Web Push). The hourly job
// (api/_job-reminders.js) creates the VAPID key pair the first time it runs and
// publishes the public half in settings/push; until then the option is not offered.
// Each device's subscription is kept in push_subscriptions/{uid} (own document only).

const MAX_DEVICES = 5;

export const pushSupported = () => typeof window !== 'undefined'
  && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const keyBytes = (b64url) => {
  const pad = '='.repeat((4 - (b64url.length % 4)) % 4);
  const raw = atob((b64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

const loadPublicKey = async () => {
  if (!isFirebaseConfigured() || !db) return '';
  try {
    const snap = await getDoc(doc(db, 'settings', 'push'));
    return snap.exists() ? String(snap.data().vapidPublicKey || '') : '';
  } catch {
    return '';
  }
};

const currentSubscription = async () => {
  try {
    const reg = await navigator.serviceWorker.ready;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
};

/** Tells the page (PushReminderPrompt) that reminders were turned on or off */
const changed = () => window.dispatchEvent(new Event('oneline_push_changed'));

/** Is this device's subscription the one saved for this person? (The server drops dead ones; a shared computer may hold a colleague's.) */
const savedForMe = async (sub) => {
  const uid = auth?.currentUser?.uid;
  if (!uid || !db) return true;
  try {
    const snap = await getDoc(doc(db, 'push_subscriptions', uid));
    return snap.exists() && (snap.data().subs || []).some((s) => s?.endpoint === sub.endpoint);
  } catch {
    return true; // no connection: nothing says it was dropped
  }
};

/** 'unsupported' | 'denied' | 'unavailable' (the job hasn't published its key yet) | 'off' | 'on' */
export async function pushReminderState() {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const sub = Notification.permission === 'granted' ? await currentSubscription() : null;
  if (sub && await savedForMe(sub)) return 'on';
  return (await loadPublicKey()) ? 'off' : 'unavailable';
}

/** Ask for permission, subscribe this device and save it. { ok } or { ok: false, error } */
export async function enablePushReminders({ manager = false, name = '' } = {}) {
  const uid = auth?.currentUser?.uid;
  if (!uid || !db) return { ok: false, error: 'unauthenticated' };
  if (!pushSupported()) return { ok: false, error: 'unsupported' };
  const publicKey = await loadPublicKey();
  if (!publicKey) return { ok: false, error: 'unavailable' };
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return { ok: false, error: 'denied' };
  try {
    const reg = await navigator.serviceWorker.ready;
    // One that is not saved for this person is dead or a colleague's: start a new one
    let sub = await reg.pushManager.getSubscription();
    if (sub && !(await savedForMe(sub))) { await sub.unsubscribe(); sub = null; }
    sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
    const json = sub.toJSON();
    const ref = doc(db, 'push_subscriptions', uid);
    const existing = await getDoc(ref);
    const others = ((existing.exists() && existing.data().subs) || []).filter((s) => s && s.endpoint && s.endpoint !== json.endpoint);
    // merge: the server's digest record in the same document must stay
    await setDoc(ref, { subs: [...others, { endpoint: json.endpoint, keys: json.keys }].slice(-MAX_DEVICES), manager: Boolean(manager), name: String(name).slice(0, 80), updatedAt: new Date().toISOString() }, { merge: true });
    changed();
    return { ok: true };
  } catch {
    return { ok: false, error: 'failed' };
  }
}

/** Stop reminders on this device */
export async function disablePushReminders() {
  const uid = auth?.currentUser?.uid;
  try {
    const sub = await currentSubscription();
    const endpoint = sub?.endpoint;
    if (sub) await sub.unsubscribe();
    if (uid && db && endpoint) {
      const ref = doc(db, 'push_subscriptions', uid);
      const existing = await getDoc(ref);
      if (existing.exists()) {
        await setDoc(ref, { subs: (existing.data().subs || []).filter((s) => s.endpoint !== endpoint), updatedAt: new Date().toISOString() }, { merge: true });
      }
    }
    changed();
    return true;
  } catch {
    return false;
  }
}
