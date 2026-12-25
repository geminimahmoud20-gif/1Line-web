// The real client service (src/firebaseService.js) against the Firestore + Auth emulators:
// the batches it sends must pass firestore.rules, and each role must get the right merged list.
//   npm run test:rules
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { connectFirestoreEmulator, doc, getDoc } from 'firebase/firestore';
import { connectAuthEmulator, signInWithCustomToken, signOut } from 'firebase/auth';
import { siteLead, HOT_REQUESTS } from '../unit/_site-lead.mjs';

globalThis.localStorage ??= (() => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
})();

const { db, auth } = await import('../../src/firebase.js');
connectFirestoreEmulator(db, '127.0.0.1', 8080);
connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
const svc = await import('../../src/firebaseService.js');

const PROJECT = 'line-c9601'; // the app's own project id; only the local emulator is touched
let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { rules: fs.readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 } });
  await env.clearFirestore();
});
after(async () => { await signOut(auth); await env.cleanup(); setTimeout(() => process.exit(0), 100); });

// The Auth emulator accepts unsigned custom tokens
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const signInAs = async (uid, claims) => {
  await signOut(auth);
  const token = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
    iss: 'test', sub: 'test', aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
    iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600, uid, claims
  })}.`;
  await signInWithCustomToken(auth, token);
};
const raw = async (path) => {
  let data;
  await env.withSecurityRulesDisabled(async (ctx) => { const s = await getDoc(doc(ctx.firestore(), path)); data = s.exists() ? s.data() : null; });
  return data;
};
const nextLeads = (pred) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => { unsub(); reject(new Error('timed out waiting for leads')); }, 8000);
  const unsub = svc.subscribeToLeads((leads, meta) => {
    if (meta?.fromCache || meta?.signedOut || !pred(leads)) return;
    clearTimeout(timer); unsub(); resolve(leads);
  });
});

test('a lead is stored without contacts, which go to lead_contacts', async () => {
  await signInAs('manager-1', { role: 'sales_manager' });
  const saved = await svc.saveLead({ id: 'lead-flow-1', name: 'زائر', phone: '+201012345678', whatsapp: '+201012345678', email: '', status: 'new', assignedTo: 'Sales Team A', notes: 'x' });
  assert.equal(saved.id, 'lead-flow-1');
  const lead = await raw('leads/lead-flow-1');
  const contact = await raw('lead_contacts/lead-flow-1');
  assert.ok(lead, 'lead saved');
  assert.equal(lead.phone, undefined);
  assert.equal(contact.phone, '+201012345678');
  assert.equal(contact.assignedTo, 'Sales Team A');
  await svc.saveLead({ id: 'lead-flow-2', name: 'آخر', phone: '+201099999999', status: 'new', assignedTo: 'Sales Team B' });
});

test('a desk agent gets their lead with its phone merged in, and not the other desk\'s', async () => {
  await signInAs('agent-east-1', { role: 'agent_east' });
  const leads = await nextLeads((l) => l.some((x) => x.id === 'lead-flow-1' && x.phone));
  assert.equal(leads.find((x) => x.id === 'lead-flow-1').phone, '+201012345678');
  assert.equal(leads.some((x) => x.id === 'lead-flow-2'), false);
});

test('a viewer lists leads but receives no phones', async () => {
  await signInAs('viewer-1', { role: 'viewer' });
  const leads = await nextLeads((l) => l.length >= 2);
  assert.ok(leads.every((x) => !x.phone), 'viewer got a phone');
});

test('a manager moves a lead to another desk; the contact follows', async () => {
  await signInAs('manager-1', { role: 'sales_manager' });
  assert.equal(await svc.updateLeadField('lead-flow-1', { assignedTo: 'Sales Team B' }), true);
  assert.equal((await raw('lead_contacts/lead-flow-1')).assignedTo, 'Sales Team B');
  assert.equal(await svc.updateLeadField('lead-flow-1', { whatsapp: '+201000000001', status: 'contacted' }), true);
  // Two people, each on their own older copy: both lines stay, and the stage a colleague moved is not written over
  const mine = { status: 'contacted', activityLogs: [] };
  assert.equal(await svc.updateLeadField('lead-flow-1', { activityLogs: [{ timestamp: '2026-01-01T00:00:00Z', action: 'أول' }], version: 2 }, { base: mine }), true);
  assert.equal(await svc.updateLeadField('lead-flow-1', { status: 'inactive', activityLogs: [{ timestamp: '2026-01-02T00:00:00Z', action: 'تاني' }], version: 2 }, { base: mine }), true);
  const late = await svc.updateLeadField('lead-flow-1', { status: 'site_visit' }, { base: mine });
  assert.deepEqual(late.conflict.fields, ['status']);
  const both = (await svc.fetchLeadById('lead-flow-1')).lead;
  assert.deepEqual([both.status, both.activityLogs.filter((x) => ['أول', 'تاني'].includes(x.action)).map((x) => x.action)], ['inactive', ['تاني', 'أول']]);
  assert.equal(await svc.updateLeadField('lead-flow-1', { status: 'contacted' }), true);
  assert.equal((await raw('lead_contacts/lead-flow-1')).whatsapp, '+201000000001');
  assert.equal((await raw('leads/lead-flow-1')).whatsapp, undefined);
});

test('a manager session migrates an inline (legacy) phone', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const { setDoc } = await import('firebase/firestore');
    await setDoc(doc(ctx.firestore(), 'leads/legacy-1'), { name: 'قديم', phone: '+201055555555', assignedTo: 'Unassigned', createdAt: 1 });
  });
  await signInAs('manager-1', { role: 'sales_manager' });
  const moved = await svc.migrateInlineLeadContacts([{ id: 'legacy-1', _inlineContact: true }]);
  assert.equal(moved, 1);
  assert.equal((await raw('leads/legacy-1')).phone, undefined);
  assert.equal((await raw('lead_contacts/legacy-1')).phone, '+201055555555');
});

const queue = () => JSON.parse(localStorage.getItem('oneline_pending_leads_queue') || '[]');

test('a visitor\'s request never goes straight to the database: without the server it waits on the device', async () => {
  for (const uid of [null, 'client-1']) {
    if (uid) await signInAs(uid, {}); else await signOut(auth);
    for (const hot of HOT_REQUESTS) {
      const id = `hot-${uid}-${hot.type}`;
      await svc.saveLead(siteLead({ ...hot, id, phone: `+20109753${HOT_REQUESTS.indexOf(hot)}${uid ? 1 : 0}864` }));
      assert.equal(await raw(`leads/${id}`), null, id);
      assert.ok(queue().some((l) => l.id === id), `kept: ${id}`);
    }
  }
  localStorage.removeItem('oneline_pending_leads_queue');
});

test('what waits on the device goes to the server on the next visit; one it refuses is kept for later', async () => {
  await signOut(auth);
  localStorage.setItem('oneline_pending_leads_queue', JSON.stringify([
    siteLead({ ...HOT_REQUESTS[0], id: 'queued-1', queuedAt: 1 }),
    siteLead({ id: 'queued-bad', name: 'x' }),
    siteLead({ id: 'queued-down' })
  ]));
  const realFetch = globalThis.fetch;
  globalThis.window = { location: { protocol: 'https:' } };
  globalThis.fetch = async (url, init) => {
    if (url !== '/api/lead') return realFetch(url, init);
    const { id } = JSON.parse(init.body).lead;
    if (id === 'queued-1') return Response.json({ ok: true, id: 'srv-1', handled: true });
    return id === 'queued-bad' ? Response.json({ error: 'bad-name' }, { status: 400 }) : Response.json({ error: 'not-configured' }, { status: 503 });
  };
  try {
    assert.equal(await svc.syncPendingLeads(), 1);
  } finally {
    globalThis.fetch = realFetch;
    delete globalThis.window;
  }
  assert.deepEqual(queue().map((l) => [l.id, l.syncTries]), [['queued-bad', 1], ['queued-down', undefined]], 'a server that is down never uses up its tries');
  localStorage.removeItem('oneline_pending_leads_queue');
});

test('the team still adds a client at the stage they chose', async () => {
  await signInAs('manager-stage', { role: 'sales_manager' });
  const saved = await svc.saveLead(siteLead({ ...HOT_REQUESTS[0], id: 'staff-viewing' }));
  assert.equal(saved.id, 'staff-viewing');
  assert.equal((await raw('leads/staff-viewing')).status, 'contacted');
});

const nextList = (subscribe, pred) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => { unsub?.(); reject(new Error('timed out waiting for list')); }, 8000);
  const unsub = subscribe((list, meta) => {
    if (meta?.fromCache || meta?.error || !pred(list)) return;
    clearTimeout(timer); unsub?.(); resolve(list);
  });
});

test('a demand and a trade-in keep the phone in request_contacts', async () => {
  await signInAs('agent-east-1', { role: 'agent_east' });
  await svc.saveDemand({ id: 'dem-flow-1', clientName: 'مشتري', phone: '+201022222222', whatsapp: '+201022222222', status: 'pending', text_ar: 'شقة' });
  assert.equal((await raw('demands/dem-flow-1')).phone, undefined);
  assert.equal((await raw('request_contacts/demands__dem-flow-1')).phone, '+201022222222');
  const t = await svc.submitIntakeRecord('trade_ins', { name: 'بدل', phone: '+201033333333', country: 'EG', offerType: 'apartment', offerGovernorate: 'sohag', wantType: 'villa', diffMode: 'even' });
  assert.ok(t?.id, 'trade-in saved');
  assert.equal((await raw(`trade_ins/${t.id}`)).phone, undefined);
  assert.equal((await raw(`request_contacts/trade_ins__${t.id}`)).phone, '+201033333333');
});

test('a manager gets request phones merged in, a salesperson the request without one; viewers cannot read them at all', async () => {
  await signInAs('manager-req', { role: 'sales_manager' });
  const forManager = await nextList((cb) => svc.subscribeToIntake('trade_ins', cb), (l) => l.some((r) => r.phone));
  assert.equal(forManager[0].phone, '+201033333333');
  await signInAs('agent-east-1', { role: 'agent_east' });
  const forAgent = await nextList((cb) => svc.subscribeToIntake('trade_ins', cb), (l) => l.length > 0);
  assert.equal(forAgent[0].phone, undefined);
  await signInAs('viewer-1', { role: 'viewer' });
  // Expat / trade-in requests are for the people who follow them up (ld.edit), not viewer/finance
  const denied = await new Promise((resolve) => {
    const timer = setTimeout(() => { unsub?.(); resolve('no-answer'); }, 8000);
    const unsub = svc.subscribeToIntake('trade_ins', (list, meta) => {
      if (meta?.error) { clearTimeout(timer); unsub?.(); resolve(meta.error); }
    });
  });
  assert.equal(denied, 'permission-denied');
});

test('a manager session migrates inline request phones automatically', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const { setDoc } = await import('firebase/firestore');
    await setDoc(doc(ctx.firestore(), 'remote_inspections/old-ri'), { name: 'قديم', phone: '+201044444444', country: 'SA', coverage: ['video'], status: 'new', createdAt: 1 });
  });
  await signInAs('manager-1', { role: 'sales_manager' });
  const list = await nextList((cb) => svc.subscribeToIntake('remote_inspections', cb), (l) => l.some((r) => r.id === 'old-ri' && r.phone));
  assert.equal(list.find((r) => r.id === 'old-ri').phone, '+201044444444');
  for (let i = 0; i < 40 && (await raw('remote_inspections/old-ri')).phone; i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal((await raw('remote_inspections/old-ri')).phone, undefined);
  assert.equal((await raw('request_contacts/remote_inspections__old-ri')).phone, '+201044444444');
});
