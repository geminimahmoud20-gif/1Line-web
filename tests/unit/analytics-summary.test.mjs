import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sumDays, kpis, funnel, demand, visitorInterests, dayRange, formatSeconds, topEntries, periodDelta, uniqueVisitors, cairoDayStart, sourceRows } from '../../src/utils/analyticsSummary.js';

const shards = [
  { id: '2026-10-09_0', date: '2026-10-09', sessions: 10, visitors: 8, pageViews: 40, propertyViews: 20, engagedViews: 5, engagedSeconds: 500,
    contacts: { whatsapp: 3 }, leads: 1, funnel: { viewed: 7, contacted: 3, lead: 1 }, viewAreas: { east: 10, tahta: 2 }, searchAreas: { tahta: 5 },
    viewBands: { m2_3: 4 }, calcBands: { m2_3: 1 }, batches: 30, anonymousBatches: 6, updatedAt: { toMillis: () => 0, seconds: 1 } },
  { id: '2026-10-10_3', date: '2026-10-10', sessions: 10, visitors: 9, contacts: { whatsapp: 1, phone: 1 }, leads: 1, funnel: { viewed: 5 }, batches: 10 },
];

test('sums shards per day and overall, ignoring timestamps', () => {
  const { totals, byDay } = sumDays(shards);
  assert.equal(totals.sessions, 20);
  assert.equal(totals.contacts.whatsapp, 4);
  assert.equal(totals.updatedAt, undefined);
  assert.equal(byDay['2026-10-10'].visitors, 9);
});

test('kpis, funnel and demand', () => {
  const { totals } = sumDays(shards);
  const k = kpis(totals, 17);
  assert.equal(k.contacts, 5);
  assert.equal(k.conversionRate, 10);
  assert.equal(k.conversionRatePerVisitor, 11.8); // 2 leads / 17 visitors
  assert.equal(k.pagesPerVisit, 2); // 40 pageViews / 20 sessions
  assert.equal(k.avgReadSeconds, 100);
  assert.equal(k.anonymousShare, 15);
  const f = funnel(totals);
  assert.deepEqual(f.map((s) => s.count), [20, 12, 0, 0, 3, 1]);
  const d = demand(totals);
  assert.deepEqual(d.areas[0], ['east', 10]);
  assert.deepEqual(d.areas[1], ['tahta', 7]);
  assert.deepEqual(d.bands.find(([id]) => id === 'm2_3'), ['m2_3', 5]);
});

test('visitor interests and helpers', () => {
  const v = visitorInterests({ intent: 30, areas: { girga: 6, east: 1 }, props: { 'prop-1': 2, 'prop-2': 1 }, propSecs: { 'prop-2': 300 }, contacts: { whatsapp: 2 } });
  assert.equal(v.level, 'hot');
  assert.equal(v.topProps[0].id, 'prop-2');
  assert.equal(v.contacts, 2);
  assert.deepEqual(dayRange(3, Date.UTC(2026, 9, 10, 12)), ['2026-10-08', '2026-10-09', '2026-10-10']);
  assert.equal(formatSeconds(200), '3د 20ث');
  assert.deepEqual(topEntries({ a: 0, b: 2 }), [['b', 2]]);
});

test('calculator funnel: opens vs completed, with drop-off %', () => {
  const k1 = kpis({ calculatorOpens: 20, calculatorUses: 8 });
  assert.equal(k1.calculatorOpens, 20);
  assert.equal(k1.calculatorUses, 8);
  assert.equal(k1.calculatorDropoffRate, 60);
  // No opens tracked yet (older data, or the feature just shipped): nothing to compare against
  assert.equal(kpis({ calculatorUses: 3 }).calculatorDropoffRate, null);
});

test('periodDelta: % change vs the previous period', () => {
  assert.equal(periodDelta(120, 100), 20);
  assert.equal(periodDelta(80, 100), -20);
  assert.equal(periodDelta(0, 0), 0);
  assert.equal(periodDelta(5, 0), null); // no baseline to compare against
});

test('the team’s own visits are a separate figure, not part of the headline numbers', async () => {
  const { kpis, sumDays } = await import('../../src/utils/analyticsSummary.js');
  const { totals } = sumDays([
    { date: '2026-11-13', sessions: 10, pageViews: 30, internal: { sessions: 4, pageViews: 9, contacts: 2 } },
    { date: '2026-11-13', sessions: 5, internal: { sessions: 1, leads: 1 } }
  ]);
  const k = kpis(totals);
  assert.equal(k.sessions, 15);
  assert.deepEqual(k.internal, { sessions: 5, pageViews: 9, contacts: 2, leads: 1 });
  assert.deepEqual(kpis({}).internal, { sessions: 0, pageViews: 0, contacts: 0, leads: 0 });
});

test('people are counted once however many days they came, and the old way says it is not people', () => {
  // One person on ten days running, a second who came on the 12th and had last been here in November
  const byDay = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`2026-12-${10 + i}`, { visitors: 1, visitorGaps: i ? { 1: 1 } : { n: 1 } }]));
  byDay['2026-12-12'] = { visitors: 2, visitorGaps: { 1: 1, 20: 1 } };
  assert.equal(uniqueVisitors(byDay, '2026-12-10', '2026-12-19'), 2);
  assert.equal(uniqueVisitors(byDay, '2026-12-13', '2026-12-13'), 1);
  assert.equal(uniqueVisitors({ ...byDay, '2026-12-11': { visitors: 1 } }, '2026-12-10', '2026-12-19'), null, 'a day recorded before the gaps');
  const old = kpis({ visitors: 11, leads: 1 });
  assert.equal(old.visitorsExact, false);
  assert.equal(old.conversionRatePerVisitor, null);
  assert.equal(kpis({ visitors: 11, leads: 1 }, 2).conversionRatePerVisitor, 50);
});

test('a Cairo day starts at the right moment, winter and summer', () => {
  assert.equal(new Date(cairoDayStart('2026-12-25')).toISOString(), '2026-12-24T22:00:00.000Z');
  assert.equal(new Date(cairoDayStart('2026-07-25')).toISOString(), '2026-07-24T21:00:00.000Z');
});

test('one source is one row, whatever the link called it', () => {
  assert.deepEqual(sourceRows({ sources: { fb: 3, facebook: 4, fb_ads: 1, ig: 2, direct: 5 } }), [['facebook', 8], ['direct', 5], ['instagram', 2]]);
});
