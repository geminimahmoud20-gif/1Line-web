import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { SignJWT, createLocalJWKSet, jwtVerify } from 'jose';
import { JOBS, AUDIENCE, jobAlert } from '../../api/_job-alert-core.js';
import { endOfDayIso } from '../../src/utils/reminderDigest.js';

const read = (p) => fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const url = 'https://github.com/o/r/actions/runs/5';

test('the message says which job, what stopped and why', () => {
  const quota = jobAlert({ job: 'backup', reason: 'quota', url });
  assert.equal(quota.status, 200);
  assert.match(quota.text, /النسخة الاحتياطية/);
  assert.match(quota.text, /حصة قراءات/);
  assert.ok(quota.text.endsWith(url));
  assert.match(jobAlert({ job: 'backup', reason: 'error' }).text, /خطأ في المهمة/);
});

test('unknown jobs are refused and free text never reaches the message', () => {
  for (const job of ['nope', 'constructor', '__proto__', undefined]) assert.equal(jobAlert({ job }).status, 400);
  assert.equal(jobAlert(null).status, 400);
  const { text } = jobAlert({ job: 'backup', reason: 'click evil.example', url: 'https://evil.example/runs/1' });
  assert.doesNotMatch(text, /evil/);
});

test('every scheduled job that holds the service key reports its failure before the key is removed', () => {
  const files = fs.readdirSync(new URL('../../.github/workflows/', import.meta.url));
  const jobs = files.filter((f) => { const s = read(`.github/workflows/${f}`); return /\bcron:/.test(s) && s.includes('FIREBASE_SERVICE_ACCOUNT'); });
  assert.deepEqual(jobs.map((f) => f.replace('.yml', '')).sort(), Object.keys(JOBS).sort());
  for (const f of jobs) {
    const s = read(`.github/workflows/${f}`);
    const alert = s.indexOf(`node scripts/alert-job-failure.mjs ${f.replace('.yml', '')}\n`);
    assert.ok(alert > 0 && alert < s.indexOf('- name: Remove key'), f);
    assert.match(s, /set -o pipefail/, `${f}: without pipefail, tee hides the failure`);
    assert.match(s, /actions: read/, f);
  }
});

test('a follow-up later today is due today, whichever way its date was saved', () => {
  const now = new Date(2026, 11, 24, 9, 0);
  const bound = endOfDayIso(now.getTime());
  assert.ok('2026-12-24' <= bound);
  assert.ok(new Date(2026, 11, 24, 16, 30).toISOString() <= bound);
  assert.ok(new Date(2026, 11, 25, 9, 0).toISOString() > bound);
});

/** Runs the real script against a local stand-in for GitHub and the site */
async function runScript({ earlier = [], log = '' }) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alert-'));
  fs.writeFileSync(path.join(dir, 'key.json'), JSON.stringify({ client_email: 'job@test.iam', private_key_id: 'k1', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) }));
  fs.writeFileSync(path.join(dir, 'job.log'), log);
  const posts = [];
  const asked = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; }).on('end', () => {
      if (req.method === 'GET') asked.push(new URL(req.url, 'http://x').searchParams.get('created'));
      if (req.method === 'POST') posts.push({ path: req.url, auth: req.headers.authorization, body: JSON.parse(body) });
      res.end(JSON.stringify(req.method === 'POST' ? { sent: 1 } : { workflow_runs: earlier }));
    });
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const child = spawn(process.execPath, ['scripts/alert-job-failure.mjs', 'backup'], {
    env: { PATH: process.env.PATH, GITHUB_API_URL: base, SITE_URL: base, GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '5', GITHUB_TOKEN: 't', GOOGLE_APPLICATION_CREDENTIALS: path.join(dir, 'key.json'), RUNNER_TEMP: dir }
  });
  const code = await new Promise((r) => { child.on('close', r); });
  server.close();
  fs.rmSync(dir, { recursive: true });
  return { code, posts, asked, publicKey };
}

test('the job signs its alert with the service key and names a used-up quota', async () => {
  const { code, posts, publicKey } = await runScript({ earlier: [{ id: 5 }], log: 'Error: 8 RESOURCE_EXHAUSTED: Quota exceeded.' });
  assert.equal(code, 0);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].path, '/api/job-alert');
  assert.deepEqual(posts[0].body, { job: 'backup', reason: 'quota', url });
  const keys = createLocalJWKSet({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' }] });
  await jwtVerify(posts[0].auth.replace('Bearer ', ''), keys, { issuer: 'job@test.iam', audience: AUDIENCE, algorithms: ['RS256'], maxTokenAge: '10m' });
});

test('a job that already failed today does not message again', async () => {
  const { code, posts, asked } = await runScript({ earlier: [{ id: 5 }, { id: 4 }] });
  assert.equal(code, 0);
  assert.equal(posts.length, 0);
  // From the start of the day, never a rolling window: a job that stays down must be reported again tomorrow
  assert.match(asked[0], /^>=\d{4}-\d{2}-\d{2}$/);
});

test('the endpoint sends only what our own service account signed', async (t) => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const email = 'gh@line-c9601.iam.gserviceaccount.com';
  const realFetch = globalThis.fetch;
  const saved = process.env.WHATSAPP_CALLMEBOT;
  t.after(() => { globalThis.fetch = realFetch; if (saved === undefined) delete process.env.WHATSAPP_CALLMEBOT; else process.env.WHATSAPP_CALLMEBOT = saved; });
  const messages = [];
  globalThis.fetch = async (input) => {
    const u = new URL(String(input?.url || input));
    if (u.hostname === 'www.googleapis.com') return Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] });
    if (u.hostname === 'api.callmebot.com') { messages.push(u.searchParams.get('text')); return new Response('queued'); }
    throw new Error(`unexpected request: ${u.hostname}`);
  };
  const { POST } = await import('../../api/job-alert.js');
  const sign = (iss, aud = AUDIENCE, key = privateKey) => new SignJWT({}).setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(iss).setAudience(aud).setIssuedAt().setExpirationTime('5m').sign(key);
  const call = async (token, body = { job: 'backup', reason: 'quota', url }) => (await POST(new Request('https://x/api/job-alert', {
    method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body)
  }))).status;

  delete process.env.WHATSAPP_CALLMEBOT;
  assert.equal(await call(await sign(email)), 503);
  process.env.WHATSAPP_CALLMEBOT = '201000000000:key';
  assert.equal(await call('junk'), 401);
  assert.equal(await call(await sign('a@other-project.iam.gserviceaccount.com')), 401);
  assert.equal(await call(await sign(email, 'another-audience')), 401);
  assert.equal(await call(await sign(email, AUDIENCE, crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey)), 401);
  assert.equal(await call(await sign(email), { job: 'nope' }), 400);
  assert.equal(messages.length, 0);
  assert.equal(await call(await sign(email)), 200);
  assert.equal(messages.length, 1);
});
