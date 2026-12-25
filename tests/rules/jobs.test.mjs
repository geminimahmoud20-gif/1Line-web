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
let refuse = () => false; // a phone the push service does not take a message for right now
webpush.sendNotification = async (sub, body) => {
  if (refuse(sub)) throw Object.assign(new Error('busy'), { statusCode: 503 });
  pushes.push({ to: sub.endpoint, ...JSON.parse(body) });
};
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
const { readTasks, sendReminders } = await import('../../api/_job-reminders.js');
const { tellOwner } = await import('../../api/_push-core.js');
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
  // The digest waits for the office to open (13:00); then one full read an hour
  const digestAt = async () => (await db.doc('push_state/_digest').get()).data()?.at;
  assert.equal(await digestAt(), undefined, 'both runs above were before opening');
  const open = NOW.getTime() + 2 * 3600_000;
  await remind(open);
  await remind(open + 15 * 60_000);
  assert.equal(await digestAt(), new Date(open).toISOString(), 'the run 15 minutes later was a light one');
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

// ── Who is told, and when ──
const quiet = () => {};
const iso = (t) => new Date(t).toISOString();
const remind = (at) => sendReminders({ db, admin, now: new Date(at), log: quiet });
const since = async (fn) => { const n = pushes.length; await fn(); return pushes.slice(n); };
const restFs = async (method, path, payload) => realFetch(`http://127.0.0.1:8080/v1/projects/line-c9601/databases/(default)/documents${path.startsWith(':') ? '' : '/'}${path}`, {
  method, headers: { authorization: 'Bearer owner', 'content-type': 'application/json' }, body: payload ? JSON.stringify(payload) : undefined
});
restFs.projectId = 'line-c9601';
const T0 = Date.parse('2026-12-28T12:00:00.000Z'); // Monday 14:00 in Cairo, the office is open
const min = 60_000;

test('a client given by a manager is announced once, and not to a person who took the client themselves', async () => {
  await db.doc('push_state/_newclients').set({ lastRunAt: iso(T0 - 15 * min) });
  const lead = (over) => ({ name: 'هبة', status: 'contacted', ownerUid: 'u1', ownerName: 'سارة', assignedAt: iso(T0 - 5 * min), ...over });
  await db.doc('leads/byManager').set(lead({ lastEditedUid: 'boss' }));
  await db.doc('leads/byThemself').set(lead({ name: 'علي', lastEditedUid: 'u1' }));
  await db.doc('leads/noPhone').set(lead({ name: 'منى', ownerUid: 'u9', lastEditedUid: 'boss' }));
  const got = await since(() => remind(T0));
  const news = got.filter((p) => /عميل جديد ليك|عملاء جداد/.test(p.title));
  assert.deepEqual(news.map((p) => [p.to, p.title, p.leadId]), [['phone-1', 'عميل جديد ليك: هبة', 'byManager']]);
  assert.equal((await since(() => remind(T0 + 5 * min))).filter((p) => p.leadId === 'byManager').length, 0, 'said once');
});

test('an alert that reached one person but not the other is sent again to the other only', async () => {
  await db.doc('push_subscriptions/u2').set({ name: 'منى', subs: [{ endpoint: 'phone-2', keys: {} }] });
  await db.doc('push_state/_newclients').set({ lastRunAt: iso(T0 + 10 * min) }, { merge: true });
  const lead = (uid) => ({ name: `عميل ${uid}`, status: 'contacted', ownerUid: uid, assignedAt: iso(T0 + 15 * min), lastEditedUid: 'boss' });
  await db.doc('leads/r1').set(lead('u1'));
  await db.doc('leads/r2').set(lead('u2'));
  const mine = (list) => list.filter((p) => ['r1', 'r2'].includes(p.leadId)).map((p) => p.to);
  refuse = (sub) => sub.endpoint === 'phone-2';
  try { assert.deepEqual(mine(await since(() => remind(T0 + 20 * min))), ['phone-1']); } finally { refuse = () => false; }
  assert.equal((await db.doc('push_state/u2').get()).data().pending.length, 1);
  assert.deepEqual(mine(await since(() => remind(T0 + 35 * min))), ['phone-2']);
  assert.deepEqual((await db.doc('push_state/u2').get()).data().pending, []);
  assert.deepEqual(mine(await since(() => remind(T0 + 50 * min))), []);
});

test('the digest keeps to office hours and opens the clients it counts; a task still reminds on a Friday', async () => {
  await db.doc('leads/waiting').set({ name: 'كريم', status: 'contacted', ownerUid: 'u1', nextFollowUpAt: '2026-12-28' });
  const digest = (list) => list.filter((p) => p.tag === 'oneline-digest' && p.to === 'phone-1');
  const friday = Date.parse('2027-01-01T12:00:00.000Z');
  await db.doc('crm_tasks/fri').set(task({ title: 'معاينة الجمعة', dueAt: '2027-01-01T14:10' }));
  const onFriday = await since(() => remind(friday));
  assert.equal(digest(onFriday).length, 0);
  assert.ok(onFriday.some((p) => p.tag === 'task-fri'));
  assert.equal(digest(await since(() => remind('2027-01-02T08:00:00.000Z'))).length, 0, 'Saturday 10:00, before the office opens');
  const [d] = digest(await since(() => remind('2027-01-02T12:00:00.000Z')));
  assert.equal(d.url, '/crm?tab=leads&list=due&who=me');
});

test('the owner of a new client is told at once; at night, and when the phone does not answer, the job tells them', async () => {
  const day = Date.parse('2027-01-03T13:00:00.000Z');
  const tell = (over) => tellOwner({ fs: restFs, id: 'fresh', uid: 'u1', lead: { name: 'ياسر' }, now: day, ...over });
  const [p] = await since(async () => assert.equal(await tell(), 'sent'));
  assert.deepEqual([p.to, p.title, p.url, p.tag], ['phone-1', 'عميل جديد ليك: ياسر', '/crm?lead=fresh', 'lead-fresh']);
  // Another client told later does not wipe the first from the memory
  assert.equal(await tell({ id: 'fresh-2' }), 'sent');
  assert.deepEqual(Object.keys((await db.doc('push_state/_newclients').get()).data().told).filter((k) => k.startsWith('fresh')).sort(), ['fresh', 'fresh-2']);
  assert.equal(await tell({ uid: 'nobody' }), 'no-phone');
  assert.equal((await since(async () => assert.equal(await tell({ now: Date.parse('2027-01-03T23:00:00.000Z') }), 'later'))).length, 0, '01:00 in Cairo');
  assert.equal(await tell({ kind: 'repeat', now: Date.parse('2027-01-03T23:00:00.000Z') }), 'later');
  const morning = await since(() => remind('2027-01-04T06:00:00.000Z'));
  assert.equal(morning.filter((x) => x.title === 'ياسر بعت طلب جديد').length, 1);
});
