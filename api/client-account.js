// =============================================================
//  Vercel Function: client accounts, shared across devices for "عندي حساب" sign-in.
//    POST { action: 'lookup', phone }  → { ok: true, account } | { ok: true, account: null }
//    POST { action: 'save', account }  → { ok: true } (create-only: never overwrites an existing account)
//    GET  (a super admin's or a role with ld.manage's ID token) → { ok: true, accounts, truncated }: every
//         account, for «حسابات المنصة» in the CRM. ?fresh=1 skips the short server cache.
//  Accounts were previously device-local only (localStorage), so a real customer signing in from a
//  different device/browser always failed. This mirrors the account to Firestore via a service
//  account (firestore.rules denies this collection to every client, so only this function can read
//  or write it) so sign-in can find it from anywhere. The trust model is unchanged: nothing here
//  checks that a number belongs to the person typing it, exactly as before this change.
//
//  Environment: FIREBASE_SERVICE_ACCOUNT (same key as api/lead.js).
// =============================================================
import { SignJWT, importPKCS8, createRemoteJWKSet, jwtVerify, decodeJwt } from 'jose';
import { decodeFields } from './_catalog-core.js';
import { roleOf } from './_team-core.js';
import { toFirestore } from './_merge-core.js';
import { LEGACY_PERMS } from '../src/utils/accessModel.js';
import { createRateLimiter, clientIp } from './_rate-limit.js';

const FIREBASE_PROJECT_ID = 'line-c9601';
const limitIp = createRateLimiter({ max: 30, windowMs: 10 * 60 * 1000 });
const limitPhone = createRateLimiter({ max: 10, windowMs: 10 * 60 * 1000 });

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

// Only this site's pages may post (a browser always sends Origin on a POST fetch)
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

/** Digits only; the same shape `intlPhone()` produces client-side (src/utils/clientAccounts.js) */
function phoneDocId(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15 ? digits : '';
}

// Only what signInClient needs to restore a session — never the verification token or raw email
const PUBLIC_FIELDS = ['id', 'name', 'email', 'whatsapp', 'phone', 'country', 'countryFlag', 'verified', 'verifiedAt', 'verificationMethod', 'role'];

function sanitizeAccount(a) {
  if (!a || typeof a !== 'object') return null;
  const name = String(a.name || '').trim().slice(0, 100);
  const whatsapp = String(a.whatsapp || a.phone || '').trim().slice(0, 25);
  if (!name || !whatsapp) return null;
  return {
    id: String(a.id || '').slice(0, 60),
    name,
    email: String(a.email || '').trim().slice(0, 120),
    whatsapp,
    phone: whatsapp,
    country: String(a.country || '+20').slice(0, 6),
    countryFlag: String(a.countryFlag || '').slice(0, 8),
    verified: true,
    verifiedAt: String(a.verifiedAt || new Date().toISOString()).slice(0, 40),
    verificationMethod: String(a.verificationMethod || 'whatsapp_pending').slice(0, 30),
    role: 'client'
  };
}

// ── The team's list ──────────────────────────────────────────────────────────
const firebaseKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));

/** 'ok' | 'anonymous' (no valid token) | 'forbidden'. The list holds every client's number: lead managers only, as client_downloads */
async function listAccess(request) {
  const idToken = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!idToken) return 'anonymous';
  try {
    const claims = process.env.FIREBASE_AUTH_EMULATOR_HOST
      ? decodeJwt(idToken)
      : (await jwtVerify(idToken, firebaseKeys, { issuer: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`, audience: FIREBASE_PROJECT_ID })).payload;
    // A role saved before permissions moved into the token carries only its name (as in firestore.rules myPerms)
    const role = roleOf(claims);
    const perms = Array.isArray(claims.perms) ? claims.perms : (LEGACY_PERMS[role] || []);
    return role === 'super_admin' || perms.includes('ld.manage') ? 'ok' : 'forbidden';
  } catch {
    return 'anonymous';
  }
}

const LIST_FIELDS = ['id', 'name', 'email', 'whatsapp', 'phone', 'country', 'countryFlag', 'verifiedAt', 'createdAt'];
const PAGE = 300;
const MAX_PAGES = 10;
// Every account is one database read: a list read in the last minutes answers the next screens too
const LIST_TTL_MS = 5 * 60 * 1000;
let listed = { at: 0, body: null };

export async function GET(request) {
  const access = await listAccess(request);
  if (access === 'anonymous') return json(401, { error: 'unauthenticated' });
  if (access !== 'ok') return json(403, { error: 'forbidden' });
  const fresh = new URL(request.url).searchParams.get('fresh') === '1';
  if (!fresh && listed.body && Date.now() - listed.at < LIST_TTL_MS) return json(200, listed.body);
  const sa = serviceAccount();
  if (!sa?.private_key || !sa.client_email) return json(503, { error: 'not-configured' });
  const base = `https://firestore.googleapis.com/v1/projects/${sa.project_id || FIREBASE_PROJECT_ID}/databases/(default)/documents/client_accounts`;
  try {
    const accounts = [];
    let pageToken = '';
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const q = new URLSearchParams({ pageSize: String(PAGE), ...(pageToken ? { pageToken } : {}) });
      LIST_FIELDS.forEach((f) => q.append('mask.fieldPaths', f));
      const res = await fetch(`${base}?${q}`, { headers: { authorization: `Bearer ${await accessToken(sa)}` } });
      // The daily free read quota used up: say so instead of a vague error
      if (res.status === 429) return json(503, { error: 'quota' });
      if (!res.ok) return json(502, { error: 'read-failed' });
      const data = await res.json();
      for (const d of data.documents || []) {
        const full = decodeFields(d.fields);
        accounts.push(Object.fromEntries(LIST_FIELDS.filter((k) => full[k]).map((k) => [k, full[k]])));
      }
      pageToken = data.nextPageToken || '';
      if (!pageToken) break;
    }
    const body = { ok: true, accounts, truncated: Boolean(pageToken) };
    listed = { at: Date.now(), body };
    return json(200, body);
  } catch (error) {
    console.error('client-account list failed:', error?.message || error);
    return json(502, { error: 'read-failed' });
  }
}

export async function POST(request) {
  const sa = serviceAccount();
  if (!sa?.private_key || !sa.client_email) return json(503, { error: 'not-configured' });
  if (!sameSite(request)) return json(403, { error: 'forbidden' });
  const ip = clientIp(request);
  if (limitIp(ip)) return json(429, { error: 'slow-down' });

  let body;
  try { body = await request.json(); } catch { return json(400, { error: 'bad-request' }); }

  const projectId = sa.project_id || FIREBASE_PROJECT_ID;
  const docRoot = `projects/${projectId}/databases/(default)/documents`;

  if (body?.action === 'lookup') {
    const docId = phoneDocId(body.phone);
    if (!docId) return json(400, { error: 'bad-request' });
    if (limitPhone(docId)) return json(429, { error: 'slow-down' });
    try {
      const res = await fetch(`https://firestore.googleapis.com/v1/${docRoot}/client_accounts/${docId}`, {
        headers: { authorization: `Bearer ${await accessToken(sa)}` }
      });
      if (res.status === 404) return json(200, { ok: true, account: null });
      if (!res.ok) return json(502, { error: 'read-failed' });
      const doc = await res.json();
      const full = decodeFields(doc.fields);
      const account = Object.fromEntries(PUBLIC_FIELDS.filter((k) => full[k] !== undefined).map((k) => [k, full[k]]));
      return json(200, { ok: true, account });
    } catch (error) {
      console.error('client-account lookup failed:', error?.message || error);
      return json(502, { error: 'read-failed' });
    }
  }

  if (body?.action === 'save') {
    const clean = sanitizeAccount(body.account);
    if (!clean) return json(400, { error: 'bad-request' });
    const docId = phoneDocId(clean.whatsapp);
    if (!docId) return json(400, { error: 'bad-request' });
    if (limitPhone(docId)) return json(429, { error: 'slow-down' });
    try {
      const fields = Object.fromEntries(Object.entries({ ...clean, createdAt: new Date().toISOString() }).map(([k, v]) => [k, toFirestore(v)]));
      // documentId = the phone: a second registration from another browser with the same number
      // fails (409), it never overwrites the account already on file — same trust boundary as today,
      // just no longer confined to one browser.
      const res = await fetch(`https://firestore.googleapis.com/v1/${docRoot}/client_accounts?documentId=${encodeURIComponent(docId)}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${await accessToken(sa)}`, 'content-type': 'application/json' },
        body: JSON.stringify({ fields })
      });
      if (res.ok || res.status === 409) return json(200, { ok: true });
      console.error('client-account save failed:', res.status, (await res.text()).slice(0, 200));
      return json(502, { error: 'save-failed' });
    } catch (error) {
      console.error('client-account save failed:', error?.message || error);
      return json(502, { error: 'save-failed' });
    }
  }

  return json(400, { error: 'bad-request' });
}
