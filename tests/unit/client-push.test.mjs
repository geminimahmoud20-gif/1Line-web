import test from 'node:test';
import assert from 'node:assert/strict';
import { newClientPayload, repeatRequestPayload, assignedPayload, untoldClients, toldMark, forgetTold } from '../../src/utils/clientPush.js';
import { digestFor } from '../../src/utils/reminderDigest.js';
import { linkOpenPayload } from '../../src/utils/linkOpenAlerts.js';
import { matchAlertPayload, buyerMatchAlertPayload } from '../../src/utils/matchAlerts.js';
import { exclusiveAlertPayload } from '../../src/utils/exclusivity.js';
import { taskAlertPayload } from '../../src/utils/nextStep.js';
import { assignmentPayload } from '../../src/utils/tasks.js';

const OPEN = Date.parse('2026-12-28T12:00:00Z'); // Monday 14:00 in Cairo
const FRIDAY = Date.parse('2026-12-25T12:00:00Z');
const ad = { marketingAttribution: { source: 'facebook', campaign: 'c' } };

test('the message says who and by when, never the phone number', () => {
  const p = newClientPayload({ id: 'a/1', name: 'هبة', phone: '01094590572', ...ad }, OPEN);
  assert.equal(p.title, 'عميل جديد ليك: هبة');
  assert.match(p.body, /15 دقيقة/);
  assert.equal(p.url, '/crm?lead=a%2F1');
  assert.match(newClientPayload({ id: '1', name: 'هبة' }, OPEN).body, /ساعتين/);
  assert.match(newClientPayload({ id: '1', name: 'هبة', ...ad }, FRIDAY).body, /أول ما المكتب يفتح/);
  for (const x of [p, repeatRequestPayload({ id: '1', name: 'هبة', phone: '01094590572' })]) assert.doesNotMatch(JSON.stringify(x), /0109/);
});

test('several clients at once are one message that opens the person\'s own list', () => {
  const p = assignedPayload([1, 2, 3, 4, 5].map((n) => ({ id: String(n), name: `ع${n}` })), OPEN);
  assert.equal(p.title, '5 عملاء جداد ليك');
  assert.match(p.body, /و2 غيرهم/);
  assert.equal(p.url, '/crm?tab=leads&who=me');
  assert.equal(assignedPayload([]), null);
});

test('who has not heard: not the told, not the finished, not one who took the client; again after it was given back', () => {
  const l = (id, o) => ({ id, ownerUid: 'u1', assignedAt: '2026-12-28T11:00:00.000Z', ...o });
  const told = { told: toldMark('u1', OPEN), moved: toldMark('u0', OPEN), back: toldMark('u1', OPEN - 5 * 3600_000) };
  const leads = [l('told'), l('moved'), l('back'), l('fresh'), l('self', { lastEditedUid: 'u1' }), l('lost', { status: 'lost' }), l('arch', { isArchived: true }), l('none', { ownerUid: null })];
  assert.deepEqual(untoldClients(leads, told).get('u1').map((x) => x.id), ['moved', 'back', 'fresh']);
  assert.deepEqual(forgetTold({ old: toldMark('u1', OPEN - 80 * 3600_000), now: toldMark('u1', OPEN), bad: 'x' }, OPEN), ['old', 'bad']);
});

test('two different alerts never replace each other on the phone', () => {
  const open = (id) => linkOpenPayload([{ leadId: id, name: 'س', items: [{ propertyId: 'p', title: 't', count: 1 }] }]);
  const tags = [
    open('1'), open('2'), newClientPayload({ id: '1' }, OPEN), exclusiveAlertPayload([{ id: '1', daysLeft: 3 }]),
    taskAlertPayload({ id: '1', title: 'x', dueAt: '2026-12-28T14:00' }), taskAlertPayload({ id: '2', title: 'x', dueAt: '2026-12-28T14:00' }), assignmentPayload({ id: '1', title: 'x' }),
    matchAlertPayload({ items: [{ listing: { id: 1 }, buyers: [], total: 0 }] }), buyerMatchAlertPayload({ items: [{ lead: { id: 1 }, listings: [], total: 0 }] }),
    digestFor([], { uid: 'u1' }, { now: OPEN, tasks: [{ status: 'open', assigneeUid: 'u1', dueAt: '2026-12-28' }] })
  ].map((p) => p.tag);
  assert.ok(tags.every(Boolean));
  assert.equal(new Set(tags).size, tags.length);
  assert.equal(open('7').url, '/crm?lead=7');
});

test('the digest opens what it counts, the most urgent first', () => {
  const late = (id, o) => ({ id, status: 'new', ownerUid: 'u1', createdAt: '2026-12-27T12:00:00Z', ...o });
  const due = { id: 'd', status: 'contacted', ownerUid: 'u1', nextFollowUpAt: '2026-12-28' };
  const url = (leads, member = {}, tasks = []) => digestFor(leads, { uid: 'u1', ...member }, { now: OPEN, tasks }).url;
  assert.equal(url([late('x y')]), '/crm?lead=x%20y');
  assert.equal(url([late('a'), late('b')]), '/crm?tab=leads&list=late&who=me');
  assert.equal(url([late('a'), due]), '/crm?tab=leads&list=late&who=me');
  assert.equal(url([due]), '/crm?tab=leads&list=due&who=me');
  assert.equal(url([late('a', { ownerUid: '' })], { manager: true }), '/crm?tab=leads&list=late&who=none');
  assert.equal(url([], {}, [{ status: 'open', assigneeUid: 'u1', dueAt: '2026-12-28' }]), '/crm?tab=tasks');
});
