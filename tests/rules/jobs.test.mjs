// The frequent jobs through the real api/jobs.js against the Firestore + Auth emulators: started once, on Cairo time,
// and without reading everything every 15 minutes.   npm run test:rules
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import webpush from 'web-push';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
process.env.CRON_SECRET = 'job-secret';
process.env.WHATSAPP_CALLMEBOT = '+201000000000:key';
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({ client_email: 'x@y.z', project_id: 'line-c9601', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) });

const pushes = [];
webpush.sendNotification = async (sub, body) => { pushes.push({ to: sub.endpoint, ...JSON.parse(body) }); };
const texts = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const u = new URL(String(url));
  if (u.hostname === 'api.callmebot.com') { texts.push(u.searchParams.get('text')); return new Response('Message queued'); }
  if (u.hostname === '127.0.0.1') return realFetch(url, init);
  return Response.json({ properties: [] });
};

const { GET } = await import('../../api/jobs.js');
const { runJob, claimRun, RUNS } = await import('../../api/_job-runner.js');
const { readTasks } = await import('../../api/_job-reminders.js');
const admin = (await import('firebase-admin')).default;
const call = (job, secret = 'job-secret') => GET(new Request(`https://www.1lineestate.com/api/jobs?job=${job}`, { headers: { authorization: `Bearer ${secret}` } }));

let db;
const NOW = new Date('2026-12-27T10:00:00.000Z'); // Sunday 12:00 in Cairo
const task = (over) => ({ title: 'كلّم العميل', kind: 'call', status: 'open', leadId: '', leadName: 'منى', assigneeUid: 'u1', assigneeName: 'سارة', createdBy: 'u1', createdAt: '2026-12-01T10:00:00.000Z', dueAt: '2027-01-20', ...over });
before(async () => {
  assert.equal((await call('mention-pushes', 'wrong')).status, 401);
  assert.equal((await call('anything')).status, 400);
  await call('mention-pushes'); // connects
  db = admin.firestore();
  await realFetch('http://127.0.0.1:8080/emulator/v1/projects/line-c9601/databases/(default)/documents', { method: 'DELETE' });
  await db.doc('push_subscriptions/u1').set({ name: 'سارة', subs: [{ endpoint: 'phone-1', keys: {} }] });
  const batch = db.batch();
  for (let i = 0; i < 60; i += 1) batch.set(db.doc(`crm_tasks/far${i}`), task());
  batch.set(db.doc('crm_tasks/soon'), task({ title: 'معاينة', dueAt: '2026-12-27T12:10' }));
  batch.set(db.doc('crm_tasks/given'), task({ title: 'هات الأوراق', createdBy: 'boss', createdAt: '2026-12-27T09:50:00.000Z' }));
  batch.set(db.doc('crm_tasks/finished'), task({ status: 'done', dueAt: '2026-12-27T12:10' }));
  await batch.commit();
});
after(async () => { globalThis.fetch = realFetch; await admin.app().delete(); setTimeout(() => process.exit(0), 100); });

test('a task due at 12:10 in Cairo is announced at 12:00, and a task just given too, once each', async () => {
  const run = (now) => runJob({ job: 'followup-reminders', by: 'vercel', db, admin, now, log: () => {} });
  await run(NOW);
  const titles = () => pushes.map((p) => p.title);
  assert.ok(titles().some((t) => t.includes('معاينة')), titles().join(' | '));
  assert.ok(pushes.some((p) => JSON.stringify(p).includes('هات الأوراق')));
  const before15 = pushes.length;
  await run(new Date(NOW.getTime() + 15 * 60_000));
  assert.equal(pushes.length, before15, 'nothing is said twice');
});

test('between two digests only the tasks that can be announced are read', async () => {
  assert.deepEqual((await readTasks(db, NOW, false)).map((t) => t.id).sort(), ['given', 'soon']);
  assert.equal((await readTasks(db, NOW, true)).length, 62);
  assert.equal((await db.doc('push_state/_digest').get()).data().at, NOW.toISOString(), 'the run 15 minutes later was a light one');
});

test('GitHub steps in only when Vercel has stopped', async () => {
  const at = (m) => new Date(NOW.getTime() + m * 60_000);
  assert.equal(await claimRun(db, 'mention-pushes', 'vercel', at(0)), true);
  assert.equal(await claimRun(db, 'mention-pushes', 'github', at(10)), false);
  assert.equal(await claimRun(db, 'mention-pushes', 'vercel', at(2)), false, 'the same start delivered twice');
  assert.equal(await claimRun(db, 'mention-pushes', 'vercel', at(10)), true);
  assert.equal(await claimRun(db, 'mention-pushes', 'github', at(60)), true);
});

test('a failing job tells the owner once a day', async () => {
  const real = RUNS['reassign-unanswered'];
  RUNS['reassign-unanswered'] = async () => { throw Object.assign(new Error('8 RESOURCE_EXHAUSTED: Quota exceeded.'), { code: 8 }); };
  try {
    const first = await call('reassign-unanswered');
    assert.equal(first.status, 500);
    assert.equal((await first.json()).error, 'quota');
    await db.doc('push_state/_run_reassign-unanswered').delete();
    await call('reassign-unanswered');
  } finally { RUNS['reassign-unanswered'] = real; }
  assert.equal(texts.length, 1);
  assert.match(texts[0], /تحويل العملاء/);
});
