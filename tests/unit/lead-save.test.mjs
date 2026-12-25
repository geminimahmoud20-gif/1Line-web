import test from 'node:test';
import assert from 'node:assert/strict';
import { planLeadSave, onlyChanges, formChanges, linesAdded, conflictText } from '../../src/utils/leadSave.js';

const line = (n) => ({ timestamp: `2026-12-${String(n).padStart(2, '0')}T10:00:00Z`, action: `سطر ${n}` });
const base = { status: 'contacted', budget: 1000000, notes: 'قديم', lastEditedBy: 'سارة', activityLogs: [line(2), line(1)], stageHistory: [{ s: 'new', at: 'a' }], details: { area: 'east', size: 100 } };

test('a note adds its line and leaves the rest of the history alone', () => {
  const p = planLeadSave({ next: { activityLogs: [line(3), line(2), line(1)], lastActivityAt: 'x' }, base });
  assert.deepEqual(p.append, { activityLogs: [line(3)] });
  assert.deepEqual(p.fields, { lastActivityAt: 'x' });
});

test('a client opened from outside the list: one new line never replaces the whole log', () => {
  const p = planLeadSave({ next: { status: 'inactive', activityLogs: [line(3)] }, saved: base });
  assert.deepEqual(p.append.activityLogs, [line(3)]);
  assert.equal(p.fields.activityLogs, undefined);
  assert.equal(p.fields.status, 'inactive');
});

test('lines taken out on purpose stay out; a full list drops only its oldest', () => {
  assert.equal(planLeadSave({ next: { activityLogs: [line(2)] }, base }).fields.activityLogs.length, 1);
  const full = Array.from({ length: 100 }, (_, i) => line(i));
  assert.deepEqual(linesAdded([line(200), ...full.slice(0, 99)], full, 100), [line(200)]);
  const long = Array.from({ length: 150 }, (_, i) => line(i));
  const p = planLeadSave({ next: { activityLogs: [line(200), ...long].slice(0, 100) }, base: { activityLogs: long } });
  assert.equal(p.fields.activityLogs.length, 100);
  assert.deepEqual(p.fields.activityLogs[0], line(200));
});

test('a form sends the boxes that were changed, not the ones a colleague corrected meanwhile', () => {
  const now = { ...base, budget: 2000000, details: { area: 'east', size: 100, floor: '3' } };
  const sent = formChanges({ status: 'contacted', budget: 1000000, details: { area: 'tahta', size: 100 } }, base, now);
  assert.deepEqual(sent, { details: { area: 'tahta', size: 100, floor: '3' } });
  assert.deepEqual(planLeadSave({ next: sent, base: now }).fields, { details: { area: 'tahta' } });
  assert.deepEqual(onlyChanges({ rooms: '', temperature: null }, {}), {});
});

test('the same field changed by both is reported; different fields both go through', () => {
  const saved = { ...base, status: 'negotiating', details: { area: 'east', size: 120 } };
  const clash = planLeadSave({ next: { status: 'lost' }, base, saved });
  assert.deepEqual(clash.conflict, { fields: ['status'], by: 'سارة' });
  assert.match(conflictText(clash.conflict), /سارة غيّر المرحلة قبلك/);
  assert.equal(planLeadSave({ next: { budget: 5 }, base, saved }).conflict, null);
  assert.equal(planLeadSave({ next: { status: 'negotiating' }, base, saved }).conflict, null); // the same choice twice
  assert.deepEqual(planLeadSave({ next: { details: { area: 'east', size: 90 } }, base, saved }).conflict.fields, ['size']);
  assert.equal(planLeadSave({ next: { version: 3, lastActivityAt: 'b' }, base: { ...base, version: 1 }, saved: { ...saved, version: 2 } }).conflict, null);
});

test("a note written on an older copy goes above the colleague's", () => {
  const saved = { ...base, notes: 'سطر الزميل\nقديم' };
  assert.equal(planLeadSave({ next: { notes: 'سطري\nقديم' }, base, saved }).fields.notes, 'سطري\nسطر الزميل\nقديم');
  assert.deepEqual(planLeadSave({ next: { notes: 'نص تاني خالص' }, base, saved }).conflict.fields, ['notes']);
});

test('server jobs that add a line keep the newest ones, wherever they sit in the stored list', async () => {
  const { logsOf } = await import('../../src/utils/leadHistoryMerge.js');
  const { reassignFields } = await import('../../api/_assign-core.js');
  const at = (n) => ({ timestamp: new Date(Date.UTC(2026, 0, n)).toISOString(), action: `سطر ${n}` });
  const stored = [...Array.from({ length: 119 }, (_, i) => at(119 - i)), at(120)]; // the newest one appended last
  assert.equal(logsOf({ activityLogs: stored })[0].action, 'سطر 120');
  const { activityLogs } = reassignFields({ uid: 'u2', name: 'كريم', desk: 'Sales Team B' }, { id: 'x', ownerUid: 'u1', activityLogs: stored }, '2026-06-01T00:00:00Z');
  assert.equal(activityLogs.length, 100);
  assert.equal(activityLogs[1].action, 'سطر 120');
  const { readFileSync, readdirSync } = await import('node:fs');
  for (const dir of ['api', 'scripts']) {
    const url = new URL(`../../${dir}/`, import.meta.url);
    for (const f of readdirSync(url).filter((x) => /\.m?js$/.test(x))) assert.doesNotMatch(readFileSync(new URL(f, url), 'utf8'), /\.\.\.\(Array\.isArray\([\w.]+activityLogs/, f);
  }
});
