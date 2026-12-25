// Which team a client goes to. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { routeLeadAutomatically } from '../../src/utils/leadRoutingEngine.js';
import { chooseSeller } from '../../api/_assign-core.js';
import { DEFAULT_ACCESS } from '../../src/utils/accessModel.js';
import { inBackground } from '../../api/_background.js';

const desk = (lead, opts) => routeLeadAutomatically(lead, [], DEFAULT_ACCESS, { rotate: false, ...opts }).assignedTo;
const VIP = 'Dr. Mahmoud Elbaz';

test('words in the notes never choose the team', () => {
  assert.equal(desk({ area: 'new_sohag', propertyType: 'apartment', notes: 'شقة فوق محل تجاري جنب عيادة' }), 'Sales Team B');
  assert.equal(desk({ area: 'new_sohag', notes: 'VIP قريب من شرق' }), 'Sales Team B');
});

test('the kind of unit and what the client offers do', () => {
  for (const t of ['commercial', 'office', 'medical']) assert.equal(desk({ propertyType: t }), 'Sales Management', t);
  assert.equal(desk({ propertyPrice: 4_800_000, offeredPrice: 5_200_000 }), VIP);
  assert.equal(desk({ type: 'investor' }), VIP);
});

test('an area no team covers stays in the shared queue instead of always landing on the first team', () => {
  assert.equal(desk({ area: 'somewhere' }), undefined);
  assert.equal(desk({ area: 'somewhere', assignedTo: 'Unassigned' }), 'Unassigned');
});

test('an area added in the CRM is matched by its name', () => {
  assert.equal(desk({ area: 'area_x1' }, { areas: [{ id: 'area_x1', name_ar: 'شارع الجمهورية' }] }), 'Sales Team A');
});

test('a VIP client waits on the VIP team even when it has no salesperson; others go to the lightest', () => {
  const sellers = [{ uid: 'a', desk: 'Sales Team A' }, { uid: 'b', desk: 'Sales Team B' }];
  assert.equal(chooseSeller({ assignedTo: VIP }, sellers, {}, DEFAULT_ACCESS.teams), null);
  assert.equal(chooseSeller({ assignedTo: 'Unassigned' }, sellers, { a: 4, b: 1 }, DEFAULT_ACCESS.teams).uid, 'b');
  assert.equal(chooseSeller({ assignedTo: VIP }, [{ uid: 'v', desk: VIP }], {}, DEFAULT_ACCESS.teams).uid, 'v');
});

test('background work is handed to the platform when it can hold it, awaited otherwise, and never throws', async () => {
  let done = false;
  await inBackground(async () => { done = true; });
  assert.equal(done, true);
  const key = Symbol.for('@vercel/request-context');
  const held = [];
  globalThis[key] = { get: () => ({ waitUntil: (p) => held.push(p) }) };
  try {
    let release;
    await inBackground(() => new Promise((r) => { release = r; }));
    assert.equal(held.length, 1, 'answered without waiting');
    release();
    await inBackground(async () => { throw new Error('x'); });
    await Promise.all(held);
  } finally { delete globalThis[key]; }
});
