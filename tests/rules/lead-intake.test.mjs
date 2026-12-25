// A visitor's request through the real api/lead.js against the Firestore + Auth emulators: saved, given to a team and
// a salesperson, and alerted, with nothing left for the visitor's browser to do.   npm run test:rules
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { siteLead, HOT_REQUESTS } from '../unit/_site-lead.mjs';
import { toFirestore } from '../../api/_merge-core.js';
import { plain } from '../../api/_merge-run.js';

const PROJECT = 'line-c9601'; // only the local emulators are touched: every other host throws below
const DOCS = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const AUTH = 'http://127.0.0.1:9099';
const owner = { authorization: 'Bearer owner', 'content-type': 'application/json' };
const realFetch = globalThis.fetch;
let alerts = [];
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
  // The free daily quota: reads refused, writes still accepted
  if (readsRefused && u.hostname === 'firestore.googleapis.com' && (init.method === 'GET' || /:run/.test(u.pathname))) return Response.json({ error: { status: 'RESOURCE_EXHAUSTED' } }, { status: 429 });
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
const { POST } = await import('../../api/lead.js');

const put = async (path, data) => {
  const r = await realFetch(`${DOCS}/${path}`, { method: 'PATCH', headers: owner, body: JSON.stringify({ fields: toFirestore(data).mapValue.fields }) });
  assert.ok(r.ok, `${path} ${r.status}`);
};
const read = async (path) => { const r = await realFetch(`${DOCS}/${path}`, { headers: owner }); return r.ok ? plain(await r.json()) : null; };
const list = async (c) => ((await (await realFetch(`${DOCS}/${c}?pageSize=100`, { headers: owner })).json()).documents || []).map(plain);
const listIds = async (c) => ((await (await realFetch(`${DOCS}/${c}?pageSize=200`, { headers: owner })).json()).documents || []).map((d) => ({ id: d.name.split('/').pop(), ...plain(d) }));
const addSeller = async (email, name, desk) => {
  const u = await (await realFetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=t`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'pass-1234', displayName: name, returnSecureToken: true }) })).json();
  await realFetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, { method: 'POST', headers: owner, body: JSON.stringify({ localId: u.localId, customAttributes: JSON.stringify({ role: 'sales_agent', staff: true, perms: ['ld.edit', 'ld.phone'], desk }) }) });
  await put(`staff_registry/${u.localId}`, { role: 'sales_agent', desk });
  return u.localId;
};
let n = 0;
const phone = () => `+2010975${String(31800 + (n += 1))}`;
const send = async (over) => {
  const p = over.phone || phone();
  const res = await POST(new Request('https://www.1lineestate.com/api/lead', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://www.1lineestate.com', 'x-forwarded-for': `203.0.113.${(n += 1)}` },
    body: JSON.stringify({ lead: siteLead({ ...over, phone: p, whatsapp: p }) })
  }));
  return { status: res.status, ...(await res.json()) };
};

let east; let west;
before(async () => {
  await realFetch(`http://127.0.0.1:8080/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
  await realFetch(`${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
  east = await addSeller('east@intake.test', 'سارة', 'Sales Team A');
  west = await addSeller('west@intake.test', 'كريم', 'Sales Team B');
});
beforeEach(() => { alerts = []; readsRefused = false; });
after(() => { globalThis.fetch = realFetch; setTimeout(() => process.exit(0), 100); });

test('a booked viewing is saved, owned, followed up and alerted in one call', async () => {
  const r = await send({ ...HOT_REQUESTS[0], area: 'new_sohag', assignedTo: 'Sales Team A' });
  assert.equal(r.status, 200);
  assert.equal(r.handled, true);
  const lead = await read(`leads/${r.id}`);
  assert.equal(lead.status, 'new');
  assert.equal(lead.ownerUid, west, 'the team comes from the area, not from the desk the page named');
  assert.equal(lead.assignedTo, 'Sales Team B');
  assert.equal(lead.phone, undefined);
  assert.equal((await read(`lead_contacts/${r.id}`)).assignedTo, 'Sales Team B');
  assert.ok((await list('crm_tasks')).some((t) => t.leadId === r.id), 'follow-up tasks');
  assert.equal(alerts.length, 1);
  assert.match(alerts[0], /طلب معاينة/);
  assert.match(alerts[0], /المسؤول: كريم/);
});

test('an area no team covers goes to whoever has the fewest clients', async () => {
  const r = await send({ area: '', details: {} });
  assert.equal((await read(`leads/${r.id}`)).ownerUid, east);
});

test('a VIP client stays on the VIP team and is still alerted', async () => {
  const r = await send({ budget: 7_000_000 });
  const lead = await read(`leads/${r.id}`);
  assert.equal(lead.assignedTo, 'Dr. Mahmoud Elbaz');
  assert.equal(lead.ownerUid, undefined);
  assert.equal(alerts.length, 1);
});

test('a listing with its own salesperson sends them its requests', async () => {
  await put('property_private/unit-7', { assignedAgent: `user:${east}`, notes: '' });
  const r = await send({ ...HOT_REQUESTS[1], propertyId: 'unit-7', area: 'new_sohag' });
  const lead = await read(`leads/${r.id}`);
  assert.equal(lead.ownerUid, east);
  assert.equal(lead.assignedTo, 'Sales Team A');
});

test('a client with an open file: the request joins it and the team hears about it; an account alone does not', async () => {
  const p = phone();
  await put('leads/open-1', { ownerName: 'سارة', name: 'منى السيد', status: 'negotiating', type: 'buyer', assignedTo: 'Sales Team A', ownerUid: east, createdAt: '2026-12-01T10:00:00.000Z', activityLogs: [] });
  await put('lead_contacts/open-1', { phone: p, whatsapp: p, assignedTo: 'Sales Team A' });
  const r = await send({ ...HOT_REQUESTS[0], phone: p, area: 'new_sohag' });
  assert.equal(r.duplicate, true);
  assert.equal(r.id, 'open-1');
  const open = await read('leads/open-1');
  assert.equal(open.status, 'negotiating', 'the file keeps its stage');
  assert.equal(open.activityLogs[0].kind, 'request');
  assert.equal(alerts.length, 1);
  assert.match(alerts[0], /عميل موجود عندنا/);
  assert.match(alerts[0], /lead=open-1/);
  assert.match(alerts[0], /الفريق: Sales Team A/, 'the open file\'s team, not the new area\'s');
  assert.match(alerts[0], /المسؤول: سارة/);
  alerts = [];
  await send({ type: 'account', phone: p });
  assert.equal(alerts.length, 0);
});

test('a booking and the account made right after it, sent together: one card, one owner, one alert', async () => {
  for (let round = 0; round < 6; round += 1) {
    alerts = [];
    const p = phone();
    const sent = await Promise.all([send({ ...HOT_REQUESTS[0], phone: p }), send({ type: 'account', phone: p })]);
    assert.deepEqual(sent.map((s) => s.status), [200, 200]);
    const ids = (await listIds('lead_contacts')).filter((c) => c.phone === p).map((c) => c.id);
    const cards = await Promise.all(ids.map((id) => read(`leads/${id}`)));
    const open = cards.filter((l) => !l.isArchived);
    assert.equal(cards.length, 2);
    assert.equal(open.length, 1, 'one open card');
    assert.ok(open[0].ownerUid, 'it has an owner');
    assert.equal(open[0].type, 'viewing_request');
    assert.equal(alerts.filter((a) => /طلب معاينة/.test(a)).length, 1, 'the booking is alerted once');
  }
});

test('when the database refuses reads, the request is saved to the shared queue and the team is still alerted', async () => {
  readsRefused = true;
  const r = await send({ ...HOT_REQUESTS[0], area: 'new_sohag' });
  assert.equal(r.status, 200);
  assert.equal(alerts.length, 1);
  assert.match(alerts[0], /طلب معاينة/);
  assert.equal((await read(`leads/${r.id}`)).assignedTo, 'Unassigned');
});

test('a request sent again after a lost answer stays one client, and is alerted once', async () => {
  const p = phone();
  const id = 'lead-1766650000001';
  const first = await send({ phone: p, id });
  const again = await send({ phone: p, id });
  assert.equal(again.status, 200);
  assert.equal(again.id, first.id);
  assert.equal((await listIds('leads')).filter((l) => l.id === first.id).length, 1);
  assert.equal(alerts.length, 1);
  assert.notEqual((await send({ id })).id, first.id, 'someone else in the same moment');
});

test('a buyer request, a video viewing and a swap are saved with the phone apart', async () => {
  const request = async (kind, id, record) => {
    const res = await POST(new Request('https://www.1lineestate.com/api/lead', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://www.1lineestate.com', 'x-forwarded-for': `203.0.113.${(n += 1)}` },
      body: JSON.stringify({ kind, id, record })
    }));
    return { status: res.status, ...(await res.json()) };
  };
  const who = { name: 'منى السيد', phone: phone() };
  for (const [kind, extra] of [
    ['demands', { text_ar: 'شقة', budget: 2000000, status: 'published' }],
    ['remote_inspections', { country: 'السعودية', coverage: ['inside'] }],
    ['trade_ins', { offerType: 'apartment', offerGovernorate: 'sohag', wantType: 'villa', diffMode: 'even' }]
  ]) {
    const id = `visitor-${kind.replace('_', '-')}`;
    const r = await request(kind, id, { ...who, ...extra });
    assert.deepEqual([r.status, r.id], [200, id], kind);
    const saved = await read(`${kind}/${id}`);
    assert.equal(saved.status, kind === 'demands' ? 'pending' : 'new');
    assert.ok(saved.createdAt);
    assert.equal(saved.phone, undefined);
    assert.equal((await read(`request_contacts/${kind}__${id}`)).phone, who.phone);
    assert.equal((await request(kind, id, { ...who, ...extra, name: 'حد تاني' })).status, 200);
    assert.equal((await read(`${kind}/${id}`)).name, who.name, 'the first copy is not overwritten');
  }
  assert.equal((await request('properties', 'x-12345678', who)).status, 400);
});
