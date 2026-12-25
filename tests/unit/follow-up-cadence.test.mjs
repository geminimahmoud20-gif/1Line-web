import test from 'node:test';
import assert from 'node:assert/strict';
import { cadenceTasks, cairoDay, CADENCE_STEPS } from '../../src/utils/followUpCadence.js';

const NOW = Date.parse('2026-11-13T10:00:00Z'); // noon in Cairo
const lead = { id: 'lead-1', name: '  أحمد   عبد العال   الباز ', phone: '01000000000' };
const seller = { uid: 'u-seller', name: 'منى' };

test('a new client gets three follow-up tasks for the owner, spread over the first week', () => {
  const list = cadenceTasks({ lead, seller, now: NOW });
  assert.equal(list.length, CADENCE_STEPS.length);
  assert.deepEqual(list.map((x) => x.task.dueAt), ['2026-11-13', '2026-11-14', '2026-11-16']);
  assert.deepEqual(list.map((x) => x.task.kind), ['call', 'whatsapp', 'call']);
  assert.equal(list[0].task.priority, 'high');
  assert.ok(list.every((x) => x.task.assigneeUid === 'u-seller' && x.task.status === 'open' && x.task.leadId === 'lead-1'));
});

test('ids are fixed per client and step, so a retry never makes them twice', () => {
  const a = cadenceTasks({ lead, seller, now: NOW }).map((x) => x.id);
  const b = cadenceTasks({ lead, seller, now: NOW + 5000 }).map((x) => x.id);
  assert.deepEqual(a, ['cad-lead-1-1', 'cad-lead-1-2', 'cad-lead-1-3']);
  assert.deepEqual(a, b);
});

test('a task names the client by his first two names and carries no phone; it fits the stored shape', () => {
  const [{ task }] = cadenceTasks({ lead, seller, now: NOW });
  assert.match(task.title, /أحمد عبد/);
  assert.ok(!task.title.includes('الباز'));
  assert.ok(!JSON.stringify(task).includes('0100'));
  assert.ok(task.title.length <= 140);
  // exactly the keys the crm_tasks rule allows
  assert.deepEqual(Object.keys(task).sort(), ['assigneeName', 'assigneeUid', 'createdAt', 'createdBy', 'createdByName', 'doneAt', 'doneBy', 'dueAt', 'kind', 'leadId', 'leadName', 'note', 'priority', 'status', 'title', 'updatedAt'].sort());
  assert.equal(task.createdBy, 'system');
});

test('nothing without a client id or an owner; days are Egypt days', () => {
  assert.deepEqual(cadenceTasks({ lead: {}, seller, now: NOW }), []);
  assert.deepEqual(cadenceTasks({ lead, seller: {}, now: NOW }), []);
  // 22:30 UTC is already the next day in Cairo (UTC+2 in winter)
  assert.equal(cairoDay(Date.parse('2026-11-13T22:30:00Z')), '2026-11-14');
  assert.equal(cadenceTasks({ lead: { id: 'x' }, seller, now: NOW })[0].task.leadName, 'العميل');
});

import { leadsNeedingCadence } from '../../src/utils/followUpCadence.js';
test('a new untouched client owned by me with no tasks needs the cadence; others do not', () => {
  const now = Date.parse('2026-11-13T12:00:00Z');
  const mk = (o) => ({ id: 'x', ownerUid: 'me', status: 'new', createdAt: '2026-11-12T10:00:00Z', ...o });
  const leads = [
    mk({ id: 'a' }), mk({ id: 'b', ownerUid: 'other' }), mk({ id: 'c', status: 'contacted' }),
    mk({ id: 'd', firstContactedAt: '2026-11-12T11:00:00Z' }), mk({ id: 'e', createdAt: '2026-10-01T00:00:00Z' }),
    mk({ id: 'f' }), mk({ id: 'g', isArchived: true })
  ];
  const got = leadsNeedingCadence(leads, [{ leadId: 'f' }], 'me', now).map((l) => l.id);
  assert.deepEqual(got, ['a']);
  assert.equal(cadenceTasks({ lead: { id: 'a', name: 'س' }, seller: { uid: 'me' }, createdBy: 'me' })[0].task.createdBy, 'me');
});

import { answeredAt, cadenceTaskIds, cadenceToStop, cleanSteps } from '../../src/utils/followUpCadence.js';

test('the owner\'s own steps are used, by day; sellers may have theirs; nonsense falls back to the usual ones', () => {
  const settings = { cadenceSteps: [{ days: 5, kind: 'visit', title: 'ثاني' }, { days: 0, kind: 'call', title: ' أول ', priority: 'high' }], cadenceSellerSteps: [{ days: 2, kind: 'docs', title: 'اطلب العقد' }] };
  const buyer = cadenceTasks({ lead, seller, now: NOW, settings });
  assert.deepEqual(buyer.map((t) => [t.id, t.task.kind, t.task.title.split(':')[0]]), [['cad-lead-1-1', 'call', 'أول'], ['cad-lead-1-2', 'visit', 'ثاني']]);
  assert.equal(cadenceTasks({ lead: { ...lead, type: 'seller' }, seller, now: NOW, settings })[0].task.kind, 'docs');
  for (const cadenceSteps of [null, [], 'x', [{ title: '', days: 1 }], [{ title: 'x', days: -1 }]]) {
    assert.deepEqual(cadenceTasks({ lead, seller, now: NOW, settings: { cadenceSteps } }), cadenceTasks({ lead, seller, now: NOW }));
  }
  assert.equal(cleanSteps(Array.from({ length: 20 }, () => ({ title: 'x', days: 1 }))).length, cadenceTaskIds('a').length);
});

test('the follow-up stops when the client answers, not while nobody has reached them', () => {
  const at = (h) => new Date(NOW + h * 3600000).toISOString();
  const tasks = [
    { id: 'cad-a-2', status: 'open', leadId: 'a', createdAt: at(0) },
    { id: 'cad-a-1', status: 'done', leadId: 'a', createdAt: at(0) },
    { id: 'mine', status: 'open', leadId: 'a', createdAt: at(0) }
  ];
  const stops = (over, settings) => cadenceToStop(tasks, [{ id: 'a', ...over }], settings).map((t) => t.id);
  assert.deepEqual(stops({ lastWhatsAppAt: at(1) }), [], 'a new client still typing, not called yet');
  assert.deepEqual(stops({ lastContactedAt: at(1), outcomes: [{ id: 'no_answer', at: at(1) }] }), []);
  assert.deepEqual(stops({ firstContactedAt: at(1), lastWhatsAppAt: at(2) }), ['cad-a-2']);
  assert.deepEqual(stops({ outcomes: [{ id: 'reached', at: at(1) }] }), ['cad-a-2']);
  assert.deepEqual(stops({ outcomes: [{ id: 'reached', at: at(-5) }] }), [], 'answered before these steps were made');
  assert.deepEqual(stops({ outcomes: [{ id: 'reached', at: at(1) }] }, { cadenceStop: false }), []);
  assert.equal(answeredAt({}), 0);
});
