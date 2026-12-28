import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyQuick, needsEveryLead, NO_QUICK } from '../../src/utils/leadQuickFilters.js';
import { sortLeads } from '../../src/utils/crmLeadViews.js';

const leads = [{ id: 'a', budget: '1,500,000' }, { id: 'b', budget: 3000000 }, { id: 'c' }, { id: 'd', budget: 250000, status: 'contacted', outcomes: [{ id: 'no_answer', at: '2026-12-28T09:00:00Z' }] }];
const ids = (list) => list.map((l) => l.id);
const pick = (quick, opts) => ids(applyQuick(leads, { ...NO_QUICK, ...quick }, opts));

test('money sorts both ways and a client with no amount stays last', () => {
  assert.deepEqual(ids(sortLeads(leads, 'value_high')), ['b', 'a', 'd', 'c']);
  assert.deepEqual(ids(sortLeads(leads, 'value_low')), ['d', 'a', 'b', 'c']);
});

test('the quick filters narrow by money, stage, last result and follow-up', () => {
  assert.deepEqual(pick({ price: '1-2m' }), ['a']);
  assert.deepEqual(pick({ price: 'none' }), ['c']);
  assert.deepEqual(pick({ stage: 'contacted' }), ['d']);
  assert.deepEqual(pick({ result: 'no_answer' }), ['d']);
  assert.deepEqual(pick({ result: 'never' }), ['a', 'b', 'c']);
  const now = Date.parse('2026-12-28T10:00:00Z');
  const tasks = [{ id: 't', leadId: 'a', status: 'open', dueAt: '2026-12-20' }, { id: 'u', leadId: 'b', status: 'open', dueAt: '2026-12-28' }];
  assert.deepEqual(pick({ follow: 'late' }, { tasks, now }), ['a']);
  assert.deepEqual(pick({ follow: 'today' }, { tasks, now }), ['b']);
  assert.deepEqual(pick({ follow: 'none' }, { tasks, now }), ['c', 'd']);
});

test('money needs every client; other sorts do not', () => {
  assert.equal(needsEveryLead('value_high', NO_QUICK), true);
  assert.equal(needsEveryLead('newest', { ...NO_QUICK, price: '3m+' }), true);
  assert.equal(needsEveryLead('newest', NO_QUICK), false);
});
