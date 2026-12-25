import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastClientMoveMs, leadScore, scoreWhy } from '../../src/utils/crmLeadViews.js';

const NOW = Date.UTC(2026, 9, 11, 12);
const daysAgo = (d) => new Date(NOW - d * 86400000).toISOString();

test('a bare new lead scores low — no invented 85%', () => {
  const s = leadScore({ name: 'A', status: 'new', createdAt: daysAgo(40) }, NOW);
  assert.equal(s.score, 0);
});

test('facts add up, with reasons', () => {
  const s = leadScore({ status: 'site_visit', type: 'reservation_request', propertyId: 'p1', budget: '3.5 مليون', phone: '010', temperature: 'hot', createdAt: daysAgo(1) }, NOW);
  assert.equal(s.score, 90); // 25 + 25 + 10 + 10 + 10 + 10
  assert.equal(s.parts.reduce((n, p) => n + p.points, 0), s.score, 'the points shown add up to the rating');
  assert.match(scoreWhy(s.parts), /^\+25 /);
  assert.ok(s.reasons.includes('طلب حجز مبدئي'));
});

test('lost / archived / closed', () => {
  assert.equal(leadScore({ status: 'lost', type: 'reservation_request' }, NOW).score, 0);
  assert.equal(leadScore({ status: 'new', isArchived: true }, NOW).score, 0);
  assert.equal(leadScore({ status: 'closed' }, NOW).score, 100);
});

test('the team editing a file does not raise it; the client moving does', () => {
  const old = { status: 'contacted', phone: '010', createdAt: daysAgo(60) };
  const before = leadScore(old, NOW).score;
  assert.equal(leadScore({ ...old, updatedAt: daysAgo(0), lastActivityAt: daysAgo(0), lastContactedAt: daysAgo(0), activityLogs: [{ timestamp: daysAgo(0), action: 'ملاحظة' }] }, NOW).score, before);
  for (const move of [{ lastWhatsAppAt: daysAgo(1) }, { lastRequestAt: daysAgo(1) }, { outcomes: [{ id: 'reached', at: daysAgo(1) }] }, { activityLogs: [{ timestamp: daysAgo(1), action: '🔗 فتح رابط الوحدة: شقة' }] }, { digitalJourney: [{ eventType: 'property_view', timestamp: daysAgo(1) }] }]) {
    assert.ok(leadScore({ ...old, ...move }, NOW).score > before, JSON.stringify(move));
  }
});

test('three unanswered calls in a row and a missed viewing lower it; one answer clears the calls', () => {
  const base = { status: 'contacted', phone: '010', budget: 2000000, createdAt: daysAgo(3) };
  const no = (n) => Array.from({ length: n }, (_, i) => ({ id: 'no_answer', at: daysAgo(3 - i * 0.5) }));
  assert.equal(leadScore({ ...base, outcomes: no(3) }, NOW).score, leadScore(base, NOW).score - 15);
  assert.equal(leadScore({ ...base, outcomes: [...no(3), { id: 'reached', at: daysAgo(1) }] }, NOW).score, leadScore(base, NOW).score);
  assert.equal(leadScore({ ...base, siteVisit: { status: 'no_show' } }, NOW).score, leadScore(base, NOW).score - 10);
});

test('a row from an imported file is not a client who asked today', () => {
  assert.equal(lastClientMoveMs({ source: 'import', createdAt: daysAgo(0) }), 0);
});
