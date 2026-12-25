// Messages on the company's WhatsApp through the real api/whatsapp-webhook.js against the Firestore + Auth emulators:
// one conversation in the client's own file, whatever Meta repeats, and who may read it.   npm run test:rules
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHmac, generateKeyPairSync } from 'node:crypto';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDocs, setDoc } from 'firebase/firestore';
import { toFirestore } from '../../api/_merge-core.js';
import { plain } from '../../api/_merge-run.js';

const PROJECT = 'line-c9601'; // only the local emulators are touched: every other host throws below
const DOCS = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const AUTH = 'http://127.0.0.1:9099';
const owner = { authorization: 'Bearer owner', 'content-type': 'application/json' };
const realFetch = globalThis.fetch;
let alerts = [];
let writesRefused = false;
let readsRefused = false;

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({ client_email: 'x@y.z', project_id: PROJECT, private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) });
process.env.WHATSAPP_CALLMEBOT = '+201000000000:key';
delete process.env.TURNSTILE_SECRET_KEY;
delete process.env.WHATSAPP_CLOUD_TOKEN;

globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === '127.0.0.1') return realFetch(url, init);
  if (u.hostname === 'oauth2.googleapis.com') return Response.json({ access_token: 'tok', expires_in: 3600 });
  if (u.hostname === 'api.callmebot.com') { alerts.push(u.searchParams.get('text')); return new Response('Message queued'); }
  if (readsRefused && (init.method === 'GET' || /:run/.test(u.pathname)) && u.hostname === 'firestore.googleapis.com') return Response.json({ error: { status: 'RESOURCE_EXHAUSTED' } }, { status: 429 });
  if (writesRefused && /:commit/.test(u.pathname)) return Response.json({ error: { status: 'RESOURCE_EXHAUSTED' } }, { status: 429 });
  const to = { 'firestore.googleapis.com': 'http://127.0.0.1:8080', 'identitytoolkit.googleapis.com': `${AUTH}/identitytoolkit.googleapis.com` }[u.hostname];
  if (!to) throw new Error(`unexpected host ${u.hostname}`);
  // The emulator reads currentDocument.updateTime in a query string as 0: the same guarded write, sent as a commit
  const updateTime = u.searchParams.get('currentDocument.updateTime');
  if (updateTime) {
    const write = {
      update: { name: decodeURIComponent(u.pathname.replace('/v1/', '')), ...JSON.parse(init.body) },
      updateMask: { fieldPaths: u.searchParams.getAll('updateMask.fieldPaths') },
      currentDocument: { updateTime }
    };
    return realFetch(`${DOCS}:commit`, { method: 'POST', headers: owner, body: JSON.stringify({ writes: [write] }) });
  }
  return realFetch(`${to}${u.pathname}${u.search}`, { ...init, headers: { ...init.headers, authorization: 'Bearer owner' } });
};
process.env.WHATSAPP_APP_SECRET = 'app-secret';
const { POST } = await import('../../api/whatsapp-webhook.js');

const put = async (path, data) => {
  const r = await realFetch(`${DOCS}/${path}`, { method: 'PATCH', headers: owner, body: JSON.stringify({ fields: toFirestore(data).mapValue.fields }) });
  assert.ok(r.ok, `${path} ${r.status}`);
};
const read = async (path) => { const r = await realFetch(`${DOCS}/${path}`, { headers: owner }); return r.ok ? plain(await r.json()) : null; };
const list = async (c) => ((await (await realFetch(`${DOCS}/${c}?pageSize=100`, { headers: owner })).json()).documents || []).map(plain);
const addSeller = async (email, name, desk) => {
  const u = await (await realFetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=t`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'pass-1234', displayName: name, returnSecureToken: true }) })).json();
  await realFetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, { method: 'POST', headers: owner, body: JSON.stringify({ localId: u.localId, customAttributes: JSON.stringify({ role: 'sales_agent', staff: true, perms: ['ld.edit', 'ld.phone'], desk }) }) });
  await put(`staff_registry/${u.localId}`, { role: 'sales_agent', desk });
  return u.localId;
};

let n = 0;
const wa = () => `20109753${String(1800 + (n += 1))}`;
const line = (from, text, extra = {}) => ({ from, id: `wamid.${from}.${(n += 1)}`, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text }, ...extra });
const deliver = async (...messages) => {
  const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: '1' }, contacts: [], messages } }] }] });
  const res = await POST(new Request('https://www.1lineestate.com/api/whatsapp-webhook', { method: 'POST', body, headers: { 'x-hub-signature-256': `sha256=${createHmac('sha256', 'app-secret').update(body).digest('hex')}` } }));
  return res.status;
};
const file = async (id, phone, over = {}) => {
  await put(`leads/${id}`, { name: 'منى السيد', status: 'contacted', type: 'buyer', assignedTo: 'Sales Team A', ownerUid: east, ownerName: 'سارة', createdAt: '2026-12-01T10:00:00.000Z', activityLogs: [], ...over });
  await put(`lead_contacts/${id}`, { phone, whatsapp: phone, assignedTo: over.assignedTo || 'Sales Team A' });
};

let east; let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { rules: fs.readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 } });
  await env.clearFirestore();
  await realFetch(`${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
  east = await addSeller('east@wa.test', 'سارة', 'Sales Team A');
});
beforeEach(() => { alerts = []; writesRefused = false; readsRefused = false; });
after(async () => { globalThis.fetch = realFetch; await env.cleanup(); setTimeout(() => process.exit(0), 100); });

test('a new sender: a client with an owner, follow-up tasks and one alert; the next lines join them', async () => {
  const from = wa();
  assert.equal(await deliver(line(from, 'السلام عليكم، عايز شقة')), 200);
  const id = `wa-${from}`;
  const lead = await read(`leads/${id}`);
  assert.equal(lead.ownerUid, east);
  assert.equal(lead.phone, undefined);
  assert.equal((await read(`lead_contacts/${id}`)).assignedTo, 'Sales Team A');
  assert.ok((await list('crm_tasks')).some((t) => t.leadId === id));
  assert.equal(alerts.length, 1);
  assert.equal(await deliver(line(from, 'في سوهاج الجديدة'), line(from, 'بحد أقصى ٢ مليون')), 200);
  assert.equal((await read(`leads/${id}`)).whatsappMessages, 3);
  assert.equal((await list(`leads/${id}/wa_messages`)).length, 3);
  assert.equal(alerts.length, 1, 'not an alert for every line');
});

test('the same message delivered twice, even at the same moment, is one message', async () => {
  const from = wa();
  const m = line(from, 'مكررة');
  const codes = await Promise.all([deliver(m), deliver(m), deliver(m)]);
  assert.deepEqual(codes, [200, 200, 200]);
  assert.equal(await deliver(m), 200);
  assert.equal((await read(`leads/wa-${from}`)).whatsappMessages, 1);
  assert.equal((await list(`leads/wa-${from}/wa_messages`)).length, 1);
});

test('a client who came from the site keeps one file, with their stage and owner; the team gets its link', async () => {
  const from = wa();
  await file('site-1', `+${from}`, { status: 'negotiating' });
  const before_ = (await list('leads')).length;
  assert.equal(await deliver(line(from, 'موافق على السعر')), 200);
  assert.equal((await list('leads')).length, before_);
  const lead = await read('leads/site-1');
  assert.equal(lead.status, 'negotiating');
  assert.equal(lead.lastWhatsAppMessage, 'موافق على السعر');
  assert.equal(alerts.length, 1);
  assert.match(alerts[0], /عميل عندنا بعت واتساب/);
  assert.match(alerts[0], /lead=site-1/);
  assert.match(alerts[0], /المسؤول: سارة/);
});

test('a full database: Meta is asked to send it again, and then it is stored', async () => {
  const from = wa();
  const m = line(from, 'مهمة');
  writesRefused = true;
  assert.equal(await deliver(m), 503);
  writesRefused = false;
  assert.equal(await deliver(m), 200);
  assert.equal((await read(`leads/wa-${from}`)).whatsappMessages, 1);
});

test('reads refused by the daily quota: a known client is not made twice', async () => {
  const from = wa();
  await file('site-3', `+${from}`);
  const m = line(from, 'انا تاني');
  readsRefused = true;
  assert.equal(await deliver(m), 503);
  readsRefused = false;
  assert.equal(await read(`leads/wa-${from}`), null);
  assert.equal(await deliver(m), 200);
  assert.equal((await read('leads/site-3')).whatsappMessages, 1);
});

test('a message that arrives late is counted and changes nothing else', async () => {
  const from = wa();
  await file('site-4', `+${from}`, { status: 'negotiating' });
  await deliver(line(from, 'الجديدة'));
  await deliver(line(from, 'القديمة', { timestamp: String(Math.floor(Date.now() / 1000) - 3600) }));
  const lead = await read('leads/site-4');
  assert.equal(lead.name, 'منى السيد');
  assert.equal(lead.status, 'negotiating');
  assert.equal(lead.ownerUid, east);
  assert.equal(lead.lastWhatsAppMessage, 'الجديدة');
  assert.equal(lead.whatsappMessages, 2);
});

test('who reads a conversation: whoever reads the client; nobody writes one from a browser', async () => {
  const from = wa();
  await file('site-2', `+${from}`);
  await deliver(line(from, 'سر'));
  const seller = (desk) => env.authenticatedContext(`u-${desk.slice(-1)}`, { role: 'sales_agent', staff: true, perms: ['ld.edit', 'ld.phone'], desk }).firestore();
  const messages = (db) => getDocs(collection(db, 'leads/site-2/wa_messages'));
  await assertSucceeds(messages(seller('Sales Team A')));
  await assertFails(messages(seller('Sales Team B')));
  await assertFails(messages(env.unauthenticatedContext().firestore()));
  await assertFails(messages(env.authenticatedContext('visitor', {}).firestore()));
  const boss = env.authenticatedContext('u-boss', { role: 'super_admin', admin: true }).firestore();
  const [m] = (await assertSucceeds(messages(boss))).docs;
  await assertFails(setDoc(doc(boss, `leads/site-2/wa_messages/${m.id}`), { text: 'x' }));
  await assertFails(deleteDoc(doc(seller('Sales Team A'), `leads/site-2/wa_messages/${m.id}`)));
  await assertSucceeds(deleteDoc(doc(boss, `leads/site-2/wa_messages/${m.id}`)));
});
