// =============================================================
//  The visitor's way to save a request: through /api/lead (server checks: Turnstile, limits, field rules).
//  Returns { status: 'saved', id, duplicate, handled } (handled: the server assigns and alerts too; duplicate: true when the server folded this into an
//  open request of the same client's instead of a fresh one) or { status: 'unavailable', reason } —
//  the caller then keeps it on the device and tries again, or, when the route itself is down, saves
//  straight to Firestore, so a request is never lost because this route, Cloudflare or the network is down.
//  Pure apart from fetch and the token getter, which are injectable: tests/unit/public-lead.test.mjs.
// =============================================================
import { getTurnstileToken } from '../utils/turnstile.js';

/** Server trouble only: the page may then save straight to the database. Anything else waits on the device or is refused */
export const serverIsDown = (reason) => ['no-fetch', 'not-configured', 'captcha-unavailable', 'save-failed', 'forbidden'].includes(reason) || /^http-/.test(reason);
/** The server read the request and will never take it as it is */
export const isRefused = (reason) => /^(bad-|too-)/.test(reason);

export const submitPublicLead = (lead, opts) => send({ lead }, opts);
/** kind: 'demands' | 'remote_inspections' | 'trade_ins' (api/_request-core.js) */
export const submitPublicRequest = (kind, id, record, opts) => send({ kind, ...(id ? { id: String(id) } : {}), record }, opts);

async function send(payload, { fetchImpl = (typeof fetch === 'function' ? fetch : null), getToken = getTurnstileToken } = {}) {
  if (!fetchImpl) return { status: 'unavailable', reason: 'no-fetch' };
  try {
    const token = await getToken();
    const res = await fetchImpl('/api/lead', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...payload, token }),
      keepalive: true // still sent when the visitor is sent on to WhatsApp right after submitting
    });
    let data = null;
    try { data = await res.json(); } catch { /* the site's HTML page: no server functions here */ }
    if (res.ok && data?.ok && data.id) return { status: 'saved', id: String(data.id), duplicate: Boolean(data.duplicate), handled: data.handled === true };
    return { status: 'unavailable', reason: data?.error || `http-${res.status}` };
  } catch {
    return { status: 'unavailable', reason: 'network' };
  }
}
