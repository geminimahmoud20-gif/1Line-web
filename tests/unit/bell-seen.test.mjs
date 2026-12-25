import test from 'node:test';
import assert from 'node:assert/strict';
import { addOpened, unseenOf } from '../../src/utils/bellSeen.js';
import { leadListFromUrl, ownerFilterFor } from '../../src/utils/leadListLink.js';
import { filterLeads } from '../../src/utils/crmLeadViews.js';

test('a request stays in the bell until it is opened or everything is marked read', () => {
  const items = [{ id: 1, at: 10 }, { id: 2, at: 20, status: 'new' }, { id: 3, at: 30, status: 'contacted' }];
  const ids = (o) => unseenOf(items, { timeOf: (x) => x.at, ...o }).map((x) => x.id);
  assert.deepEqual(ids({}), [1, 2]);
  assert.deepEqual(ids({ opened: ['2'] }), [1]);
  assert.deepEqual(ids({ seenAt: 15 }), [2]);
});

test('opened ids are remembered once each, the newest 300', () => {
  const a = addOpened([], [1, '1', 2]);
  assert.deepEqual([...new Set(a)], ['1', '2']);
  assert.equal(addOpened(a, ['1']), a);
  assert.equal(addOpened([], Array.from({ length: 400 }, (_, i) => i)).length, 300);
});

test('a notification link opens its own list; other links leave the screen alone', () => {
  const { list, who } = leadListFromUrl('?tab=leads&list=late&who=me');
  assert.deepEqual([list, who, ownerFilterFor(who, 'u1'), ownerFilterFor('none', 'u1'), ownerFilterFor('me', '')], ['late', 'me', 'user:u1', 'none', 'all']);
  for (const q of ['', '?tab=leads', '?tab=tasks&list=late', '?tab=leads&list=<x>']) assert.equal(leadListFromUrl(q), null);
  const now = Date.parse('2026-12-28T12:00:00Z');
  const leads = [
    { id: 'late', status: 'new', ownerUid: 'u1', createdAt: '2026-12-27T12:00:00Z' },
    { id: 'other', status: 'new', ownerUid: 'u2', createdAt: '2026-12-27T12:00:00Z' },
    { id: 'fine', status: 'new', ownerUid: 'u1', createdAt: '2026-12-28T11:50:00Z' }
  ];
  assert.deepEqual(filterLeads(leads, { leadFilter: list, ownerFilter: 'user:u1', now }).map((l) => l.id), ['late']);
});
