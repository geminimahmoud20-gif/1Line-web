// =============================================================
//  Vercel Function: the frequent jobs, started on time by Vercel Cron (vercel.json "crons").
//    GET ?job=followup-reminders | mention-pushes | reassign-unanswered  (api/_job-runner.js)
//  Needs CRON_SECRET (Vercel sends it as a bearer token) and FIREBASE_SERVICE_ACCOUNT. A failed job tells the owner on
//  WhatsApp once a day (the same message as a failed GitHub job, api/_job-alert-core.js).
// =============================================================
process.env.TZ = 'Africa/Cairo'; // a task's hour is written in Cairo time; Vercel's clock is UTC

import admin from 'firebase-admin';
import { cronRefusal } from './_cron-auth.js';
import { isQuotaError, runJob, RUNS } from './_job-runner.js';
import { jobAlert } from './_job-alert-core.js';
import { makeSenders, sendAll } from './_notify-core.js';

export const maxDuration = 120;

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
});

function database() {
  if (!admin.apps.length) {
    let sa;
    try { sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || ''); } catch { return null; }
    if (!sa?.private_key || !sa.client_email) return null;
    admin.initializeApp({ credential: admin.credential.cert(sa), projectId: sa.project_id });
  }
  return admin.firestore();
}

/** Once a day per job: a document that can be created only once. Writing still works when the day's reads are used up */
async function tellOwner(db, job, error) {
  const senders = makeSenders(process.env);
  if (!senders.length) return;
  const day = new Date().toISOString().slice(0, 10);
  try {
    await db.doc(`push_state/_failed_${job}_${day}`).create({ at: new Date().toISOString() });
  } catch { return; }
  const alert = jobAlert({ job, reason: isQuotaError(error) ? 'quota' : 'error' });
  if (alert.status === 200) await sendAll(senders, alert.text);
}

export async function GET(request) {
  const refused = cronRefusal(request.headers.get('authorization'));
  if (refused) return json(refused.status, { error: refused.error });
  const job = new URL(request.url).searchParams.get('job') || '';
  if (!Object.hasOwn(RUNS, job)) return json(400, { error: 'unknown-job' });
  const db = database();
  if (!db) return json(503, { error: 'not-configured' });
  try {
    const { status } = await runJob({ job, by: 'vercel', db, admin });
    return json(200, { ok: true, status });
  } catch (error) {
    console.error(`${job} failed:`, error?.message || error);
    await tellOwner(db, job, error).catch(() => {});
    return json(500, { error: isQuotaError(error) ? 'quota' : 'failed' });
  }
}
