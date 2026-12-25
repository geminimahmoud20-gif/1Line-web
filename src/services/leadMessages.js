import { auth, db, isFirebaseConfigured } from '../firebase.js';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';

// What a client wrote on the company's WhatsApp: leads/<id>/wa_messages, written only by api/whatsapp-webhook.js.
// Read when the client's «واتساب» tab opens, the newest first.

/**
 * { ok, messages: [{ id, text, type, at, dir }] (oldest first), more } or { ok: false, reason }.
 * `ids`: the client and the records merged into them. A merged record this member may not read is left out;
 * the client's own must be readable.
 */
export const loadLeadMessages = async (ids = [], max = 60) => {
  if (!isFirebaseConfigured() || !db || !auth?.currentUser || !ids.length) return { ok: false, reason: 'offline', messages: [] };
  const read = (id) => getDocs(query(collection(db, 'leads', String(id), 'wa_messages'), orderBy('at', 'desc'), limit(max)))
    .then((snap) => snap.docs.map((d) => ({ ...d.data(), id: d.id, at: d.data().at?.toMillis?.() || 0 })));
  try {
    const [own, ...merged] = await Promise.all(ids.slice(0, 8).map((id, i) => (i === 0 ? read(id) : read(id).catch(() => []))));
    const all = [...own, ...merged.flat()].sort((a, b) => b.at - a.at);
    return { ok: true, messages: all.slice(0, max).reverse(), more: all.length > max || own.length === max };
  } catch (error) {
    return { ok: false, reason: /permission/i.test(String(error?.code || error?.message)) ? 'forbidden' : 'error', messages: [] };
  }
};
