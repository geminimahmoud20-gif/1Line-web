#!/usr/bin/env node
// =============================================================
//  Last step of a scheduled job that failed: tells the owner on WhatsApp through api/job-alert.js. The daily backup
//  failed for ten days with nobody knowing, because a red run on GitHub reaches no one.
//    • One message a day while a job is down: silent when the same job already failed earlier today (UTC).
//    • Only Node's own modules, so it still works when the job died while installing its packages.
//  Usage (GitHub Actions, `if: failure()`): node scripts/alert-job-failure.mjs <workflow file name without .yml>
// =============================================================
import crypto from 'node:crypto';
import fs from 'node:fs';
import { AUDIENCE } from '../api/_job-alert-core.js';

const job = process.argv[2] || '';
const { GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: runId, GITHUB_TOKEN: token, GOOGLE_APPLICATION_CREDENTIALS: keyPath, RUNNER_TEMP: temp } = process.env;
const site = process.env.SITE_URL || 'https://www.1lineestate.com';

/** Was today's failure already announced? When GitHub does not answer, no: a second message beats none */
async function alreadyTold() {
  try {
    const since = new Date().toISOString().slice(0, 10); // a rolling window would never message again while a frequent job stays down
    const res = await fetch(`${process.env.GITHUB_API_URL || 'https://api.github.com'}/repos/${repo}/actions/workflows/${job}.yml/runs?status=failure&per_page=20&created=${encodeURIComponent(`>=${since}`)}`, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' }
    });
    if (!res.ok) return false;
    return ((await res.json()).workflow_runs || []).some((r) => String(r.id) !== String(runId));
  } catch {
    return false;
  }
}

function signedToken() {
  const sa = JSON.parse(fs.readFileSync(keyPath, 'utf8'));
  const now = Math.floor(Date.now() / 1000);
  const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${part({ alg: 'RS256', typ: 'JWT', kid: sa.private_key_id })}.${part({ iss: sa.client_email, aud: AUDIENCE, iat: now, exp: now + 300 })}`;
  return `${unsigned}.${crypto.sign('RSA-SHA256', Buffer.from(unsigned), sa.private_key).toString('base64url')}`;
}

if (await alreadyTold()) {
  console.log(`${job} already failed today: no second message`);
} else {
  let log = '';
  try { log = fs.readFileSync(`${temp}/job.log`, 'utf8'); } catch { /* it failed before the job itself started */ }
  const res = await fetch(`${site}/api/job-alert`, {
    method: 'POST',
    headers: { authorization: `Bearer ${signedToken()}`, 'content-type': 'application/json' },
    body: JSON.stringify({ job, reason: /RESOURCE_EXHAUSTED|Quota exceeded/i.test(log) ? 'quota' : 'error', url: `https://github.com/${repo}/actions/runs/${runId}` })
  });
  console.log(`alert: ${res.status}`);
  if (!res.ok) process.exitCode = 1;
}
