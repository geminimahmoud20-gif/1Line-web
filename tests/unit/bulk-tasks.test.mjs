import test from 'node:test';
import assert from 'node:assert/strict';
import { snapToWorkHours, scheduleBulkTasks, hasOpenTaskOfKind } from '../../src/utils/bulkTasks.js';

test('a moment before opening moves to opening time, same day', () => {
  const d = snapToWorkHours(new Date('2026-12-28T08:00:00'), '10:00', '19:00');
  assert.equal(d.getHours(), 10);
  assert.equal(d.getDate(), 28);
});

test('a moment at or after closing moves to opening time, next day', () => {
  const d = snapToWorkHours(new Date('2026-12-28T19:00:00'), '10:00', '19:00');
  assert.equal(d.getHours(), 10);
  assert.equal(d.getDate(), 29);
});

test('a moment inside the window is left as is', () => {
  const d = snapToWorkHours(new Date('2026-12-28T14:30:00'), '10:00', '19:00');
  assert.equal(d.getHours(), 14);
  assert.equal(d.getMinutes(), 30);
  assert.equal(d.getDate(), 28);
});

test('an invalid window (closing at or before opening) is ignored', () => {
  const d = snapToWorkHours(new Date('2026-12-28T08:00:00'), '19:00', '19:00');
  assert.equal(d.getHours(), 8);
});

test('35 clients, 10 minutes apart, stay inside work hours and roll over to the next day', () => {
  const due = scheduleBulkTasks({ count: 35, startDay: '2026-12-28', startTime: '17:50', intervalMinutes: 10, workStart: '10:00', workEnd: '19:00' });
  assert.equal(due.length, 35);
  // every slot's time-of-day sits inside [10:00, 19:00)
  for (const d of due) {
    const [, time] = d.split('T');
    assert.ok(time >= '10:00' && time < '19:00', `${time} is outside work hours`);
  }
  // 17:50, 18:00, 18:10, ..., 18:50 fit (7 slots), the 8th at 19:00 rolls to tomorrow 10:00
  assert.equal(due[0], '2026-12-28T17:50');
  assert.equal(due[6], '2026-12-28T18:50');
  assert.equal(due[7], '2026-12-29T10:00');
  // ids stay strictly increasing in time, never duplicated
  const sorted = [...due].sort();
  assert.deepEqual(due, sorted);
  assert.equal(new Set(due).size, due.length);
});

test('a lead with an open task of the same kind is flagged, a done one or a different kind is not', () => {
  const tasks = [
    { leadId: 'a', kind: 'call', status: 'open' },
    { leadId: 'b', kind: 'call', status: 'done' },
    { leadId: 'c', kind: 'whatsapp', status: 'open' }
  ];
  assert.equal(hasOpenTaskOfKind(tasks, 'a', 'call'), true);
  assert.equal(hasOpenTaskOfKind(tasks, 'b', 'call'), false);
  assert.equal(hasOpenTaskOfKind(tasks, 'c', 'call'), false);
  assert.equal(hasOpenTaskOfKind(tasks, 'nope', 'call'), false);
});
