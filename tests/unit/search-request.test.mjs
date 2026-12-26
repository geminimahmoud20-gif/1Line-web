import test from 'node:test';
import assert from 'node:assert/strict';
import { requestOf } from '../../src/utils/buyerRequest.js';
import { buildSearch, closeSearchPatch, searchersOf, searchState } from '../../src/utils/searchRequest.js';

const AREAS = [{ id: 'new_sohag', name_ar: 'سوهاج الجديدة' }];
const now = Date.parse('2026-12-26T10:00:00Z');
const me = { uid: 'sara', name: 'سارة' };
const to = { uid: 'pm', name: 'كريم علي', role: 'property_manager' };
const lead = { id: 'l1', name: 'أحمد', phone: '01012345678', whatsapp: '01012345678', details: { matchAnswers: { kind: 'residential', payment: 'cash', budget: '1000000', areas: ['new_sohag'], advisor: true } } };

test('the listings manager is asked first, never the person asking', () => {
  const people = [{ uid: 'x', name: 'أ', role: 'sales_agent' }, { uid: 'b', name: 'ب', role: 'super_admin' }, to, me];
  assert.deepEqual(searchersOf(people, 'sara').map((p) => p.uid), ['pm', 'b', 'x']);
});

test('opening a search tells the colleague, leaves a task with the opener and never carries the phone', () => {
  const s = buildSearch({ lead, request: requestOf(lead, AREAS), areas: AREAS, found: 0, to, me, now });
  assert.deepEqual(s.mentions.map((m) => m.toUid), ['pm']);
  assert.match(s.note.text, /شقة · المنطقة: سوهاج الجديدة · كاش لحد 1,000,000 ج\.م/);
  assert.deepEqual([s.task.assigneeUid, s.task.leadId, s.task.dueAt], ['sara', 'l1', '2027-01-02']);
  assert.doesNotMatch(JSON.stringify(s), /01012345678/);
  const open = { ...lead, ...s.patch };
  assert.deepEqual(searchState(open, now), { open: true, sent: true, late: false, to: 'كريم علي', daysLeft: 7 });
  assert.equal(searchState(open, now + 8 * 86_400_000).late, true);
  assert.equal(searchState({ ...open, ...closeSearchPatch(open, me, now) }, now).open, false);
});

test('a request from before this is open but reached nobody', () => {
  const old = { hasOpenSearchRequest: true, searchRequest: { status: 'open', deadline: '2026-12-20T00:00:00Z' } };
  assert.deepEqual([searchState(old, now).open, searchState(old, now).sent], [true, false]);
  assert.equal(searchState({}, now).open, false);
});
