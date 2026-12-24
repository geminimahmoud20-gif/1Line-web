// Internal details of a listing: /properties is public, so what the team must not show the site
// (what the owner told us, his lowest price, where the keys are, and whether/until when the listing is exclusive to us)
// is saved in property_private/{id}, a document with the same id that only staff can read (firestore.rules).
import { db, auth, isFirebaseConfigured } from '../firebase.js';
import { doc, getDoc, collection, query, where, getDocs } from 'firebase/firestore';
import { setDoc, deleteDoc } from './offlineWrites.js';
import { cleanExclusive } from '../utils/exclusivity.js';

export const PRIVATE_NOTES_MAX = 3000;

/**
 * The internal details of a listing: { notes, exclusive, exclusiveFrom, exclusiveUntil, assignedAgent } (empty when
 * none are saved), or null when they couldn't be read (so saving never wipes them).
 */
export const loadPropertyPrivateFull = async (propertyId) => {
  if (!propertyId || !isFirebaseConfigured() || !db) return null;
  try {
    const snap = await getDoc(doc(db, 'property_private', String(propertyId)));
    const d = snap.exists() ? snap.data() : {};
    return { notes: String(d.notes || ''), assignedAgent: String(d.assignedAgent || ''), ...cleanExclusive(d) };
  } catch {
    return null;
  }
};

/** The internal notes of a listing: '' when none are saved, null when they couldn't be read (so saving never wipes them) */
export const loadPropertyPrivate = async (propertyId) => {
  const full = await loadPropertyPrivateFull(propertyId);
  return full ? full.notes : null;
};

/** Every exclusive listing's terms in one query: Map(property id → { exclusive, exclusiveFrom, exclusiveUntil }), or null when it couldn't be read */
export const loadExclusiveMap = async () => {
  if (!isFirebaseConfigured() || !db) return null;
  try {
    const snap = await getDocs(query(collection(db, 'property_private'), where('exclusive', '==', true)));
    return new Map(snap.docs.map((d) => [d.id, cleanExclusive(d.data())]));
  } catch {
    return null;
  }
};

/** Every listing with a routed agent in one query: Map(property id → assignedAgent string), or null when it couldn't be read */
export const loadAssignedAgentMap = async () => {
  if (!isFirebaseConfigured() || !db) return null;
  try {
    const snap = await getDocs(query(collection(db, 'property_private'), where('assignedAgent', '!=', '')));
    return new Map(snap.docs.map((d) => [d.id, String(d.data().assignedAgent || '')]));
  } catch {
    return null;
  }
};

/**
 * Saves the internal details. `exclusive` is { exclusive, exclusiveFrom, exclusiveUntil }; `assignedAgent` is who an
 * interest in this unit should route to. The document is removed when none of notes, an exclusive agreement, or an
 * assigned agent remain. Always pass all three: the document is written whole. Returns true when it went through.
 */
export const savePropertyPrivate = async (propertyId, notes, exclusive = null, assignedAgent = '') => {
  if (!propertyId || !isFirebaseConfigured() || !db) return false;
  const text = String(notes || '').trim().slice(0, PRIVATE_NOTES_MAX);
  const terms = exclusive ? cleanExclusive(exclusive) : null;
  const exclusiveOn = Boolean(terms?.exclusive);
  const agent = String(assignedAgent || '').trim().slice(0, 128);
  try {
    const ref = doc(db, 'property_private', String(propertyId));
    if (!text && !exclusiveOn && !agent) await deleteDoc(ref);
    else {
      await setDoc(ref, {
        ...(text ? { notes: text } : {}),
        ...(exclusiveOn ? terms : {}),
        ...(agent ? { assignedAgent: agent } : {}),
        updatedAt: Date.now(),
        updatedBy: String(auth?.currentUser?.displayName || '').slice(0, 80)
      });
    }
    return true;
  } catch (error) {
    console.error('savePropertyPrivate error:', error);
    return false;
  }
};
