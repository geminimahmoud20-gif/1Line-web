import { db, isFirebaseConfigured } from '../firebase.js';
import { collection, doc, getCountFromServer, getDoc, getDocs, query, where, orderBy, limit, documentId, Timestamp } from 'firebase/firestore';
import { fetchLeadById } from './leads.js';
import { addDays, dayOf, eachDay } from '../utils/reportPeriods.js';

// Visitor analytics written by /api/track (see api/_track-core.js). Readable with ld.manage.

const plain = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
const guard = async (fn, fallback) => {
  if (!isFirebaseConfigured() || !db) return { ok: false, reason: 'not-configured', data: fallback };
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    console.warn('analytics read failed:', error?.code || error);
    return { ok: false, reason: error?.code === 'permission-denied' ? 'denied' : 'error', data: fallback };
  }
};

/** Daily counter shards from `fromDay` (YYYY-MM-DD, Cairo) onwards, and before `toDay` when given. */
export const loadAnalyticsDays = (fromDay, toDay) => guard(async () => {
  // A finished day never changes and is up to eight reads, so this visit keeps the days it has read: another period, a
  // comparison or coming back to the report reads only what is new. Yesterday is always read again: a visit open at
  // midnight may still be counted on it.
  const settledBefore = addDays(dayOf(Date.now()), -1);
  const wanted = eachDay(fromDay, toDay ? addDays(toDay, -1) : dayOf(Date.now()));
  const missing = wanted.filter((d) => !finishedDays.has(d));
  const read = new Map();
  if (missing.length) {
    const rows = plain(await getDocs(query(collection(db, 'analytics_daily'), where('date', '>=', missing[0]), where('date', '<=', missing[missing.length - 1]))));
    for (const row of rows) read.set(row.date, [...(read.get(row.date) || []), row]);
    for (const d of missing) if (d < settledBefore) finishedDays.set(d, read.get(d) || []);
  }
  return wanted.flatMap((d) => read.get(d) || finishedDays.get(d) || []);
}, []);
const finishedDays = new Map();

export const loadTopAnalyticsProperties = (max = 15) => guard(async () => plain(await getDocs(
  query(collection(db, 'analytics_properties'), orderBy('views', 'desc'), limit(max))
)), []);

export const loadHotVisitors = (max = 20) => guard(async () => plain(await getDocs(
  query(collection(db, 'analytics_visitors'), orderBy('intent', 'desc'), limit(max))
)), []);

/** How many different visitors were on the site since `sinceMs` (one read per thousand) */
export const countVisitorsSince = (sinceMs) => guard(async () => (await getCountFromServer(
  query(collection(db, 'analytics_visitors'), where('lastSeenAt', '>=', Timestamp.fromMillis(sinceMs)))
)).data().count, null);

/** The client a visitor became: found by the visitor id kept on the client, and followed to the file it was joined to */
export const findVisitorLead = (visitorId) => guard(async () => {
  const snap = await getDocs(query(collection(db, 'leads'), where('analyticsVisitorId', '==', String(visitorId)), limit(10)));
  const rows = plain(snap).filter((l) => !l.isDeleted);
  const open = rows.find((l) => !l.isArchived) || rows[0];
  const id = open?.isArchived && open.mergedInto ? open.mergedInto : open?.id;
  return id ? (await fetchLeadById(id)).lead || null : null;
}, null);

export const loadRecentSessions = (max = 30) => guard(async () => plain(await getDocs(
  query(collection(db, 'analytics_sessions'), orderBy('lastSeenAt', 'desc'), limit(max))
)), []);

/** One visitor's profile and their latest raw event batches (newest first). */
export const loadVisitorJourney = (visitorId, maxBatches = 25) => guard(async () => {
  if (!/^v_[A-Za-z0-9_-]{8,64}$/.test(String(visitorId || ''))) return { profile: null, batches: [] };
  const [profileSnap, batchSnap] = await Promise.all([
    getDoc(doc(db, 'analytics_visitors', visitorId)),
    getDocs(query(collection(db, 'analytics_visitors', visitorId, 'batches'), orderBy(documentId(), 'desc'), limit(maxBatches))),
  ]);
  return {
    profile: profileSnap.exists() ? { id: profileSnap.id, ...profileSnap.data() } : null,
    batches: plain(batchSnap),
  };
}, { profile: null, batches: [] });
