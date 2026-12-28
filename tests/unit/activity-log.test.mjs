import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attemptsOf, outcomeEntry } from '../../src/utils/stageGate.js';
import { buildTimeline } from '../../src/utils/clientTimeline.js';
import { cancelLine, logCancelled } from '../../src/utils/taskLog.js';

const at = (m) => new Date(Date.parse('2026-12-28T13:00:00Z') + m * 60_000).toISOString();
const miss = (m, by = 'u1') => ({ id: 'no_answer', at: at(m), by });

test('three «لم يرد» within minutes by one person are one try; spread out or by another they count', () => {
  assert.equal(attemptsOf({ outcomes: [miss(0), miss(0.5), miss(1)] }), 1);
  assert.equal(attemptsOf({ outcomes: [miss(0), miss(60), miss(120)] }), 3);
  assert.equal(attemptsOf({ outcomes: [miss(0), miss(1, 'u2')] }), 2);
  assert.equal(attemptsOf({ outcomes: [miss(0), { id: 'reached', at: at(60), by: 'u1' }, miss(120)] }), 1);
});

test('a result keeps how and from which task; a task and its result are one line', () => {
  const e = outcomeEntry('no_answer', { uid: 'u1', name: 'سارة' }, { via: 'call', taskId: 't1' });
  assert.equal(e.via, 'call');
  assert.equal(e.taskId, 't1');
  assert.equal(outcomeEntry('reached', {}, { via: 'docs' }).via, undefined);
  const { events } = buildTimeline({ activityLogs: [
    { timestamp: at(0), action: 'أنجز مهمة: أول اتصال', agent: 'سارة' },
    { timestamp: at(0.01), action: 'نتيجة النشاط: لم يرد · محاولة 1', kind: 'outcome', agent: 'سارة' },
    { timestamp: at(-60), action: 'تعيين المسؤول: من أ إلى ب', agent: 'سارة' },
    { timestamp: at(-59), action: 'تعيين المسؤول: من أ إلى ب', agent: 'سارة' }
  ] });
  assert.deepEqual(events.map((x) => x.text), ['نتيجة النشاط: لم يرد · محاولة 1 · من مهمة: أول اتصال', 'تعيين المسؤول: من أ إلى ب']);
});

test('a task called off is its own line, one save per client, and no result', () => {
  assert.equal(cancelLine([{ title: 'اتصال' }]).action, 'ألغى مهمة: اتصال');
  assert.equal(cancelLine([{ title: 'أ' }, { title: 'ب' }]).action, 'ألغى 2 مهام: أ، ب');
  const saves = [];
  logCancelled([{ leadId: 'c1', title: 'أ' }, { leadId: 'c1', title: 'ب' }, { title: 'بلا عميل' }], () => ({ id: 'c1', version: 3, activityLogs: [] }), (...a) => saves.push(a), { uid: 'u1' });
  assert.equal(saves.length, 1);
  assert.deepEqual(Object.keys(saves[0][1]), ['activityLogs']);
  assert.equal(buildTimeline({ activityLogs: saves[0][1].activityLogs }).events[0].kind, 'cancel');
});
