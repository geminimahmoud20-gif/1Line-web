import { test } from 'node:test';
import assert from 'node:assert/strict';
import { teamActivity, activityEvents, workDays, verdictOf, hasContactTarget } from '../../src/utils/activityStats.js';
import { normalizeGoals } from '../../src/utils/goals.js';

const T = Date.parse('2026-12-28T10:00:00Z');
const at = (min) => new Date(T + min * 60_000).toISOString();
const range = { from: '2026-12-28', to: '2026-12-28' };

test('attempts are credited to whoever logged them, a repeated «لم يرد» once, a call saved twice once', () => {
  const lead = { id: 'c1', ownerUid: 'owner', outcomes: [
    { id: 'no_answer', at: at(0), by: 'a' }, { id: 'no_answer', at: at(1), by: 'a' },
    { id: 'reached', at: at(60), by: 'b', via: 'whatsapp' }, { id: 'viewing_done', at: at(70), by: 'b' }
  ], callOutcomes: [{ o: 'answered', at: at(90), by: 'a' }] };
  const { people, total } = teamActivity({ leads: [lead, { ...lead, id: 'copy', isArchived: true }], range, now: T });
  const a = people.find((p) => p.uid === 'a');
  const b = people.find((p) => p.uid === 'b');
  assert.deepEqual([a.contacts, a.calls, a.answered, a.answerRate], [2, 1, 1, 50]);
  assert.deepEqual([b.contacts, b.whatsapp, b.viewings], [1, 1, 1]);
  assert.equal(total.contacts, 3);
  assert.deepEqual(a.lists.contacts.map((l) => l.id), ['c1']);
  assert.equal(activityEvents([lead]).length, 4);
});

test('tasks: the system’s own closing is nobody’s work; late ones count for the assignee', () => {
  const tasks = [
    { id: '1', status: 'done', doneAt: at(0), doneBy: 'a', assigneeUid: 'a' },
    { id: '2', status: 'done', doneAt: at(0), doneBy: 'auto', assigneeUid: 'a' },
    { id: '3', status: 'open', dueAt: '2026-12-20', assigneeUid: 'a' },
    { id: '4', status: 'done', doneAt: at(0), doneBy: 'archived:boss', assigneeUid: 'a' }
  ];
  const a = teamActivity({ tasks, range, now: T }).people[0];
  assert.deepEqual([a.tasksDone, a.tasksLate], [1, 1]);
});

test('deals and commission belong to the owner on the day of closing; Cairo’s midnight decides the day', () => {
  const deal = { id: 'd', ownerUid: 'a', status: 'closed', dealValue: 1000000, stageHistory: [{ s: 'closed', at: '2026-12-27T22:30:00Z' }] };
  const a = teamActivity({ leads: [deal], range, now: T }).people[0];
  assert.equal(a.deals, 1);
  assert.ok(a.commission > 0);
});

test('working days skip Friday and stop at today; a verdict needs enough work', () => {
  assert.equal(workDays({ from: '2026-12-24', to: '2026-12-31' }, T), 4); // 24, 26, 27, 28
  assert.equal(workDays({ from: '2026-12-28', to: '2026-12-28' }, T, { finished: true }), 0); // today is not judged yet
  assert.equal(hasContactTarget('sales_agent'), true);
  assert.equal(hasContactTarget('sales_manager'), false);
  assert.equal(verdictOf({ contacts: 3, answerRate: 0 }, { answerRate: 50 }), null);
  assert.equal(verdictOf({ contacts: 3 }, {}, 20).tone, 'bad');
});

test('saving monthly goals keeps the year plan and the daily target', () => {
  const g = normalizeGoals({ team: { buyer: { closed: 5 }, plan: { 2027: { closed: Array(12).fill(2) } }, activity: { contactsPerDay: 20 } }, people: {} });
  assert.equal(g.team.plan['2027'].closed.length, 12);
  assert.equal(g.team.activity.contactsPerDay, 20);
  assert.deepEqual(normalizeGoals(g), g);
});
