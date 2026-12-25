import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookingPatch, bookingProblem, clashes, lostBooking, viewingMessage, viewingPatch, viewingsFrom, viewingsToHandle, weekDays } from '../../src/utils/viewings.js';
import { getLeadVisitDate, getLeadVisitSlot } from '../../src/utils/crmLeadViews.js';

const now = new Date('2026-12-25T10:00:00').getTime(); // a Friday
const me = { uid: 'u1', name: 'سارة' };
const lead = (over = {}) => ({ id: 'a', name: 'منى السيد علي', status: 'contacted', createdAt: '2026-12-24T10:00:00.000Z', stageHistory: [{ s: 'contacted', at: '2026-12-24T10:00:00.000Z' }], ...over });
const form = { day: '2026-12-26', time: '17:00', propertyId: 'p1', property: { title_ar: 'شقة الكورنيش' }, withName: 'سارة', place: 'مقر الشركة' };
const task = (over = {}) => ({ id: 't1', kind: 'visit', status: 'open', leadId: 'a', leadName: 'منى', title: 'معاينة', dueAt: '2026-12-26T17:00', assigneeUid: 'u1', assigneeName: 'سارة', ...over });

test('a booking logs the result once, moves the client to viewing, and a new time only changes the day', () => {
  const p = bookingPatch(lead(), form, me, { now, taskId: 't1' });
  assert.equal(p.lastOutcome, 'viewing_set');
  assert.equal(p.status, 'site_visit');
  assert.equal(p.siteVisit.status, 'booked');
  assert.equal(p.siteVisit.taskId, 't1');
  assert.equal(p.nextFollowUpAt, new Date('2026-12-26T17:00:00').toISOString());
  const booked = { ...lead(), ...p };
  const q = bookingPatch(booked, { ...form, day: '2026-12-28' }, me, { now, taskId: 't1' });
  assert.equal(q.outcomes, undefined, 'the same viewing is not counted twice');
  assert.equal(q.status, undefined);
  assert.match(q.activityLogs[0].action, /اتغيّر ميعاد المعاينة/);
  assert.equal(q.activityLogs.length, p.activityLogs.length + 1);
});

test('a stage the screen refuses still keeps the booking; a client further on is not moved back', () => {
  assert.equal(bookingPatch(lead(), form, me, { now, mayMove: () => false }).status, undefined);
  assert.equal(bookingPatch(lead({ status: 'negotiating' }), form, me, { now }).status, undefined);
  assert.equal(bookingPatch(lead({ status: 'new', stageHistory: [] }), form, me, { now }).status, 'site_visit');
});

test('a booking needs a day, an hour that has not passed, and a place', () => {
  assert.equal(bookingProblem(form, now), '');
  assert.ok(bookingProblem({ ...form, time: '' }, now));
  assert.ok(bookingProblem({ ...form, day: '2026-12-25', time: '08:00' }, now));
  assert.ok(bookingProblem({ ...form, propertyId: '', place: ' ' }, now));
  assert.equal(bookingProblem({ ...form, propertyId: '' }, now), '');
});

test('one viewing shows once, whichever records it left behind', () => {
  const booked = { ...lead(), ...bookingPatch(lead(), form, me, { now, taskId: 't1' }) };
  assert.deepEqual(viewingsFrom({ tasks: [task(), task({ id: 't2' })], leads: [booked], now }).map((v) => [v.key, v.status, v.title]), [['t1', 'booked', 'شقة الكورنيش']]);
  assert.deepEqual(viewingsFrom({ tasks: [task({ id: 't2' }), task()], leads: [booked], now }).map((v) => v.key), ['t1'], 'in any order');
  assert.equal(viewingsFrom({ tasks: [], leads: [booked], now })[0].time, '17:00', 'before the task arrives');
  assert.equal(viewingsFrom({ tasks: [task()], leads: [], now })[0].name, 'منى', 'a client outside the loaded list');
});

test('older bookings are read: a visit without a task, the old drawer\'s date, a request from the site', () => {
  const rows = viewingsFrom({ now, leads: [
    lead({ id: 'old', siteVisit: { visitDate: '2026-12-27', visitTime: '16:00', propertyTitle: 'x' } }),
    lead({ id: 'drawer', status: 'site_visit', viewingPropertyId: 'p2', nextFollowUpAt: new Date('2026-12-28T12:30:00').toISOString() }),
    lead({ id: 'ask', details: { visitDate: '2026-12-29', visitSlot: 'evening', propertyId: 'p3' } }),
    lead({ id: 'stale', details: { visitDate: '2026-11-01' } }),
    lead({ id: 'word', details: { visitDate: 'الخميس' } }),
    lead({ id: 'lost', status: 'lost', siteVisit: { visitDate: '2026-12-27', visitTime: '16:00' } }),
    lead({ id: 'gone', isArchived: true, details: { visitDate: '2026-12-29' } })
  ] });
  assert.deepEqual(rows.map((v) => [v.leadId, v.status, v.time]).sort(), [['ask', 'requested', ''], ['drawer', 'booked', '12:30'], ['old', 'booked', '16:00'], ['word', 'requested', '']]);
  assert.equal(rows.find((v) => v.leadId === 'word').wish, 'الخميس');
});

test('what happened: done logs the result, no-show and cancel do not; the calendar follows', () => {
  const booked = { ...lead(), ...bookingPatch(lead(), form, me, { now, taskId: 't1' }) };
  const [v] = viewingsFrom({ tasks: [task()], leads: [booked], now });
  const after = (step, t = {}) => viewingsFrom({ tasks: [task(t)], leads: [{ ...booked, ...viewingPatch(v, step, me, { now }) }], now })[0].status;
  assert.equal(after('sent'), 'booked');
  assert.equal(after('confirmed'), 'confirmed');
  assert.equal(after('done', { status: 'done' }), 'done');
  assert.equal(after('no_show', { status: 'done' }), 'no_show');
  assert.equal(after('cancelled', { status: 'done' }), 'cancelled');
  assert.equal(viewingPatch(v, 'done', me, { now }).lastOutcome, 'viewing_done');
  assert.equal(viewingPatch(v, 'done', me, { now }).siteVisit.completed, undefined, 'the written report is still asked for');
  assert.equal(viewingPatch(v, 'no_show', me, { now }).outcomes, undefined);
  const again = bookingPatch({ ...booked, ...viewingPatch(v, 'no_show', me, { now }) }, form, me, { now, taskId: 't9' });
  assert.equal(again.lastOutcome, 'viewing_set', 'a new booking after a no-show is a new viewing');
});

test('what needs someone, and clashes', () => {
  const tasks = [task(), task({ id: 't3', leadId: 'b', leadName: 'خالد', dueAt: '2026-12-24T12:00' })];
  const list = viewingsFrom({ tasks, leads: [], now });
  const todo = viewingsToHandle(list, now);
  assert.deepEqual([todo.overdue.map((v) => v.key), todo.tomorrow.map((v) => v.key)], [['t3'], ['t1']]);
  const at = { day: '2026-12-26', time: '18:00', leadId: 'z' };
  assert.equal(clashes(list, { ...at, assigneeUid: 'u1' }).length, 1);
  assert.equal(clashes(list, { ...at, assigneeUid: 'u2' }).length, 0);
  assert.equal(clashes(list, { ...at, time: '19:00', assigneeUid: 'u1' }).length, 0);
  assert.equal(clashes(list, { ...at, leadId: 'a', assigneeUid: 'u1' }).length, 0, 'the same client is being moved');
});

test('the seven days start today; the message carries the day, the hour and no code', () => {
  assert.deepEqual([weekDays(now)[0], weekDays(now)[6], weekDays(now, 1)[0]], ['2026-12-25', '2026-12-31', '2027-01-01']);
  const text = viewingMessage({ name: 'منى السيد علي', title: 'شقة الكورنيش', place: 'مقر الشركة', withName: 'سارة', day: '2026-12-26', time: '17:00' }, 'confirm');
  assert.match(text, /منى السيد/);
  assert.match(text, /السبت/);
  assert.match(text, /5:00/);
});

test('the booked day wins over the day the client asked for', () => {
  const l = { details: { visitDate: '2026-12-20', visitSlot: 'evening' }, siteVisit: { visitDate: '2026-12-26', visitTime: '17:00' } };
  assert.equal(getLeadVisitDate(l), '2026-12-26');
  assert.equal(getLeadVisitSlot(l), '17:00');
});

test('an earlier visit\'s report or reminder does not carry over to a new booking', () => {
  const old = lead({ siteVisit: { visitDate: '2026-12-20', visitTime: '10:00', status: 'done', completed: true, completedAt: '2026-12-20T10:00:00.000Z', remindedAt: 'x' } });
  const p = bookingPatch(old, form, me, { now, taskId: 't1' });
  assert.equal(p.siteVisit.remindedAt, '');
  const merged = { ...old, ...p, siteVisit: { ...old.siteVisit, ...p.siteVisit } };
  assert.equal(viewingsFrom({ tasks: [task()], leads: [merged], now })[0].status, 'booked');
  merged.siteVisit.completedAt = '2026-12-26T16:00:00.000Z';
  assert.equal(viewingsFrom({ tasks: [task()], leads: [merged], now })[0].status, 'done');
});

test('a to-do about viewings is not an appointment', () => {
  const todo = task({ id: 'cad-a-2', title: 'رتّب معاينة', dueAt: '2026-12-26' });
  assert.deepEqual(viewingsFrom({ tasks: [todo], leads: [lead()], now }), []);
  assert.deepEqual(viewingsFrom({ tasks: [todo], leads: [], now }), []);
});

test('a no-show stays a no-show after booking again, and a task left behind does not show', () => {
  const missed = lead({ siteVisit: { visitDate: '2026-12-24', visitTime: '12:00', status: 'no_show', taskId: 'view-a-1' } });
  const again = { ...missed, ...bookingPatch(missed, form, me, { now, taskId: 'view-a-2' }) };
  const tasks = [task({ id: 'view-a-1', status: 'done', dueAt: '2026-12-24T12:00' }), task({ id: 'view-a-2' }), task({ id: 'view-a-0', dueAt: '2026-12-27T12:00' })];
  assert.deepEqual(viewingsFrom({ tasks, leads: [again], now }).map((v) => [v.key, v.status]), [['view-a-1', 'no_show'], ['view-a-2', 'booked']]);
});

test('two bookings in the same moment: the one off the record closes or moves its task', () => {
  const mine = { taskId: 'v1', visitDate: '2026-12-26', visitTime: '15:00' };
  assert.equal(lostBooking(mine, { ...mine, status: 'confirmed' }), null);
  assert.equal(lostBooking(mine, undefined), null);
  assert.deepEqual(lostBooking(mine, { taskId: 'v2', visitDate: '2026-12-26', visitTime: '17:00' }), { close: true });
  assert.deepEqual(lostBooking(mine, { ...mine, visitTime: '17:00' }), { dueAt: '2026-12-26T17:00' });
});
