// A team member leaves: their clients and tasks move, through the real handler of api/team.js.   npm run test:rules
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { toFirestore } from '../../api/_merge-core.js';
import { plain } from '../../api/_merge-run.js';
import { teamStore, staffRegistry, accessStore, handleTeam } from '../../api/_team-core.js';

process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
const { authCaller, firestoreCaller } = await import('../../api/team.js');
const P = 'line-c9601';
const DOCS = `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${P}/databases/(default)/documents`;
const owner = { authorization: 'Bearer owner', 'content-type': 'application/json' };
const fs = firestoreCaller({ project_id: P });
const store = teamStore(authCaller({ project_id: P }), staffRegistry(fs), accessStore(fs), fs);
const put = (all) => fetch(`${DOCS}:commit`, {
  method: 'POST', headers: owner,
  body: JSON.stringify({ writes: Object.entries(all).map(([path, d]) => ({ update: { name: `projects/${P}/databases/(default)/documents/${path}`, fields: toFirestore(d).mapValue.fields } })) })
}).then((r) => assert.ok(r.ok, String(r.status)));
const read = async (path) => { const r = await fetch(`${DOCS}/${path}`, { headers: owner }); return r.ok ? plain(await r.json()) : null; };
let boss; let sara; let karim;
const call = (body) => handleTeam({ method: 'POST', body, callerUid: boss, store });

beforeEach(async () => {
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${P}/databases/(default)/documents`, { method: 'DELETE' });
  await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/emulator/v1/projects/${P}/accounts`, { method: 'DELETE', headers: owner });
  boss = await store.createUser('boss@h.test', 'المدير');
  await store.updateUser(boss, { claims: { role: 'super_admin', admin: true } });
  sara = (await call({ action: 'add', email: 'sara@h.test', role: 'sales_agent', name: 'سارة', desk: 'Sales Team A' })).body.uid;
  karim = (await call({ action: 'add', email: 'karim@h.test', role: 'sales_agent', name: 'كريم', desk: 'Sales Team B' })).body.uid;
  const lead = { name: 'عميل', status: 'contacted', assignedTo: 'Sales Team A', ownerUid: sara, ownerName: 'سارة', claimedBy: 'سارة', version: 3, activityLogs: [{ action: 'قديم' }] };
  const contact = { phone: '01097531864', assignedTo: 'Sales Team A' };
  await put({
    'leads/open': lead, 'lead_contacts/open': contact,
    'leads/won': { ...lead, status: 'closed' }, 'lead_contacts/won': contact,
    'leads/hidden': { ...lead, isArchived: true }, 'lead_contacts/hidden': contact,
    'leads/old': { ...lead, phone: '01097531864' },
    'leads/other': { ...lead, ownerUid: karim, ownerName: 'كريم' }, 'lead_contacts/other': contact,
    'crm_tasks/t1': { title: 'اتصال', status: 'open', assigneeUid: sara, assigneeName: 'سارة' },
    'crm_tasks/t2': { title: 'اتصال', status: 'done', assigneeUid: sara, assigneeName: 'سارة' }
  });
});

test('to a colleague: open clients with their phones, and open tasks; finished ones keep the name', async () => {
  const r = await call({ action: 'handover', uid: sara, to: karim });
  assert.deepEqual(r.body, { ok: true, moved: { leads: 2, tasks: 1, left: 0 } });
  const open = await read('leads/open');
  assert.deepEqual([open.ownerUid, open.ownerName, open.assignedTo, open.version], [karim, 'كريم', 'Sales Team B', 4]);
  assert.match(open.activityLogs[0].action, /من سارة إلى كريم/);
  assert.equal(open.activityLogs[1].action, 'قديم');
  assert.equal((await read('lead_contacts/open')).assignedTo, 'Sales Team B');
  assert.equal((await read('lead_contacts/open')).phone, '01097531864');
  assert.equal((await read('leads/old')).ownerUid, karim, 'a record with no contact document moves too');
  assert.equal(await read('lead_contacts/old'), null);
  for (const id of ['won', 'hidden']) assert.equal((await read(`leads/${id}`)).ownerUid, sara, id);
  assert.equal((await read('crm_tasks/t1')).assigneeUid, karim);
  assert.equal((await read('crm_tasks/t2')).assigneeUid, sara);
});

test('to the team\'s queue: nobody has the client, and the tasks go to the manager', async () => {
  assert.equal((await call({ action: 'handover', uid: sara, to: 'team' })).body.moved.leads, 2);
  const open = await read('leads/open');
  assert.deepEqual([open.ownerUid, open.ownerName, open.claimedBy, open.assignedTo], [null, null, null, 'Sales Team A']);
  assert.equal((await read('crm_tasks/t1')).assigneeUid, boss);
});

test('works after the account was stopped; not to someone stopped, to nobody known, or for oneself', async () => {
  await call({ action: 'disable', uid: sara });
  assert.equal((await call({ action: 'handover', uid: sara, to: 'team' })).status, 200);
  assert.equal((await call({ action: 'handover', uid: karim, to: sara })).status, 400);
  assert.equal((await call({ action: 'handover', uid: karim, to: 'ghost-uid' })).status, 400);
  assert.equal((await call({ action: 'handover', uid: boss, to: karim })).status, 409);
});

test('a removed team\'s clients all move, more than one page of them', async () => {
  const many = {};
  for (let i = 0; i < 230; i += 1) many[`leads/m${i}`] = { name: 'عميل', status: 'new', assignedTo: 'Sales Advisor Team' };
  await put(many);
  const r = await call({ action: 'delete_team', teamId: 'Sales Advisor Team', fallbackTeamId: 'Sales Team B' });
  assert.equal(r.body.migratedLeads, 230);
  assert.equal((await read('leads/m229')).assignedTo, 'Sales Team B');
});
