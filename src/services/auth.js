import { db, auth, isFirebaseConfigured } from '../firebase.js';

import { collection, serverTimestamp, doc, onSnapshot } from 'firebase/firestore';
import { addDoc } from './offlineWrites.js';
import { allWritesSent } from './offlineSync.js';
import { canUnlockOffline, deviceOwner, isOfflineReady, lockDevice, markWipe, offlineClaims, offlineNow, rememberClaims, rememberPassword } from '../utils/offlineSession.js';
import { pendingCount } from '../utils/syncJournal.js';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail } from 'firebase/auth';

// ===================== UTILITY =====================

/**
 * Check if Firebase is active and ready.
 */
export const isFirebaseActive = () => {
  return isFirebaseConfigured() && db !== null;
};

export const isFirebaseAuthAvailable = () => isFirebaseConfigured() && auth !== null;

// Admin access comes from the ID token like every other CRM role: { role: 'super_admin', admin: true },
// set server-side (scripts/set-crm-role.mjs, scripts/ensure-admin-claim.mjs). Firestore rules check
// the same claims.
const hasRoleClaim = (claims) => claims.admin === true || typeof claims.role === 'string';
const refreshedFor = new Set();

/**
 * The user's custom claims. A role granted after sign-in only reaches the browser with a new token,
 * so when the cached token carries no role it is refreshed once per account per page load.
 */
export const getUserClaims = async (user) => {
  if (!user) return {};
  // With no connection an expired token can't be renewed: the role the server last gave holds for a few days
  const remembered = offlineClaims(user.uid);
  if (remembered && offlineNow()) return remembered;
  const ask = askClaims(user);
  if (!remembered) return ask;
  let timer;
  const slow = new Promise((resolve) => { timer = setTimeout(resolve, CLAIMS_WAIT_MS, remembered); });
  try {
    return await Promise.race([ask, slow]);
  } catch (error) {
    if (error?.code === 'auth/network-request-failed') return remembered;
    throw error;
  } finally {
    clearTimeout(timer);
  }
};

const CLAIMS_WAIT_MS = 6000;
const askClaims = async (user) => {
  let result = await user.getIdTokenResult();
  if (!hasRoleClaim(result?.claims || {}) && !refreshedFor.has(user.uid)) {
    refreshedFor.add(user.uid);
    result = await user.getIdTokenResult(true);
  }
  const claims = result?.claims || {};
  if (hasRoleClaim(claims)) rememberClaims(user.uid, claims, Date.parse(result.issuedAtTime));
  return claims;
};

const isAdminClaims = (claims) => claims.admin === true || claims.role === 'admin' || claims.role === 'super_admin';

/** The general manager, or an account whose role has «ينشر» (inv.publish): their saves go live */
export const canPublishInventoryUser = async (user) => {
  if (!user) return false;
  try {
    const claims = await getUserClaims(user);
    return isAdminClaims(claims) || canPublishInventory(accessFromClaims(claims).perms);
  } catch {
    return false;
  }
};

export const checkIsAdmin = async (user) => {
  if (!user) return false;
  try {
    return isAdminClaims(await getUserClaims(user));
  } catch {
    return false;
  }
};

import { accessFromClaims, canPublishInventory } from '../utils/accessModel.js';
import { nameFromEmail } from '../utils/assignees.js';

// Staff roles are Firebase custom claims ({ role: 'sales_agent' }), set server-side with
// scripts/set-crm-role.mjs — a user cannot change their own claims. Must match firestore.rules.
export const CRM_STAFF_ROLES = ['sales_manager', 'sales_agent', 'property_manager', 'finance', 'viewer', 'agent_east', 'agent_new_sohag'];

/**
 * Resolves the CRM role for a signed-in user: 'super_admin', a staff role, or null (no CRM access).
 */
export const getCrmRole = async (user) => {
  if (!user) return null;
  try {
    const claims = await getUserClaims(user);
    if (isAdminClaims(claims)) return 'super_admin';
    if (claims.staff === true && claims.role) return claims.role;
    if (CRM_STAFF_ROLES.includes(claims.role)) return claims.role;
    return null;
  } catch {
    return null; // fail closed
  }
};

/**
 * Resolves full structured CRM access (role, desk, perms, flags)
 */
export const getCrmAccess = async (user) => {
  if (!user) return { role: null, desk: '', perms: [], isAdmin: false, isStaff: false };
  try {
    const claims = await getUserClaims(user);
    return accessFromClaims(claims);
  } catch {
    return { role: null, desk: '', perms: [], isAdmin: false, isStaff: false };
  }
};

// ===================== AUDIT LOGS =====================

/**
 * Persist an immutable audit log entry to Firestore (Canonical 9-field forensic schema).
 */
export const logAuditEvent = async ({
  action,
  entityType,
  entityId,
  before = null,
  after = null,
  ipHashOrMetadata = null,
  actionType, 
  targetCollection, 
  targetId, 
  details = {},
  type,
  metadata
}) => {
  // The rules only accept entries whose actor is the signed-in account, so identity always comes
  // from auth.currentUser (the actor/actorId arguments are kept for older callers but not trusted).
  const currentAuthUser = auth?.currentUser;
  if (isFirebaseConfigured() && db && currentAuthUser) {
    try {
      const effectiveActorId = currentAuthUser.uid;
      const effectiveAction = String(action || type || actionType || 'GENERAL_ACTION').toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 64);
      const effectiveEntityType = String(entityType || targetCollection || 'general').slice(0, 64);
      const effectiveEntityId = String(entityId || targetId || 'global').slice(0, 20000);
      const effectiveBefore = before !== undefined ? before : null;
      const effectiveAfter = after !== undefined ? after : null;
      const effectiveMeta = ipHashOrMetadata || metadata || details || {};
      const nowIso = new Date().toISOString();

      const logDoc = {
        // Canonical 9 Fields
        actorId: effectiveActorId,
        action: effectiveAction,
        entityType: effectiveEntityType,
        entityId: effectiveEntityId,
        before: effectiveBefore,
        after: effectiveAfter,
        ipHashOrMetadata: effectiveMeta,
        createdAt: nowIso,

        // Backward-compatibility properties
        type: effectiveAction,
        actionType: effectiveAction,
        targetCollection: effectiveEntityType,
        targetId: effectiveEntityId,
        actorUid: effectiveActorId,
        actorEmail: currentAuthUser.email || '',
        details: effectiveMeta,
        metadata: effectiveMeta,
        timestamp: serverTimestamp()
      };
      const docRef = await addDoc(collection(db, 'audit_logs'), logDoc);
      return { ...logDoc, id: docRef.id };
    } catch (err) {
      console.warn('Audit log write notice:', err);
      return false;
    }
  }
  return false;
};

// ===================== AUTHENTICATION =====================

/**
 * Sign in with email and password using Firebase Auth.
 */
export const loginUser = async (email, password, { replaceOwner = false } = {}) => {
  if (!isFirebaseAuthAvailable()) {
    throw new Error('Firebase Auth is not configured');
  }

  // Another member's unsent changes are still on this device: only their own sign-in can send them
  const owner = deviceOwner();
  const otherOwner = Boolean(owner?.email) && owner.email !== String(email).trim().toLowerCase();
  if (otherOwner && pendingCount() > 0 && !replaceOwner) {
    throw Object.assign(new Error('unsent changes of another member'), { code: 'crm/unsent-changes', email: owner.email, count: pendingCount() });
  }

  const credential = await signInWithEmailAndPassword(auth, email, password);
  const role = await getCrmRole(credential.user);
  if (!role) {
    await signOut(auth);
    // "unauthorized" is matched by the CRM login screen to show the no-access message
    throw new Error('unauthorized: this account has no CRM role');
  }

  // Record audit log entry for successful login
  logAuditEvent({
    actionType: 'CRM_LOGIN_SUCCESS',
    targetCollection: 'users',
    targetId: credential.user.uid,
    actor: { uid: credential.user.uid, email: credential.user.email },
    details: { loginMethod: 'email_password' }
  });

  const switched = Boolean(owner?.uid) && owner.uid !== credential.user.uid;
  if (switched) markWipe();
  await rememberPassword({ uid: credential.user.uid, email, password });
  const token = await credential.user.getIdTokenResult();
  rememberClaims(credential.user.uid, token.claims, Date.parse(token.issuedAtTime));
  // The last member's clients must not stay in this one's list: the page starts again from an empty copy
  return { credential, reload: switched };
};

/**
 * Email a password-reset link (Firebase's own page sets the new password).
 * Resolves the same way whether or not the address has an account, so the login screen never
 * tells a stranger which emails exist. Only a malformed address or rate limiting rejects.
 */
export const requestPasswordReset = async (email, lang = 'ar') => {
  if (!isFirebaseAuthAvailable()) throw new Error('Firebase Auth is not configured');
  auth.languageCode = lang === 'ar' ? 'ar' : 'en';
  try {
    await sendPasswordResetEmail(auth, String(email || '').trim());
  } catch (error) {
    if (error?.code === 'auth/user-not-found') return;
    throw error;
  }
};

/**
 * End the session. Resolves 'locked' (the password opens it again, with or without internet; data and unsent changes
 * stay) or 'signed-out'. On a device that keeps the CRM's data, signing out also erases it, so the caller must load a
 * new page ({ erased: true }).
 *   idle: the auto-lock. Locks whenever this device can be opened again with the password.
 *   A sign-out also only locks while changes are unsent: erasing the device would lose them.
 */
export const endSession = async ({ idle = false } = {}) => {
  if (!isFirebaseAuthAvailable()) return { result: 'signed-out', erased: false };
  const currentUser = auth?.currentUser;
  const keeps = isOfflineReady() && Boolean(currentUser && deviceOwner());
  const canReopen = canUnlockOffline() && Boolean(offlineClaims(currentUser?.uid));
  if (keeps && ((idle && canReopen) || offlineNow() || !(await allWritesSent()))) {
    lockDevice();
    return { result: 'locked', erased: false };
  }
  if (currentUser) {
    // Sent before signing out (afterwards the rules reject it), but never holds logout up for long
    await Promise.race([
      logAuditEvent({ actionType: 'CRM_LOGOUT', targetCollection: 'users', targetId: currentUser.uid }).then(() => allWritesSent(3000)),
      new Promise((resolve) => setTimeout(resolve, 3000))
    ]);
  }
  await signOut(auth);
  if (keeps) markWipe();
  return { result: 'signed-out', erased: keeps };
};

/**
 * Monitor user authentication state changes with rich user profile.
 */
export const monitorAuthState = (callback) => {
  if (!isFirebaseAuthAvailable()) {
    callback(false, null);
    return () => {};
  }

  let stopRevocationWatch = () => {};
  const unsubAuth = onAuthStateChanged(auth, async (user) => {
    stopRevocationWatch();
    stopRevocationWatch = () => {};
    if (!user) {
      callback(false, null);
      return;
    }
    // Fail closed: no recognised role (or a claims error) → no CRM session at all
    const role = await getCrmRole(user);
    if (!role) {
      callback(false, null);
      return;
    }
    // Team and fine-grained permissions come from the same token as the role
    const access = await getCrmAccess(user);
    callback(true, {
      uid: user.uid,
      email: user.email,
      displayName: user.displayName || nameFromEmail(user.email) || 'Admin',
      role,
      perms: access.role ? access.perms : [],
      desk: access.desk || ''
    });
    stopRevocationWatch = watchForcedSignOut(user);
  });
  return () => {
    stopRevocationWatch();
    unsubAuth();
  };
};

export const FORCED_SIGNOUT_KEY = 'oneline_forced_signout';

/**
 * The super admin can sign a member out (or change their role / team, which does the same):
 * /api/team stamps session_revocations/{uid}.at. A session that signed in before that moment
 * ends now, so the member signs in again and picks up their new access.
 */
function watchForcedSignOut(user) {
  if (!db) return () => {};
  let signedInAt = 0;
  user.getIdTokenResult().then((r) => { signedInAt = Date.parse(r.authTime) || 0; }).catch(() => {});
  return onSnapshot(doc(db, 'session_revocations', user.uid), async (snap) => {
    const at = snap.exists() ? snap.data()?.at?.toMillis?.() || 0 : 0;
    if (!at) return;
    if (!signedInAt) {
      try { signedInAt = Date.parse((await user.getIdTokenResult()).authTime) || 0; } catch { return; }
    }
    // 2s slack: the stamp and a sign-in a moment later come from different clocks
    if (at > signedInAt + 2000) {
      try { sessionStorage.setItem(FORCED_SIGNOUT_KEY, '1'); } catch { /* storage unavailable */ }
      try { sessionStorage.removeItem('crm_auth'); } catch { /* storage unavailable */ }
      await signOut(auth).catch(() => {});
      // Access was taken back: nothing of the CRM stays on the device
      if (deviceOwner()) { markWipe(); window.location.reload(); }
    }
  }, () => { /* no doc yet or offline: nothing to do */ });
}
