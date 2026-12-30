// =============================================================
//  Vercel Function: a scheduled job on GitHub failed → WhatsApp to the company number.
//    POST { job, reason, url } from scripts/alert-job-failure.mjs, signed with the project's service account key.
//  Reads nothing from Firestore: the usual reason a job fails is that the day's reads are used up.
//
//  Any service account of our own Firebase project may sign: GitHub's key need not be the one Vercel holds.
//  Environment: WHATSAPP_CALLMEBOT and/or WHATSAPP_CLOUD_* (as api/notify.js). Without them it answers 503.
// =============================================================
import { createRemoteJWKSet, decodeJwt, jwtVerify } from 'jose';
import { makeSenders, sendAll } from './_notify-core.js';
import { jobAlert, AUDIENCE } from './_job-alert-core.js';
import { createDistributedRateLimiter, clientIp } from './_rate-limit.js';

const limit = createDistributedRateLimiter({ max: 10, windowMs: 60 * 60 * 1000, prefix: 'rl:ja:ip' });
const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
});
const OUR_ACCOUNT = /^[a-z0-9-]+@line-c9601\.iam\.gserviceaccount\.com$/;

const keySets = new Map();
/** Google publishes the public half of every key of a service account, so a rotated key keeps working */
const keysOf = (email) => {
  if (!keySets.has(email)) keySets.set(email, createRemoteJWKSet(new URL(`https://www.googleapis.com/service_accounts/v1/jwk/${encodeURIComponent(email)}`)));
  return keySets.get(email);
};

export async function POST(request) {
  if (await limit(clientIp(request))) return json(429, { error: 'slow-down' });
  const senders = makeSenders(process.env);
  if (!senders.length) return json(503, { error: 'not-configured' });
  try {
    const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const email = String(decodeJwt(token).iss || '');
    if (!OUR_ACCOUNT.test(email)) return json(401, { error: 'unauthenticated' });
    await jwtVerify(token, keysOf(email), {
      issuer: email, audience: AUDIENCE, algorithms: ['RS256'], maxTokenAge: '10m'
    });
  } catch {
    return json(401, { error: 'unauthenticated' });
  }
  let body;
  try { body = await request.json(); } catch { return json(400, { error: 'bad-request' }); }
  const alert = jobAlert(body);
  if (alert.status !== 200) return json(400, { error: 'bad-request' });
  const sent = await sendAll(senders, alert.text);
  return json(sent > 0 ? 200 : 502, { sent });
}
