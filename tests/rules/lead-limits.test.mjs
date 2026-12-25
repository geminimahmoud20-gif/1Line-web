// The limits on a salesperson, on visitors' own writes, and on who reads private details.   npm run test:rules
import { test, before, after, beforeEach } from 'node:test';
import fs from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, collection, writeBatch, serverTimestamp } from 'firebase/firestore';
import { claimLeadAtomic } from '../../src/services/leads.js';
import { LIMIT_CASES, ME } from '../unit/_lead-limits.mjs';
import { siteLead } from '../unit/_site-lead.mjs';

let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-1line-limits', firestore: { rules: fs.readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 } });
});
after(() => env.cleanup());
beforeEach(() => env.clearFirestore());
const as = (uid, claims) => env.authenticatedContext(uid, claims).firestore();
// Both kinds of account: the permission list in the token, and an older one with only a role
const sellers = [
  { role: 'sales_agent', staff: true, perms: ['ld.edit', 'ld.phone', 'deal.edit'], desk: 'Sales Team A', name: ME.name },
  { role: 'agent_east', name: ME.name }
];
const manager = { role: 'sales_manager' };
const seed = (path, data) => env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), path), data));
const seedLead = async (lead) => { await seed('leads/l', { ...lead, createdAt: 1 }); await seed('lead_contacts/l', { phone: '01097531864', assignedTo: lead.assignedTo }); };
const change = (db, fields) => {
  const b = writeBatch(db);
  b.set(doc(db, 'leads/l'), fields, { merge: true });
  if ('assignedTo' in fields) b.set(doc(db, 'lead_contacts/l'), { assignedTo: fields.assignedTo }, { merge: true });
  return b.commit();
};

for (const c of LIMIT_CASES) {
  test(`${c.allowed ? 'may' : 'may not'}: ${c.name}`, async () => {
    for (const claims of sellers) {
      await seedLead(c.lead);
      await (c.allowed ? assertSucceeds : assertFails)(change(as(ME.uid, claims), c.change));
    }
    await seedLead(c.lead);
    await assertSucceeds(change(as('u-mgr', manager), c.change));
  });
}

test('the claim button works for a salesperson, on their own team', async () => {
  await seedLead({ name: 'عميل تجربة', status: 'new', assignedTo: 'Unassigned' });
  const res = await claimLeadAtomic('l', ME.name, { db: as(ME.uid, sellers[0]), staffUid: ME.uid, desk: 'Sales Team A' });
  if (!res.ok) throw new Error(res.reason);
});

test('a stage needs a real logged outcome, not any value in the list', async () => {
  for (const [outcomes, check] of [[['x'], assertFails], [[{ id: 'answered', at: '2026-12-25T10:00:00.000Z' }], assertSucceeds]]) {
    await seedLead({ name: 'عميل تجربة', status: 'new', assignedTo: 'Sales Team A' });
    await check(change(as(ME.uid, sellers[0]), { status: 'contacted', outcomes }));
  }
});

test('a visitor\'s own write says nothing only the team or the clock may say', async () => {
  const { phone, whatsapp, email: _e, id: _i, ...bare } = siteLead();
  const send = (over) => {
    const db = env.unauthenticatedContext().firestore();
    const lead = { ...bare, createdAt: serverTimestamp(), ...over };
    const b = writeBatch(db);
    b.set(doc(db, 'leads/v'), lead);
    b.set(doc(db, 'lead_contacts/v'), { phone, whatsapp, assignedTo: lead.assignedTo });
    return b.commit();
  };
  await assertSucceeds(send({}));
  for (const over of [{ ownerUid: 'u-other' }, { ownerName: 'كريم' }, { claimedBy: 'كريم' }, { autoAssigned: true }, { isArchived: true }, { mergedInto: 'x' },
    { firstContactedAt: 'x' }, { outcomes: [] }, { createdAt: '2020-01-01' }, { assignedTo: 'x'.repeat(61) }]) {
    await env.clearFirestore();
    await assertFails(send(over));
  }
});

test('request phones are for managers; a listing\'s private details are for those who sell or edit listings', async () => {
  await seed('request_contacts/demands__d', { kind: 'demands', parentId: 'd', phone: '01097531864' });
  await seed('property_private/p', { notes: 'أقل سعر' });
  const list = (claims) => getDocs(collection(as('u-x', claims), 'request_contacts'));
  await assertSucceeds(list(manager));
  for (const claims of [...sellers, { role: 'viewer' }, { role: 'finance' }]) await assertFails(list(claims));
  const read = (claims) => getDoc(doc(as('u-x', claims), 'property_private/p'));
  for (const claims of [...sellers, manager, { role: 'property_manager' }]) await assertSucceeds(read(claims));
  for (const claims of [{ role: 'viewer' }, { role: 'finance' }]) await assertFails(read(claims));
});
