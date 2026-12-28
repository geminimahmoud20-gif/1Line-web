import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectableIds, pickState, toggleGroup, toTomorrow } from '../../src/utils/taskSelection.js';

test('only open tasks can be picked; a group checkbox is all, some or none', () => {
  const ids = selectableIds([{ id: 'a' }, { id: 'b', status: 'done' }, { id: 'c', status: 'open' }]);
  assert.deepEqual(ids, ['a', 'c']);
  assert.equal(pickState([], ids), 'none');
  assert.equal(pickState(['a'], ids), 'some');
  assert.equal(pickState(['a', 'c', 'x'], ids), 'all');
  assert.deepEqual(toggleGroup(['a'], ids), ['a', 'c']);
  assert.deepEqual(toggleGroup(['x', 'a', 'c'], ids), ['x']);
});

test('to tomorrow: late and today move, a later one stays', () => {
  const now = Date.parse('2026-12-28T10:00:00');
  const { moves, skipped } = toTomorrow([{ id: 'late', dueAt: '2026-12-18T09:30' }, { id: 'today', dueAt: '2026-12-28' }, { id: 'next', dueAt: '2027-01-05' }], now);
  assert.deepEqual(moves.map((m) => [m.task.id, m.patch.dueAt]), [['late', '2026-12-29T09:30'], ['today', '2026-12-29']]);
  assert.equal(skipped, 1);
});
