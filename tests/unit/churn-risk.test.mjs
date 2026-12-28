import test from 'node:test';
import assert from 'node:assert/strict';
import { churnRisk, highChurnRiskLeads, CHURN_RISK_HIGH, CHURN_RISK_MEDIUM } from '../../src/utils/churnRisk.js';

const NOW = Date.parse('2026-12-28T12:00:00Z');
const DAY = 24 * 3600 * 1000;

test('churnRisk: null for a lead that already ended, one way or another', () => {
  assert.equal(churnRisk({ status: 'closed' }, { now: NOW }), null);
  assert.equal(churnRisk({ status: 'lost' }, { now: NOW }), null);
  assert.equal(churnRisk({ status: 'new', isArchived: true }, { now: NOW }), null);
});

test('churnRisk: an engaged, fresh lead with an open task is low risk', () => {
  const lead = {
    id: 'a', status: 'site_visit', budget: 1000000, propertyId: 'p1',
    createdAt: new Date(NOW - 2 * DAY).toISOString(),
    lastActivityAt: new Date(NOW - 1 * DAY).toISOString(),
    lastRequestAt: new Date(NOW - 1 * DAY).toISOString(),
    outcomes: [{ id: 'viewing_done', at: NOW - 1 * DAY }],
    temperature: 'hot'
  };
  const r = churnRisk(lead, { hasOpenTask: true, now: NOW });
  assert.equal(r.level, 'low');
  assert.ok(r.score < CHURN_RISK_MEDIUM);
});

test('churnRisk: silent, stale, no task scheduled, cold, and a dead no_answer streak → high risk with reasons', () => {
  const lead = {
    id: 'b', status: 'contacted', temperature: 'cold',
    createdAt: new Date(NOW - 40 * DAY).toISOString(),
    lastActivityAt: new Date(NOW - 20 * DAY).toISOString(), // stale (> 48h) and > 30 days since the client moved
    outcomes: [
      { id: 'no_answer', at: NOW - 35 * DAY }, { id: 'no_answer', at: NOW - 30 * DAY }, { id: 'no_answer', at: NOW - 25 * DAY }
    ]
  };
  const r = churnRisk(lead, { hasOpenTask: false, now: NOW });
  assert.equal(r.level, 'high');
  assert.ok(r.score >= CHURN_RISK_HIGH);
  assert.ok(r.reasons.some((x) => x.includes('راكد')));
  assert.ok(r.reasons.some((x) => x.includes('متجدولة')));
  assert.ok(r.reasons.some((x) => x.includes('ماردش')));
});

test('a stalled lead with a task already open scores lower risk than the same lead with none', () => {
  const lead = {
    id: 'c', status: 'negotiating',
    createdAt: new Date(NOW - 10 * DAY).toISOString(),
    lastActivityAt: new Date(NOW - 5 * DAY).toISOString()
  };
  const withTask = churnRisk(lead, { hasOpenTask: true, now: NOW });
  const withoutTask = churnRisk(lead, { hasOpenTask: false, now: NOW });
  assert.ok(withoutTask.score > withTask.score);
});

test('highChurnRiskLeads: only the high-risk ones, buyer and owner countable apart', () => {
  const leads = [
    { id: '1', status: 'contacted', type: 'buyer', temperature: 'cold', createdAt: new Date(NOW - 40 * DAY).toISOString(), lastActivityAt: new Date(NOW - 20 * DAY).toISOString() },
    { id: '2', status: 'contacted', type: 'seller', details: { askingPrice: 1000000 }, temperature: 'cold', createdAt: new Date(NOW - 40 * DAY).toISOString(), lastActivityAt: new Date(NOW - 20 * DAY).toISOString() },
    { id: '3', status: 'contacted', phone: '01012345678', budget: 500000, lastActivityAt: new Date(NOW - 1 * DAY).toISOString(), createdAt: new Date(NOW - 1 * DAY).toISOString(), temperature: 'hot' }
  ];
  const atRisk = highChurnRiskLeads(leads, new Set(['3']), NOW);
  assert.equal(atRisk.length, 2);
  assert.deepEqual(atRisk.map((r) => r.lead.id).sort(), ['1', '2']);
});
