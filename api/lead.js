// =============================================================
//  Vercel Function: save a request a visitor sent from the website (the public forms).
//    POST { lead, token }   token = a Cloudflare Turnstile token (when Turnstile is set up)
//    POST { kind: 'demands' | 'remote_inspections' | 'trade_ins', id?, record, token } saves one of the other requests
//    → 200 { ok: true, id, handled: true } | 4xx { error } (a rejected request: do not retry) | 5xx / 503 (try the old way)
//  The browser used to write the lead straight into Firestore, which let any script flood the CRM.
//  Here the server checks the visitor (Turnstile, per-address limits, field rules) and writes the lead and
//  its lead_contacts doc in one commit with the service account. The server also picks the team, gives the client to
//  a salesperson and alerts the team, after answering: a visitor who leaves for WhatsApp at once loses none of it.
//
//  Environment (Vercel → Settings → Environment Variables):
//    FIREBASE_SERVICE_ACCOUNT — the service account JSON (same key as api/assign.js)
//    TURNSTILE_SECRET_KEY     — optional: Cloudflare Turnstile secret. Without it the Turnstile check is skipped.
//  Browser side (build time): VITE_TURNSTILE_SITE_KEY — the Turnstile site key.
// =============================================================
import { SignJWT, importPKCS8 } from 'jose';
import { randomBytes } from 'node:crypto';
import { toFirestore } from './_merge-core.js';
import { mergeIntoOpen } from './_merge-run.js';
import { createDistributedRateLimiter, clientIp } from './_rate-limit.js';
import { sanitizePublicLead, verifyTurnstile } from './_lead-core.js';
import { sanitizeRequest } from './_request-core.js';
import { requestDocId } from '../src/utils/requestId.js';
import { routeVisitorLead } from './_route-core.js';
import { inBackground, canRunInBackground } from './_background.js';
import { assignLead } from './assign.js';
import { alertLead } from './notify.js';
import { tellOwner } from './_push-core.js';
import { isAccountLead, isSignupOnly } from '../src/utils/crmLeadViews.js';

const FIREBASE_PROJECT_ID = 'line-c9601';
// The team's alert waits at most this long to learn who got the client
const ASSIGN_WAIT_MS = 6000;
// Many phones share one address on a mobile network
const limitIp = createDistributedRateLimiter({ max: 12, windowMs: 10 * 60 * 1000, prefix: 'rl:ld:ip' });
const limitPhone = createDistributedRateLimiter({ max: 3, windowMs: 10 * 60 * 1000, prefix: 'rl:ld:ph' });
const limitRequestIp = createDistributedRateLimiter({ max: 12, windowMs: 10 * 60 * 1000, prefix: 'rl:ld:req' });
const limitAll = createDistributedRateLimiter({ max: 400, windowMs: 60 * 60 * 1000, prefix: 'rl:ld:all' });

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
});

const serviceAccount = () => {
  try { return JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || ''); } catch { return null; }
};

let cached = { token: null, exp: 0 };
async function accessToken(sa) {
  if (cached.token && Date.now() < cached.exp - 60_000) return cached.token;
  const key = await importPKCS8(sa.private_key, 'RS256');
  const now = Math.floor(Date.now() / 1000);
  const assertion = await new SignJWT({ scope: 'https://www.googleapis.com/auth/datastore' })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(sa.client_email).setAudience('https://oauth2.googleapis.com/token')
    .setIssuedAt(now).setExpirationTime(now + 3600)
    .sign(key);
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion })
  });
  if (!res.ok) throw new Error(`token ${res.status}`);
  const { access_token: token, expires_in: ttl } = await res.json();
  cached = { token, exp: Date.now() + (ttl || 3600) * 1000 };
  return token;
}

// Only this site's pages may post (a browser always sends Origin on a cross-origin or POST fetch)
const sameSite = (request) => {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try {
    const host = new URL(origin).host;
    const allowed = [new URL(request.url).host, ...(process.env.SITE_URL ? [new URL(process.env.SITE_URL).host] : [])];
    return allowed.includes(host) || (host.endsWith('.vercel.app') && host.startsWith('1-line-'));
  } catch {
    return false;
  }
};

const newId = () => randomBytes(15).toString('base64url').slice(0, 20);

export function GET() {
  return json(200, { ok: Boolean(serviceAccount()?.private_key), turnstile: Boolean(process.env.TURNSTILE_SECRET_KEY), background: canRunInBackground() });
}

/** A buyer's request, a video viewing or a swap: the record and its request_contacts doc in one commit */
async function saveRequest({ sa, kind, body }) {
  const clean = sanitizeRequest(kind, body.record);
  if (!clean.ok) return json(400, { error: clean.error });
  // The page follows its buyer request by this id until it is approved
  const asked = String(body.id || '');
  const id = /^[A-Za-z0-9_-]{8,100}$/.test(asked) ? asked : newId();
  const root = `projects/${sa.project_id || FIREBASE_PROJECT_ID}/databases/(default)/documents`;
  const fields = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, toFirestore(v)]));
  try {
    const res = await fetch(`https://firestore.googleapis.com/v1/${root}:commit`, {
      method: 'POST',
      headers: { authorization: `Bearer ${await accessToken(sa)}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        writes: [
          {
            update: { name: `${root}/${kind}/${id}`, fields: fields(clean.record) },
            updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
            currentDocument: { exists: false }
          },
          { update: { name: `${root}/request_contacts/${kind}__${id}`, fields: fields({ kind, parentId: id, ...clean.contact }) }, currentDocument: { exists: false } }
        ]
      })
    });
    if (res.ok || res.status === 409) return json(200, { ok: true, id });
    console.error('lead: request commit', kind, res.status);
  } catch (error) {
    console.error('lead: request failed', kind, error?.message);
  }
  return json(502, { error: 'save-failed' });
}

export async function POST(request) {
  const sa = serviceAccount();
  if (!sa?.private_key || !sa.client_email) return json(503, { error: 'not-configured' });
  if (!sameSite(request)) return json(403, { error: 'forbidden' });
  const ip = clientIp(request);

  let body;
  try { body = await request.json(); } catch { return json(400, { error: 'bad-request' }); }
  const kind = body?.kind;
  // A buyer's request arrives together with its client file: each has its own count
  if ((await (kind ? limitRequestIp : limitIp)(ip)) || (await limitAll('all'))) return json(429, { error: 'slow-down' });

  const captcha = await verifyTurnstile({ secret: process.env.TURNSTILE_SECRET_KEY, token: body?.token, ip });
  if (!captcha.ok) {
    // Turnstile itself unreachable: let the browser fall back rather than lose a real client
    return captcha.error === 'captcha-unavailable' ? json(503, { error: captcha.error }) : json(403, { error: captcha.error });
  }

  if (kind) return saveRequest({ sa, kind, body });

  const clean = sanitizePublicLead(body?.lead);
  if (!clean.ok) return json(400, { error: clean.error });
  // A different reason from the IP/global limit above: this one means the server already has a very
  // recent request from this same phone (so the browser must not fall back to the old, unmerged direct
  // write below on it — that used to leave an orphan duplicate every time someone tapped WhatsApp/Call
  // a few times in a row faster than the limiter's own window).
  const phoneKey = String(clean.contact.phone || clean.contact.whatsapp || '').replace(/\D/g, '').slice(-9);
  // Signing up (and «wants to call») is counted apart, so it never uses up the tries of a real request
  if (phoneKey && (await limitPhone(`${clean.lead.type === 'account' ? 'account:' : ''}${phoneKey}`))) return json(429, { error: 'slow-down-repeat' });

  try {
    const projectId = sa.project_id || FIREBASE_PROJECT_ID;
    const root = `projects/${projectId}/databases/(default)/documents`;
    // The same request sent again (the first answer was lost) lands on its own first copy
    const id = await requestDocId(body.lead) || newId();
    const fields = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, toFirestore(v)]));
    const fs = async (method, path, payload) => fetch(`https://firestore.googleapis.com/v1/${root}${path.startsWith(':') ? '' : '/'}${path}`, {
      method,
      headers: { authorization: `Bearer ${await accessToken(sa)}`, 'content-type': 'application/json' },
      body: payload ? JSON.stringify(payload) : undefined
    });
    fs.projectId = projectId;
    const { lead, unitAgent } = await routeVisitorLead({ fs, lead: clean.lead });
    const desk = lead.assignedTo;
    const res = await fs('POST', ':commit', {
      writes: [
        {
          update: { name: `${root}/leads/${id}`, fields: fields(lead) },
          updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
          currentDocument: { exists: false }
        },
        {
          update: { name: `${root}/lead_contacts/${id}`, fields: fields({ ...clean.contact, assignedTo: desk }) },
          currentDocument: { exists: false }
        }
      ]
    });
    if (res.status === 409) return json(200, { ok: true, id, handled: true });
    if (!res.ok) {
      console.error('lead: commit', res.status);
      return json(502, { error: 'save-failed' });
    }

    // The same client filling a second form while an earlier request of theirs is still open is one
    // client, not two CRM cards (api/_merge-core.js — the rule staff already trigger by hand with
    // «دمج كل المكرر»). Folded in before answering, so the visitor is told they already have a request.
    let duplicateOf = null;
    let savedAt = new Date().toISOString();
    try {
      const commit = await res.json();
      // The database's own time, so of two forms sent together exactly one is the earlier
      savedAt = commit?.writeResults?.[0]?.transformResults?.[0]?.timestampValue || savedAt;
      const setting = await fs('GET', 'settings/automation');
      const mergeOn = setting.ok ? ((await setting.json())?.fields?.mergeRepeat?.booleanValue !== false) : true;
      if (mergeOn) {
        const mergeLead = { ...lead, phone: clean.contact.phone, whatsapp: clean.contact.whatsapp, createdAt: savedAt };
        const doc = { updateTime: commit?.writeResults?.[0]?.updateTime };
        duplicateOf = await mergeIntoOpen({ fs, id, lead: mergeLead, doc });
      }
    } catch (error) {
      console.error('lead: merge check failed', error?.message);
    }
    await inBackground(async () => {
      // The team first, so the alert names who has the client; the alert does not wait for it if that fails
      // or takes long. A request that joined an open file nobody owns yet gets that file an owner.
      // Two forms sent together may each have been saved before the other could be seen: assignLead looks once more.
      let openId = duplicateOf || '';
      const work = (async () => {
        const out = await assignLead({ sa, id: openId || id, merged: Boolean(openId), unitAgent });
        if (!out.into) return out;
        openId = out.into;
        return assignLead({ sa, id: openId, merged: true, unitAgent });
      })().catch((e) => { console.error('lead: assign failed', e?.message); return null; });
      let timer;
      const who = await Promise.race([work, new Promise((r) => { timer = setTimeout(r, ASSIGN_WAIT_MS, null); })]);
      clearTimeout(timer);
      // An account made right after a form joins that form's file: nothing new to tell the team
      // An account made right after a form joins that form's file, and a bare sign-up is not a client yet
      if (!(openId && isAccountLead(lead)) && !isSignupOnly(lead)) {
        const sent = await alertLead(id, {
          data: { ...lead, assignedTo: who?.team || (openId ? '' : desk), ownerName: who?.owner || '' },
          contact: clean.contact, createdAtMs: Date.parse(savedAt), openId
        });
        if (sent && sent.status !== 200) console.error('lead: alert', sent.status);
      }
      const out = await work;
      // Their own client asking again: the owner hears it on the phone (a new client's owner is told by assignLead)
      if (openId && out && !out.assigned && out.ownerUid && !isAccountLead(lead)) await tellOwner({ fs, id: openId, uid: out.ownerUid, lead, kind: 'repeat' });
    }, 'lead: follow-up');
    return json(200, duplicateOf ? { ok: true, id: duplicateOf, duplicate: true, handled: true } : { ok: true, id, handled: true });
  } catch (error) {
    console.error('lead: failed', error?.message);
    return json(502, { error: 'save-failed' });
  }
}
