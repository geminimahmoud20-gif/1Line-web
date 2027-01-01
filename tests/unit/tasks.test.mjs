import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTask, bucketOf, groupTasks, groupTasksByArea, resolveTaskArea, taskCounts, snoozed, completion, reopening, dueFromPreset, dueLabel, dayKeyFrom, kindNeedsLead } from '../../src/utils/tasks.js';

test('kindNeedsLead: a call, WhatsApp or viewing always needs a client; papers, a meeting or "other" don\'t', () => {
  assert.equal(kindNeedsLead('call'), true);
  assert.equal(kindNeedsLead('whatsapp'), true);
  assert.equal(kindNeedsLead('visit'), true);
  assert.equal(kindNeedsLead('meeting'), false);
  assert.equal(kindNeedsLead('docs'), false);
  assert.equal(kindNeedsLead('other'), false);
  assert.equal(kindNeedsLead(undefined), false);
});

const AREAS = [
  { id: 'new_sohag', name_ar: 'سوهاج الجديدة' },
  { id: 'd5', name_ar: 'الحي الخامس', parentId: 'new_sohag' },
  { id: 'east', name_ar: 'شرق' }
];

// 2026-11-13 12:00 local
const NOW = new Date(2026, 10, 13, 12, 0, 0).getTime();
const me = { uid: 'u1', name: 'منى' };
const mk = (over = {}) => ({ id: 't', title: 'x', status: 'open', priority: 'normal', assigneeUid: 'u1', dueAt: '', ...over });

test('a task needs a title, a day and a person; it takes a client by id and name only', () => {
  assert.equal(buildTask({ title: '  ', dueAt: '2026-11-14', me, now: NOW }), null);
  assert.equal(buildTask({ title: 'اتصل', dueAt: '2026-11-14', now: NOW }), null);
  assert.equal(buildTask({ title: 'اتصل', me, now: NOW }), null); // no day
  assert.equal(buildTask({ title: 'اتصل', dueAt: 'tomorrow', me, now: NOW }), null);
  const t = buildTask({ title: '  اتصل   بالعميل ', dueAt: '2026-11-14', priority: 'high', kind: 'call', lead: { id: 'L1', name: 'أحمد', phone: '0100' }, me, now: NOW });
  assert.equal(t.title, 'اتصل بالعميل');
  assert.equal(t.assigneeUid, 'u1');
  assert.equal(t.createdBy, 'u1');
  assert.equal(t.status, 'open');
  assert.equal(t.leadId, 'L1');
  assert.ok(!JSON.stringify(t).includes('0100'));
  // an unknown priority / kind falls back, the assignee can be someone else
  const odd = buildTask({ title: 'x', dueAt: '2026-11-14T09:00', priority: 'urgent!', kind: '??', assignee: { uid: 'u2', name: 'سارة' }, me, now: NOW });
  assert.deepEqual([odd.dueAt, odd.priority, odd.kind, odd.assigneeUid, odd.createdBy], ['2026-11-14T09:00', 'normal', 'other', 'u2', 'u1']);
});

test('a viewing or meeting takes its area off the client for free, without any other client field leaking', () => {
  const noArea = buildTask({ title: 'x', dueAt: '2026-11-14', kind: 'visit', lead: { id: 'L1', name: 'أحمد', phone: '0100' }, me, now: NOW });
  assert.equal(noArea.area, '');
  const fromTop = buildTask({ title: 'x', dueAt: '2026-11-14', kind: 'visit', lead: { id: 'L1', name: 'أحمد', area: 'd5', phone: '0100' }, me, now: NOW });
  assert.equal(fromTop.area, 'd5');
  assert.ok(!JSON.stringify(fromTop).includes('0100'));
  const fromDetails = buildTask({ title: 'x', dueAt: '2026-11-14', kind: 'visit', lead: { id: 'L1', name: 'أحمد', details: { area: 'east' } }, me, now: NOW });
  assert.equal(fromDetails.area, 'east');
  // an explicit area (e.g. carrying a recurring task's own area forward) wins over the lead's
  const explicit = buildTask({ title: 'x', dueAt: '2026-11-14', kind: 'visit', area: 'east', lead: { id: 'L1', name: 'أحمد', area: 'd5' }, me, now: NOW });
  assert.equal(explicit.area, 'east');
});

test('presets are days from today', () => {
  assert.equal(dueFromPreset('today', NOW), '2026-11-13');
  assert.equal(dueFromPreset('tomorrow', NOW), '2026-11-14');
  assert.equal(dueFromPreset('week', NOW), '2026-11-20');
  assert.equal(dayKeyFrom(NOW, -1), '2026-11-12');
});

test('a task is overdue, today, upcoming, undated or done; a time that has passed today is late', () => {
  assert.equal(bucketOf(mk({ dueAt: '2026-11-12' }), NOW), 'overdue');
  assert.equal(bucketOf(mk({ dueAt: '2026-11-13' }), NOW), 'today');
  assert.equal(bucketOf(mk({ dueAt: '2026-11-13T09:00' }), NOW), 'overdue');
  assert.equal(bucketOf(mk({ dueAt: '2026-11-13T18:00' }), NOW), 'today');
  assert.equal(bucketOf(mk({ dueAt: '2026-11-14' }), NOW), 'upcoming');
  assert.equal(bucketOf(mk(), NOW), 'nodate');
  assert.equal(bucketOf(mk({ status: 'done', dueAt: '2026-11-01' }), NOW), 'done');
});

test('groups are in the order they are worked: late by date, today by urgency, then time', () => {
  const g = groupTasks([
    mk({ id: 'a', dueAt: '2026-11-13', priority: 'low' }),
    mk({ id: 'b', dueAt: '2026-11-13', priority: 'high', title: 'urgent' }),
    mk({ id: 'c', dueAt: '2026-11-10' }),
    mk({ id: 'd', dueAt: '2026-11-11' }),
    mk({ id: 'e', dueAt: '2026-11-20' }),
    mk({ id: 'f', dueAt: '2026-11-15' }),
    mk({ id: 'g', status: 'done', doneAt: '2026-11-12T10:00:00Z' }),
    mk({ id: 'h', status: 'done', doneAt: '2026-11-13T10:00:00Z' })
  ], NOW);
  assert.deepEqual(g.overdue.map((t) => t.id), ['c', 'd']);
  assert.deepEqual(g.today.map((t) => t.id), ['b', 'a']);
  assert.deepEqual(g.upcoming.map((t) => t.id), ['f', 'e']);
  assert.deepEqual(g.done.map((t) => t.id), ['h', 'g']);
});

test('the badge counts one person\'s late and today tasks, not done ones or others\'', () => {
  const c = taskCounts([
    mk({ dueAt: '2026-11-12' }), mk({ dueAt: '2026-11-13' }), mk({ dueAt: '2026-11-20' }),
    mk({ dueAt: '2026-11-12', status: 'done' }), mk({ dueAt: '2026-11-12', assigneeUid: 'u2' })
  ], 'u1', NOW);
  assert.deepEqual(c, { overdue: 1, today: 1, open: 3, due: 2 });
});

test('«بعد يوم» moves a late task from today and a future one from its own day, keeping its time', () => {
  assert.equal(snoozed(mk({ dueAt: '2026-11-10' }), 1, NOW), '2026-11-14');
  assert.equal(snoozed(mk({ dueAt: '2026-11-13T10:30' }), 1, NOW), '2026-11-14T10:30');
  assert.equal(snoozed(mk({ dueAt: '2026-11-20' }), 1, NOW), '2026-11-21');
  assert.equal(snoozed(mk(), 1, NOW), '2026-11-14');
});

test('completing and reopening, and the due label', () => {
  const done = completion(me, NOW);
  assert.deepEqual([done.status, done.doneBy], ['done', 'u1']);
  assert.deepEqual([reopening(NOW).status, reopening(NOW).doneAt], ['open', '']);
  assert.equal(dueLabel(mk({ dueAt: '2026-11-13T18:00' }), true, NOW), 'النهارده 18:00');
  assert.equal(dueLabel(mk({ dueAt: '2026-11-14' }), true, NOW), 'بكرة');
  assert.equal(dueLabel(mk({ dueAt: '2026-11-12' }), true, NOW), 'إمبارح');
  assert.equal(dueLabel(mk({ dueAt: '2026-12-02' }), true, NOW), '12/02');
  assert.equal(dueLabel(mk(), true, NOW), 'من غير ميعاد');
});

import { tasksOfEndedLeads, autoCompletion } from '../../src/utils/tasks.js';
test('open tasks of closed or lost clients are picked up for auto-closing', () => {
  const leads = [{ id: 'a', status: 'closed' }, { id: 'b', status: 'lost' }, { id: 'c', status: 'contacted' }];
  const tasks = [
    { id: 1, leadId: 'a', status: 'open' }, { id: 2, leadId: 'b', status: 'open' },
    { id: 3, leadId: 'c', status: 'open' }, { id: 4, leadId: 'a', status: 'done' }, { id: 5, status: 'open' }
  ];
  assert.deepEqual(tasksOfEndedLeads(tasks, leads).map((t) => t.id), [1, 2]);
  const p = autoCompletion(0);
  assert.equal(p.status, 'done');
  assert.equal(p.doneBy, 'auto');
});

import { daysLate, filterTasks, dayProgress, editPatch, TEMPLATES, SNOOZE_OPTIONS } from '../../src/utils/tasks.js';
const N2 = new Date(2026, 10, 13, 12, 0).getTime();
test('daysLate counts whole days, 0 when not late', () => {
  assert.equal(daysLate({ status: 'open', dueAt: '2026-11-10' }, N2), 3);
  assert.equal(daysLate({ status: 'open', dueAt: '2026-11-13' }, N2), 0);
  assert.equal(daysLate({ status: 'done', dueAt: '2026-11-01' }, N2), 0);
  assert.equal(dueLabel({ status: 'open', dueAt: '2026-11-10' }, true, N2), 'متأخرة 3 أيام');
});
test('filterTasks matches text in the title, client or person, plus kind, priority and assignee', () => {
  const ts = [
    { id: 1, title: 'اتصل بسعيد', leadName: 'سعيد', kind: 'call', priority: 'high', assigneeUid: 'a' },
    { id: 2, title: 'ابعت كتالوج', leadName: 'منى', kind: 'whatsapp', priority: 'normal', assigneeUid: 'b', assigneeName: 'Ali' }
  ];
  assert.deepEqual(filterTasks(ts, { q: 'سعيد' }).map((t) => t.id), [1]);
  assert.deepEqual(filterTasks(ts, { q: 'ali' }).map((t) => t.id), [2]);
  assert.deepEqual(filterTasks(ts, { kind: 'whatsapp' }).map((t) => t.id), [2]);
  assert.deepEqual(filterTasks(ts, { priority: 'high', assignee: 'a' }).map((t) => t.id), [1]);
  assert.equal(filterTasks(ts, {}).length, 2);
});
test('dayProgress: done today against what is still due', () => {
  const ts = [
    { assigneeUid: 'a', status: 'done', doneAt: new Date(2026, 10, 13, 9, 0).toISOString() },
    { assigneeUid: 'a', status: 'done', doneAt: new Date(2026, 10, 12, 9, 0).toISOString() },
    { assigneeUid: 'a', status: 'open', dueAt: '2026-11-13' },
    { assigneeUid: 'a', status: 'open', dueAt: '2026-11-01' },
    { assigneeUid: 'a', status: 'open', dueAt: '2026-11-20' },
    { assigneeUid: 'b', status: 'open', dueAt: '2026-11-13' }
  ];
  assert.deepEqual(dayProgress(ts, 'a', N2), { done: 1, total: 3 });
});
test('editPatch validates like a new task', () => {
  assert.equal(editPatch({ title: '  ', dueAt: '2026-11-15' }), null);
  const p = editPatch({ title: '  اتصل   بسعيد ', dueAt: '2026-11-15T10:30', priority: 'x', kind: 'call', note: 'ملاحظة' }, N2);
  assert.deepEqual([p.title, p.dueAt, p.priority, p.kind], ['اتصل بسعيد', '2026-11-15T10:30', 'normal', 'call']);
  assert.equal(editPatch({ title: 'a', dueAt: 'soon' }), null); // never without a date
  assert.equal(editPatch({ title: 'a', dueAt: '2026-11-15' }, N2).dueAt, '2026-11-15');
  assert.ok(TEMPLATES.every((t) => t.ar && t.kind && t.due) && SNOOZE_OPTIONS.length === 3);
});

test('the next task of a client is its earliest open one', async () => {
  const { nextTaskFor } = await import('../../src/utils/tasks.js');
  const tasks = [
    { id: 'a', leadId: 'L1', dueAt: '2026-11-20', status: 'open' },
    { id: 'b', leadId: 'L1', dueAt: '2026-11-18T10:00', status: 'open' },
    { id: 'c', leadId: 'L1', dueAt: '2026-11-17', status: 'done' },
    { id: 'd', leadId: 'L2', dueAt: '2026-11-16', status: 'open' },
    { id: 'e', leadId: 'L1', dueAt: '', status: 'open' }
  ];
  assert.equal(nextTaskFor(tasks, 'L1').id, 'b');
  assert.equal(nextTaskFor(tasks, 'L2').id, 'd');
  assert.equal(nextTaskFor(tasks, 'L3'), null);
});

test('a task says what is missing', async () => {
  const { taskProblem } = await import('../../src/utils/tasks.js');
  assert.equal(taskProblem({ title: '', dueAt: '2026-11-14', me }, true, NOW), 'اكتب المهمة الأول');
  assert.equal(taskProblem({ title: 'a', dueAt: '', me }, true, NOW), 'حدد ميعاد المهمة');
  assert.equal(taskProblem({ title: 'a', dueAt: '2026-11-14' }, true, NOW), 'حدد المسؤول عن المهمة');
  assert.equal(taskProblem({ title: 'a', dueAt: '2026-11-14', assignee: { uid: 'u2' } }, true, NOW), '');
  assert.equal(taskProblem({ title: 'a', dueAt: '2026-11-13T09:00', assignee: { uid: 'u2' } }, true, NOW), ''); // today, even with a time already past, is fine
});

test('a task cannot be due on a day already passed', async () => {
  const { taskProblem, buildTask } = await import('../../src/utils/tasks.js');
  assert.equal(taskProblem({ title: 'a', dueAt: '2026-11-12', assignee: { uid: 'u2' } }, true, NOW), 'التاريخ ده فات، اختار يوم من النهارده');
  assert.equal(buildTask({ title: 'a', dueAt: '2026-11-12', me, now: NOW }), null);
});

test('after «لم يرد» the next call is a task, up to the third try', async () => {
  const { nextAttemptTask, nextAttemptDue } = await import('../../src/utils/tasks.js');
  const lead = { id: 'L1', name: 'محب عادل' };
  const morning = new Date(2026, 10, 17, 10, 10).getTime();
  const evening = new Date(2026, 10, 17, 19, 0).getTime();
  const a = nextAttemptTask({ lead, attempts: 1, me, now: morning });
  assert.equal(a.id, 'retry-L1-2');
  assert.match(a.task.title, /محاولة اتصال 2 من 3/);
  assert.equal(a.task.dueAt, '2026-11-17T13:00'); // later the same day
  assert.equal(a.task.leadId, 'L1');
  assert.equal(a.task.kind, 'call');
  assert.equal(nextAttemptDue(2, evening), '2026-11-18T11:00'); // already evening: tomorrow morning
  assert.equal(nextAttemptTask({ lead, attempts: 2, me, now: morning }).task.dueAt, '2026-11-18T11:00');
  assert.equal(nextAttemptTask({ lead, attempts: 3, me, now: morning }), null); // tries used up
  assert.equal(nextAttemptTask({ lead, attempts: 0, me, now: morning }), null);
  assert.equal(nextAttemptTask({ lead: {}, attempts: 1, me }), null);
});

// ── Giving tasks to colleagues ──
test('a task one person made for another is delegated; the assignee has not seen it until they open the list', async () => {
  const { isDelegated, assignedByMe, newAssignmentsFor, seenPatch, delegatedLate, workload, assignmentPayload } = await import('../../src/utils/tasks.js');
  const NOW = new Date('2026-11-18T10:00:00').getTime();
  const mk = (over) => ({ id: over.id, title: 'اتصل', status: 'open', priority: 'normal', dueAt: '2026-11-18', assigneeUid: 'u2', assigneeName: 'منى', createdBy: 'boss', createdByName: 'المدير', ...over });
  const mine = mk({ id: 'a', createdBy: 'u2', assigneeUid: 'u2' });
  const given = mk({ id: 'b' });
  const late = mk({ id: 'c', dueAt: '2026-11-10' });
  const seen = mk({ id: 'd', seenAt: '2026-11-18T09:00:00.000Z' });
  const other = mk({ id: 'e', assigneeUid: 'u3', assigneeName: 'علي' });
  const done = mk({ id: 'f', status: 'done', doneAt: '2026-11-17T09:00:00.000Z' });
  const all = [mine, given, late, seen, other, done];
  assert.deepEqual([isDelegated(mine), isDelegated(given)], [false, true]);
  assert.deepEqual(assignedByMe(all, 'boss').map((t) => t.id), ['b', 'c', 'd', 'e', 'f']);
  assert.deepEqual(newAssignmentsFor(all, 'u2').map((t) => t.id), ['b', 'c']); // mine and the seen one are not new
  assert.equal(newAssignmentsFor([done], 'u2').length, 0);
  assert.ok(Date.parse(seenPatch(NOW).seenAt) === NOW);
  assert.equal(delegatedLate(all, 'boss', NOW), 1); // only c is late and still open
  const rows = workload(all, [{ uid: 'u2', name: 'منى' }, { uid: 'u9', name: 'ساكت' }], NOW);
  assert.deepEqual(rows.map((r) => r.uid), ['u2', 'u3']); // most behind first; a member with nothing is not listed
  assert.deepEqual([rows[0].open, rows[0].overdue, rows[0].today, rows[0].doneWeek, rows[0].unseen], [4, 1, 3, 1, 2]);
  assert.match(assignmentPayload(given).title, /المدير/);
});

test('the counts of a list with no person are the whole list (the team view)', async () => {
  const { taskCounts } = await import('../../src/utils/tasks.js');
  const NOW = new Date('2026-11-18T10:00:00').getTime();
  const list = [{ assigneeUid: 'a', status: 'open', dueAt: '2026-11-10' }, { assigneeUid: 'b', status: 'open', dueAt: '2026-11-18' }, { assigneeUid: 'b', status: 'done', dueAt: '2026-11-18' }];
  assert.deepEqual(taskCounts(list, undefined, NOW), { overdue: 1, today: 1, open: 2, due: 2 });
  assert.deepEqual(taskCounts(list, 'b', NOW), { overdue: 0, today: 1, open: 1, due: 1 });
});

import { focusTasks, doneThisWeek } from '../../src/utils/tasks.js';
test('focus: late first, then today, limited', () => {
  const now = Date.parse('2026-06-15T12:00:00');
  const mk = (id, dueAt, extra = {}) => ({ id, title: id, status: 'open', dueAt, assigneeUid: 'u', ...extra });
  const tasks = [mk('t1', '2026-06-15'), mk('late', '2026-06-10'), mk('later', '2026-07-01'), mk('t2', '2026-06-15')];
  const f = focusTasks(tasks, now, 2);
  assert.equal(f[0].id, 'late');
  assert.equal(f.length, 2);
  assert.ok(!f.some((t) => t.id === 'later'));
});
test('done this week counts only the last 7 days for that person', () => {
  const now = Date.parse('2026-06-15T12:00:00Z');
  const d = (days, uid = 'u') => ({ status: 'done', assigneeUid: uid, doneAt: new Date(now - days * 86400000).toISOString() });
  assert.equal(doneThisWeek([d(1), d(6), d(9), d(2, 'x')], 'u', now), 2);
});

import { parseTaskNote, formatTaskNote, nextRecurringDue, RECURRENCE_OPTIONS } from '../../src/utils/tasks.js';
test('task note checklists and recurrence parsing and serialization', () => {
  const note = '[repeat:weekly]\nملاحظة هامة\n- [ ] معاينة الموقع\n- [x] الاتصال بالحارس';
  const parsed = parseTaskNote(note);
  assert.equal(parsed.recurrence, 'weekly');
  assert.equal(parsed.plainNote, 'ملاحظة هامة');
  assert.equal(parsed.checklist.length, 2);
  assert.equal(parsed.checklist[0].done, false);
  assert.equal(parsed.checklist[1].done, true);

  const formatted = formatTaskNote('ملاحظة هامة', parsed.checklist, 'weekly');
  assert.equal(formatted, note);

  const nextDue = nextRecurringDue('2026-11-15T10:00', 'weekly', Date.parse('2026-11-15T10:00:00'));
  assert.equal(nextDue, '2026-11-22T10:00');
  assert.ok(RECURRENCE_OPTIONS.length >= 4);
});

test('overdue recurring task schedules its next occurrence from today, preserving time and area', () => {
  const nowTs = Date.parse('2026-11-20T12:00:00Z');
  // Daily task that was 5 days overdue: base + 1 day would be 2026-11-16 (< today)
  const nextDaily = nextRecurringDue('2026-11-15T09:30', 'daily', nowTs);
  assert.equal(nextDaily, '2026-11-21T09:30');

  // Weekly task that was 10 days overdue: base + 7 days would be 2026-11-17 (< today)
  const nextWeekly = nextRecurringDue('2026-11-10', 'weekly', nowTs);
  assert.equal(nextWeekly, '2026-11-27');

  const built = buildTask({
    title: 'متابعة يومية',
    note: '[repeat:daily]',
    dueAt: nextDaily,
    priority: 'high',
    kind: 'call',
    area: 'new_sohag',
    assignee: { uid: 'u1', name: 'Ahmed' },
    me: { uid: 'u1', name: 'Ahmed' },
    now: nowTs
  });
  assert.ok(built);
  assert.equal(built.dueAt, '2026-11-21T09:30');
  assert.equal(built.area, 'new_sohag');
});


test('groupTasksByArea buckets open tasks by their main area, sub-areas included, arealess last', () => {
  const tasks = [
    mk({ id: 'sub', area: 'd5', priority: 'low' }),
    mk({ id: 'main', area: 'new_sohag', priority: 'high' }),
    mk({ id: 'other', area: 'east' }),
    mk({ id: 'none' }),
    mk({ id: 'done', status: 'done', area: 'east' })
  ];
  const { groups, none } = groupTasksByArea(tasks, AREAS);
  assert.deepEqual(groups.map((g) => g.areaId), ['new_sohag', 'east']);
  assert.deepEqual(groups[0].tasks.map((t) => t.id), ['main', 'sub']); // high before low, same group
  assert.equal(groups[0].area.name_ar, 'سوهاج الجديدة');
  assert.deepEqual(groups[1].tasks.map((t) => t.id), ['other']);
  assert.deepEqual(none.map((t) => t.id), ['none']);
});

test('filterTasks\' area filter covers a main area\'s sub-areas, like the Kanban one', () => {
  const tasks = [mk({ id: 'sub', area: 'd5' }), mk({ id: 'other', area: 'east' }), mk({ id: 'none' })];
  const found = filterTasks(tasks, { area: 'new_sohag', areas: AREAS });
  assert.deepEqual(found.map((t) => t.id), ['sub']);
});

test('editPatch carries the area the form was given, or clears it when left blank', () => {
  const p = editPatch({ title: 'x', dueAt: '2026-11-14', priority: 'normal', kind: 'visit', note: '', area: 'd5' }, NOW);
  assert.equal(p.area, 'd5');
  const cleared = editPatch({ title: 'x', dueAt: '2026-11-14', priority: 'normal', kind: 'visit', note: '' }, NOW);
  assert.equal(cleared.area, '');
});

test('editPatch blocks moving the due date into the past, but not editing an already-late task\'s other fields', () => {
  // Moving the date itself behind today is refused, the same rule a new task follows
  assert.equal(editPatch({ title: 'x', dueAt: '2026-11-10', priority: 'normal', kind: 'call', note: '' }, NOW, '2026-11-15'), null);
  // An already-overdue task (its own due date already in the past) can still be edited as long as the date is untouched
  const kept = editPatch({ title: 'عنوان جديد', dueAt: '2026-11-01', priority: 'high', kind: 'call', note: '' }, NOW, '2026-11-01');
  assert.equal(kept.title, 'عنوان جديد');
  // Pushing it forward out of the past is fine (that is the normal «أجّلها» move)
  const pushed = editPatch({ title: 'x', dueAt: '2026-11-20', priority: 'normal', kind: 'call', note: '' }, NOW, '2026-11-01');
  assert.equal(pushed.dueAt, '2026-11-20');
});

test('resolveTaskArea resolves area from linked property, seller listing, lead inquiry, or text mention', () => {
  const leads = new Map([
    ['L1', { id: 'L1', name: 'أحمد', propertyId: 'P1' }],
    ['L2', { id: 'L2', name: 'منى', phone: '01011111111' }],
    ['L3', { id: 'L3', name: 'علي', details: { area: 'حي_شرق' } }],
    ['L4', { id: 'L4', name: 'سارة' }]
  ]);
  const properties = [
    { id: 'P1', title: 'شقة سوهاج الجديدة', areaKey: 'new_sohag' },
    { id: 'P2', title: 'فيلا الكورنيش', areaKey: 'corniche', sourceLeadId: 'L2' }
  ];
  const getLead = (id) => leads.get(id);

  // 1. Task without area but linked to lead with propertyId
  const t1 = { id: 't1', leadId: 'L1' };
  assert.equal(resolveTaskArea(t1, { getLead, properties }), 'new_sohag');

  // 2. Task linked to owner whose property is in catalog
  const t2 = { id: 't2', leadId: 'L2' };
  assert.equal(resolveTaskArea(t2, { getLead, properties }), 'corniche');

  // 3. Task linked to buyer whose details have area
  const t3 = { id: 't3', leadId: 'L3' };
  assert.equal(resolveTaskArea(t3, { getLead, properties }), 'east');

  // 4. Task mentioning area in title
  const t4 = { id: 't4', title: 'معاينة شقة الكورنيش' };
  assert.equal(resolveTaskArea(t4, { getLead, properties, areas: [{ id: 'corniche', name_ar: 'الكورنيش' }] }), 'corniche');
});

import { archiveTaskPatch, isArchivedDone, taskEditLogText, taskDeleteLogText, DEFERRAL_REASONS, deferralDue, deferralLogText, checkSlaEscalations, slaEscalationPayload } from '../../src/utils/tasks.js';

test('archiveTaskPatch closes a task as done-by-archive, not a real completion, and keeps how late it was', () => {
  const task = { title: 'اتصال بالعميل', dueAt: '2026-11-10', note: 'ملاحظة' };
  const p = archiveTaskPatch(task, { uid: 'u1' }, N2);
  assert.equal(p.status, 'done');
  assert.equal(p.doneBy, 'archived:u1');
  assert.match(p.note, /متأخرة 3 يوم/);
  assert.ok(isArchivedDone({ doneBy: p.doneBy }));
  assert.ok(!isArchivedDone({ doneBy: 'u1' }));
});

test('taskEditLogText says what changed, in words, and nothing when only the note changed', () => {
  const before = { title: 'اتصل بسعيد', dueAt: '2026-11-10', priority: 'normal' };
  const dateChange = taskEditLogText(before, { dueAt: '2026-11-20' });
  assert.match(dateChange, /2026-11-10.*2026-11-20/);
  const priorityChange = taskEditLogText(before, { priority: 'high' });
  assert.match(priorityChange, /عاجلة/);
  assert.equal(taskEditLogText(before, { note: 'حاجة تانية' }), '');
});

test('taskDeleteLogText names the task and how late it was', () => {
  assert.match(taskDeleteLogText({ title: 'اتصال', dueAt: '2026-11-10' }, N2), /اتصال.*متأخرة 3 يوم/);
  assert.doesNotMatch(taskDeleteLogText({ title: 'اتصال', dueAt: '2026-11-20' }, N2), /متأخرة/);
});

test('a deferral («لسه ما نفذتهاش») pushes the task to tomorrow and logs its reason, without completing it', () => {
  assert.ok(DEFERRAL_REASONS.length >= 3);
  assert.equal(deferralDue({ dueAt: '2026-11-10' }, N2), '2026-11-14');
  assert.match(deferralLogText('busy'), /لسه ما نُفّذتش/);
  assert.match(deferralLogText('busy'), /كنت مشغول/);
});

test('slaEscalationPayload names buyer and owner tasks separately, and is null with nothing critical', () => {
  const now = Date.parse('2026-12-20T12:00:00Z');
  const tasks = [
    { id: 'b1', leadId: 'B1', title: 'اتصال مشتري', priority: 'high', status: 'open', dueAt: '2026-12-18' },
    { id: 's1', leadId: 'S1', title: 'اتصال مالك', priority: 'high', status: 'open', dueAt: '2026-12-18' }
  ];
  const leads = [
    { id: 'B1', budget: 1000000 },
    { id: 'S1', type: 'seller', details: { askingPrice: 1000000 } }
  ];
  const sla = checkSlaEscalations(tasks, leads, now);
  assert.equal(sla.criticalCount, 2);
  const leadsById = new Map(leads.map((l) => [String(l.id), l]));
  const payload = slaEscalationPayload(sla.escalatedTasks, leadsById);
  assert.match(payload.body, /شراء/);
  assert.match(payload.body, /بيع/);
  // deep-links straight into TasksPanel's existing critical-only filter, not just the tab
  assert.equal(payload.url, '/crm?tab=tasks&sla=1');
  assert.equal(slaEscalationPayload([], leadsById), null);
});

import { mergeTaskLists } from '../../src/utils/tasks.js';
test('mergeTaskLists deduplicates open and recent done streams by id, keeping newer updatedAt', () => {
  const open = [
    { id: 't1', status: 'open', updatedAt: '2026-11-20T10:00:00Z' },
    { id: 't2', status: 'open', updatedAt: '2026-11-20T12:00:00Z' }
  ];
  const done = [
    { id: 't1', status: 'done', updatedAt: '2026-11-20T11:00:00Z' }, // newer
    { id: 't2', status: 'done', updatedAt: '2026-11-20T09:00:00Z' }, // older (reopened)
    { id: 't3', status: 'done', updatedAt: '2026-11-19T08:00:00Z' }
  ];
  const merged = mergeTaskLists(open, done);
  assert.equal(merged.length, 3);
  const byId = new Map(merged.map((t) => [t.id, t]));
  assert.equal(byId.get('t1').status, 'done');
  assert.equal(byId.get('t2').status, 'open');
  assert.equal(byId.get('t3').status, 'done');
});
