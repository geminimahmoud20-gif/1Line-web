import test from 'node:test';
import assert from 'node:assert/strict';
import { linkOpenAlerts, linkOpenPayload, linkOpenLogEntry, linkOpenFollowUpTask, REOPEN_STEP } from '../../src/utils/linkOpenAlerts.js';

const open = (leadId, propertyId, count = 1, over = {}) => ({ id: `${leadId}__${propertyId}`, leadId, propertyId, ownerUid: 'u1', count, lastAt: '2026-11-19T10:00:00.000Z', ...over });
const leads = new Map([['L1', { name: 'أحمد', ownerUid: 'u1', status: 'new' }], ['L2', { name: 'سارة', ownerUid: 'u2', status: 'contacted' }], ['L3', { name: 'خسران', ownerUid: 'u1', status: 'lost' }], ['L4', { name: 'من غير مسؤول', status: 'new' }]]);
const titles = { p1: 'شقة سوهاج الجديدة', p2: 'فيلا الكوثر' };

test('each salesperson is told about their own clients, one entry per client', () => {
  const { byOwner } = linkOpenAlerts([open('L1', 'p1', 2), open('L1', 'p2', 1), open('L2', 'p1')], leads, titles);
  assert.deepEqual([...byOwner.keys()].sort(), ['u1', 'u2']);
  const a = byOwner.get('u1');
  assert.equal(a.length, 1);
  assert.deepEqual(a[0].items.map((i) => [i.title, i.count]), [['شقة سوهاج الجديدة', 2], ['فيلا الكوثر', 1]], 'the most opened first');
  assert.equal(a[0].total, 3);
});

test('a closed or lost client, an unknown one, and one nobody holds are not announced', () => {
  const { byOwner, next } = linkOpenAlerts([open('L3', 'p1'), open('GONE', 'p1'), open('L4', 'p1', 1, { ownerUid: '' })], leads, titles);
  assert.equal(byOwner.size, 0);
  assert.deepEqual(next, {});
});

test('the owner is the client\'s current one, falling back to who held it at the open', () => {
  const l = new Map([['L5', { name: 'ن', status: 'new' }]]);
  assert.deepEqual([...linkOpenAlerts([open('L5', 'p1', 1, { ownerUid: 'u9' })], l, titles).byOwner.keys()], ['u9']);
  const moved = new Map([['L1', { name: 'أحمد', ownerUid: 'u7', status: 'new' }]]);
  assert.deepEqual([...linkOpenAlerts([open('L1', 'p1', 1, { ownerUid: 'u1' })], moved, titles).byOwner.keys()], ['u7']);
});

test('the same pair is announced again only after a few more opens', () => {
  const first = linkOpenAlerts([open('L1', 'p1', 1)], leads, titles, {});
  assert.deepEqual(first.next, { 'L1__p1': 1 });
  assert.equal(first.byOwner.size, 1);
  assert.equal(linkOpenAlerts([open('L1', 'p1', 2)], leads, titles, first.next).byOwner.size, 0, 'a second open is not news');
  assert.equal(linkOpenAlerts([open('L1', 'p1', REOPEN_STEP)], leads, titles, first.next).byOwner.size, 0);
  const again = linkOpenAlerts([open('L1', 'p1', 1 + REOPEN_STEP)], leads, titles, first.next);
  assert.equal(again.byOwner.size, 1);
  assert.deepEqual(again.next, { 'L1__p1': 1 + REOPEN_STEP });
});

test('the push names the client and the listing, or counts several clients', () => {
  const one = linkOpenAlerts([open('L1', 'p1', 3), open('L1', 'p2', 1)], leads, titles).byOwner.get('u1');
  const p = linkOpenPayload(one);
  assert.equal(p.title, 'أحمد فتح الرابط اللي بعتّه');
  assert.equal(p.body, 'شقة سوهاج الجديدة (3 مرات) وفتح 1 تانيين. وقت مناسب تكلمه دلوقتي.');
  assert.equal(p.url, '/crm?lead=L1'); // the client who opened it, not the whole list
  assert.equal(p.leadId, 'L1');
  const l = new Map([['A', { name: 'أ', ownerUid: 'u', status: 'new' }], ['B', { name: 'ب', ownerUid: 'u', status: 'new' }]]);
  const many = linkOpenAlerts([open('A', 'p1', 1, { lastAt: '2026-11-19T11:00:00.000Z' }), open('B', 'p1', 1)], l, titles).byOwner.get('u');
  const m = linkOpenPayload(many);
  assert.equal(m.title, '2 عملاء فتحوا الروابط اللي بعتّها');
  assert.match(m.body, /^أ، ب/, 'the latest first');
  assert.equal(linkOpenPayload([]), null);
});

test('the log entry reads like the client\'s own activity log, in Arabic by default', () => {
  const one = linkOpenAlerts([open('L1', 'p1', 3), open('L1', 'p2', 1)], leads, titles).byOwner.get('u1')[0];
  const entry = linkOpenLogEntry(one, { nowIso: '2026-11-19T10:00:00.000Z' });
  assert.equal(entry.timestamp, '2026-11-19T10:00:00.000Z');
  assert.match(entry.action, /شقة سوهاج الجديدة/);
  assert.match(entry.action, /\+1 تانيين/);
});

test('a follow-up task, fixed by lead + listing + the open count that triggered it so a retry never doubles it', () => {
  const one = linkOpenAlerts([open('L1', 'p1', 3)], leads, titles).byOwner.get('u1')[0];
  const { id, task } = linkOpenFollowUpTask(one, { now: Date.parse('2026-11-19T10:00:00Z'), ownerName: 'منى' });
  assert.equal(id, 'lo-L1-p1-3');
  assert.equal(task.assigneeUid, 'u1');
  assert.equal(task.assigneeName, 'منى');
  assert.equal(task.leadId, 'L1');
  assert.equal(task.status, 'open');
  assert.equal(task.createdBy, 'system');
  assert.ok(task.title.length <= 140);
  assert.ok(!('temperature' in task));
  assert.deepEqual(Object.keys(task).sort(), ['assigneeName', 'assigneeUid', 'createdAt', 'createdBy', 'createdByName', 'doneAt', 'doneBy', 'dueAt', 'kind', 'leadId', 'leadName', 'note', 'priority', 'status', 'title', 'updatedAt'].sort());
  // a later, bigger open count makes a different id — never clobbers or skips the earlier task
  const later = linkOpenAlerts([open('L1', 'p1', 3 + REOPEN_STEP)], leads, titles, { L1__p1: 3 }).byOwner.get('u1')[0];
  assert.notEqual(linkOpenFollowUpTask(later).id, id);
});

test('nothing without a lead, an owner, or an opened item', () => {
  assert.equal(linkOpenFollowUpTask({ leadId: '', owner: 'u1', items: [{ propertyId: 'p1', count: 1 }] }), null);
  assert.equal(linkOpenFollowUpTask({ leadId: 'L1', owner: '', items: [{ propertyId: 'p1', count: 1 }] }), null);
  assert.equal(linkOpenFollowUpTask({ leadId: 'L1', owner: 'u1', items: [] }), null);
});
