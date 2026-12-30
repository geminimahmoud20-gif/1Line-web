// =============================================================
//  Phone notifications (Web Push): sending one message to a person's devices, and telling a salesperson about their
//  client the moment it happens (api/assign.js, api/lead.js) instead of at the next reminder run.
//    • push_subscriptions/{uid}.subs: the person's devices. push_private/vapid: the key pair.
//    • push_state/_newclients.told: { leadId: 'uid|time' }, who already heard about which client. The reminder job
//      (api/_job-reminders.js) tells the rest: assigned by hand, at night, or when the message could not be sent.
//    • push_state/{uid}.pending: messages that did not go out. The same job sends them again.
// =============================================================
import webpush from 'web-push';
import { plain } from './_merge-run.js';
import { toFirestore } from './_merge-core.js';
import { newClientPayload, repeatRequestPayload, toldMark } from '../src/utils/clientPush.js';

export const SUBJECT = 'https://www.1lineestate.com';
/** How long the push service keeps a message for a phone that is off */
export const TTL = { task: 3600, digest: 4 * 3600, event: 12 * 3600 };
const SEND_TIMEOUT_MS = 8000;

/** Phones ring 07:00–22:00 Cairo time; what happens at night waits for the morning */
export const cairoHour = (ms) => Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Africa/Cairo' }).format(ms));
export const phonesMayRing = (ms) => { const h = cairoHour(ms); return h >= 7 && h < 22; };

/** One message to every device of a person: { alive, delivered }. A device that unsubscribed (404/410) is dropped from `alive` */
export async function sendToDevices(subs = [], message, { ttl = TTL.event, urgent = false, who = '' } = {}) {
  const body = JSON.stringify(message);
  const results = await Promise.all(subs.map(async (sub) => {
    try {
      await webpush.sendNotification(sub, body, { TTL: ttl, urgency: urgent ? 'high' : 'normal', timeout: SEND_TIMEOUT_MS });
      return 'sent';
    } catch (err) {
      if (err.statusCode === 404 || err.statusCode === 410) return 'gone';
      console.error(`push failed (${err.statusCode || err.message}) for ${who}`);
      return 'failed';
    }
  }));
  return { alive: subs.filter((_, i) => results[i] !== 'gone'), delivered: results.filter((r) => r === 'sent').length };
}

/**
 * Tells the owner of a client right away. fs(method, path, payload) is the caller's Firestore REST helper.
 * kind 'new': the client was just given to them. kind 'repeat': their client sent another request.
 * → 'sent' | 'no-phone' | 'later' (the reminder job will tell them). Never throws.
 */
export async function tellOwner({ fs, id, uid, lead = {}, kind = 'new', now = Date.now() }) {
  if (!uid || !id) return 'no-phone';
  const message = (kind === 'repeat' ? repeatRequestPayload : newClientPayload)({ ...lead, id }, now);
  // A new client is found by the job on its own; a repeat request has to be left for it
  const later = async () => {
    if (kind === 'repeat') {
      const root = `projects/${fs.projectId}/databases/(default)/documents`;
      await fs('POST', ':commit', {
        writes: [{ transform: { document: `${root}/push_state/${uid}`, fieldTransforms: [{ fieldPath: 'pending', appendMissingElements: { values: [toFirestore({ message, at: new Date(now).toISOString() })] } }] } }]
      });
    }
    return 'later';
  };
  try {
    const subDoc = await fs('GET', `push_subscriptions/${encodeURIComponent(uid)}`);
    const subs = subDoc.ok ? plain(await subDoc.json()).subs : null;
    if (!Array.isArray(subs) || !subs.length) return 'no-phone';
    if (!phonesMayRing(now)) return await later();
    const keyDoc = await fs('GET', 'push_private/vapid');
    const vapid = keyDoc.ok ? plain(await keyDoc.json()) : {};
    if (!vapid.privateKey || !vapid.publicKey) return 'no-phone';
    webpush.setVapidDetails(SUBJECT, vapid.publicKey, vapid.privateKey);
    const { alive, delivered } = await sendToDevices(subs, message, { urgent: true, who: uid });
    if (alive.length !== subs.length) {
      await fs(
        'PATCH',
        `push_subscriptions/${encodeURIComponent(uid)}?updateMask.fieldPaths=subs`,
        { fields: { subs: toFirestore(alive) } }
      ).catch(() => {});
    }
    if (!delivered) return await later();
    if (kind === 'new') {
      const field = `told.\`${id}\``;
      await fs('PATCH', `push_state/_newclients?updateMask.fieldPaths=${encodeURIComponent(field)}`, { fields: { told: toFirestore({ [id]: toldMark(uid, now) }) } });
    }
    return 'sent';
  } catch (err) {
    console.error('push: owner not told', err?.message || err);
    return 'later';
  }
}
