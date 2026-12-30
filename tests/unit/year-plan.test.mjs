import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitYear, cleanPlan, planProgress, yearActuals, sum, salesByMonth, salesYears } from '../../src/utils/yearPlan.js';

test('a year splits into whole months that add up exactly', () => {
  assert.deepEqual(splitYear(24), Array(12).fill(2));
  assert.equal(sum(splitYear(100)), 100);
  const shaped = splitYear(1000, [1, 1, 1, 1, 1, 1, 2, 2, 2, 3, 3, 3]);
  assert.equal(sum(shaped), 1000);
  assert.ok(shaped[11] > shaped[0]);
});

test('only real years, known numbers and twelve months are kept', () => {
  assert.deepEqual(cleanPlan({ x: {}, 2027: { closed: [1, '2'], junk: [1] } })['2027'].closed.slice(0, 3), [1, 2, 0]);
  assert.deepEqual(cleanPlan({ 2027: { closed: [] } }), {});
});

test('what is left and what each remaining month needs', () => {
  const p = planProgress(Array(12).fill(10), [4, 6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 2027, Date.parse('2027-03-10T10:00:00Z'));
  assert.deepEqual([p.target, p.done, p.left, p.monthsLeft, p.perMonth, p.dueSoFar, p.doneSoFar], [120, 10, 110, 10, 11, 20, 10]);
  assert.equal(planProgress(Array(12).fill(1), [], 2027, Date.parse('2026-12-28T10:00:00Z')).monthsLeft, 12);
});

test('actuals fall in the month they happened', () => {
  const a = yearActuals([{ id: 'x', status: 'closed', stageHistory: [{ s: 'closed', at: '2027-02-03T10:00:00Z' }], outcomes: [{ id: 'viewing_done', at: '2027-01-05T10:00:00Z', by: 'a' }] }], 2027);
  assert.equal(a.closed[1], 1);
  assert.equal(a.viewings[0], 1);
});

import { SEASONAL_WEIGHTS, RAMP_WEIGHTS, quarterlyTotals, monthPace, funnelCheck } from '../../src/utils/yearPlan.js';

test('seasonal and ramp splits add up exactly to annual total', () => {
  assert.equal(sum(splitYear(120, SEASONAL_WEIGHTS)), 120);
  assert.equal(sum(splitYear(500000, RAMP_WEIGHTS)), 500000);
});

test('quarterlyTotals aggregates 12 months into 4 quarters', () => {
  assert.deepEqual(quarterlyTotals([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), [6, 15, 24, 33]);
});

test('monthPace detects met, on_pace, behind, and future months', () => {
  const now = Date.parse('2027-03-15T10:00:00Z');
  assert.equal(monthPace(10, 10, 2027, 0, now).status, 'met');
  assert.equal(monthPace(10, 6, 2027, 1, now).status, 'behind');
  const cur = monthPace(30, 15, 2027, 2, now);
  assert.equal(cur.status, 'on_pace');
  assert.equal(cur.dailyNeeded, 1);
  assert.equal(monthPace(10, 0, 2027, 5, now).status, 'future');
});

test('funnelCheck flags illogical targets and estimates required leads', () => {
  const bad = funnelCheck({ closedTarget: 10, viewingsTarget: 5, commissionTarget: 500000 });
  assert.equal(bad.warnings.length, 1);
  assert.equal(bad.warnings[0].id, 'viewings_below_deals');
  assert.equal(bad.impliedAvgCommission, 50000);
  const ok = funnelCheck({ closedTarget: 12, viewingsTarget: 48, commissionTarget: 600000 });
  assert.equal(ok.warnings.length, 0);
  assert.equal(ok.neededLeads, 144);
  assert.equal(ok.neededLeadsPerMonth, 12);
});

import {
  yearForecast,
  yearOverYear,
  quarterlyBreakdown,
  rebalanceRemaining,
  smartRiskAlerts,
  buildPlanCsv
} from '../../src/utils/yearPlan.js';

test('yearForecast computes seasonality-aware projection, YTD pace, and required acceleration', () => {
  const now = Date.parse('2027-07-01T10:00:00Z'); // start of July (~6 months elapsed)
  const months = Array(12).fill(10); // 120 annual
  const onTrackActual = [10, 10, 10, 10, 10, 10, 0, 0, 0, 0, 0, 0]; // 60 done
  const fcOk = yearForecast(months, onTrackActual, 2027, now);
  assert.equal(fcOk.status, 'on_track');
  assert.equal(fcOk.done, 60);
  assert.ok(fcOk.projectedTotal >= 115 && fcOk.projectedTotal <= 125);

  const behindActual = [4, 4, 4, 4, 4, 4, 0, 0, 0, 0, 0, 0]; // 24 done out of ~60 expected
  const fcBad = yearForecast(months, behindActual, 2027, now);
  assert.equal(fcBad.status, 'critical');
  assert.ok(fcBad.projectedGap < 0);
  assert.ok(fcBad.accelerationPct > 100);

  const fcFuture = yearForecast(months, Array(12).fill(0), 2028, now);
  assert.equal(fcFuture.status, 'future');
  assert.equal(fcFuture.requiredMonthlyRate, 10);
});

test('yearOverYear compares exact YTD window and full-year plan against prior year', () => {
  const now = Date.parse('2027-03-20T10:00:00Z');
  const cur = [12, 14, 10, 0, 0, 0, 0, 0, 0, 0, 0, 0]; // YTD = 36
  const prev = [10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10]; // YTD = 30, full = 120
  const plan = Array(12).fill(15); // 180
  const yoy = yearOverYear(cur, prev, plan, 2027, now);
  assert.equal(yoy.curYtd, 36);
  assert.equal(yoy.prevYtd, 30);
  assert.equal(yoy.yoyDelta, 6);
  assert.equal(yoy.yoyPct, 20);
  assert.equal(yoy.planVsPrevPct, 50);
});

test('quarterlyBreakdown computes shareOfYear, variance, and quarter status accurately', () => {
  const now = Date.parse('2027-05-15T10:00:00Z'); // mid Q2
  const months = [10, 10, 10, 10, 10, 10, 10, 10, 10, 20, 20, 20]; // 150 total, Q4 = 60 (40%)
  const actual = [10, 10, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0];
  const qs = quarterlyBreakdown(months, actual, 2027, now);
  assert.equal(qs.length, 4);
  assert.equal(qs[0].status, 'met');
  assert.equal(qs[1].status, 'on_pace');
  assert.equal(qs[2].status, 'future');
  assert.equal(qs[3].shareOfYear, 40);
});

test('rebalanceRemaining locks past months to actuals and preserves annual total across remaining months', () => {
  const now = Date.parse('2027-04-05T10:00:00Z'); // curMonth = 3 (April); Jan-Mar finished
  const months = Array(12).fill(10); // 120
  const actual = [5, 5, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0]; // 12 achieved in Q1, 108 left for 9 months = 12/mo
  const rebalanced = rebalanceRemaining(months, actual, 2027, now);
  assert.deepEqual(rebalanced.slice(0, 3), [5, 5, 2]);
  assert.equal(sum(rebalanced), 120);
  assert.deepEqual(rebalanced.slice(3), Array(9).fill(12));
});

test('smartRiskAlerts detects pace risk, Q4 concentration, team quota gap, and conversion drift', () => {
  const now = Date.parse('2027-06-15T10:00:00Z');
  const plan = {
    closed: [2, 2, 2, 2, 2, 2, 2, 2, 2, 8, 8, 8], // Q4 = 24/42 = 57%
    viewings: [8, 8, 8, 8, 8, 8, 8, 8, 8, 32, 32, 32] // planned 4 viewings/deal
  };
  const actual = {
    closed: [1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0], // 2 deals
    viewings: [6, 5, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0] // 16 viewings => 8 viewings/deal (drift!)
  };
  const alerts = smartRiskAlerts({ plan, actual, peopleMonthly: { closed: 1 }, year: 2027, now });
  const ids = alerts.map((a) => a.id);
  assert.ok(ids.includes('pace_closed'));
  assert.ok(ids.includes('q4_heavy_closed'));
  assert.ok(ids.includes('quota_gap_closed'));
  assert.ok(ids.includes('conversion_drift'));
});

test('buildPlanCsv outputs UTF-8 BOM CSV with months, quarters, and annual total', () => {
  const csv = buildPlanCsv({ closed: Array(12).fill(2) }, { closed: Array(12).fill(1) }, 2027, 'ar');
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('إجمالي Q1'));
  assert.ok(csv.includes('إجمالي 2027'));
  assert.ok(csv.includes('"24"'));
});

import {
  planLeadsFor,
  pipelineCoverage,
  teamPlanContribution
} from '../../src/utils/yearPlan.js';

test('planLeadsFor returns exact leads for closed deals, commission, and viewings by month or year', () => {
  const leads = [
    { id: 'b1', status: 'closed', executedPrice: 2000000, stageHistory: [{ s: 'closed', at: '2027-02-10T10:00:00Z' }], outcomes: [{ id: 'viewing_done', at: '2027-01-12T10:00:00Z', by: 'u1' }] },
    { id: 's1', type: 'seller', status: 'closed', executedPrice: 3000000, stageHistory: [{ s: 'closed', at: '2027-02-20T10:00:00Z' }] },
    { id: 'b2', status: 'closed', executedPrice: 1000000, stageHistory: [{ s: 'closed', at: '2027-05-01T10:00:00Z' }] }
  ];
  assert.equal(planLeadsFor(leads, 2027, 'closed', 1).length, 2);
  assert.equal(planLeadsFor(leads, 2027, 'closed', 1, 'buyer').length, 1);
  assert.equal(planLeadsFor(leads, 2027, 'closed', 1, 'seller').length, 1);
  assert.equal(planLeadsFor(leads, 2027, 'viewings', 0).length, 1);
  assert.equal(planLeadsFor(leads, 2027, 'closed', null).length, 3);
});

test('pipelineCoverage computes stage-weighted commission & deals coverage against remaining plan gap', () => {
  const leads = [
    { id: 'p1', status: 'closing', dealValue: 10000000 }, // buyer 1.5% = 150k, prob 0.8 => weighted 120k
    { id: 'p2', status: 'negotiating', dealValue: 4000000 }, // buyer 1.5% = 60k, prob 0.5 => weighted 30k
    { id: 'p3', status: 'site_visit', dealValue: 2000000 }, // buyer 1.5% = 30k, prob 0.3 => weighted 9k
    { id: 'c1', status: 'closed', executedPrice: 5000000 } // ignored (already closed)
  ];
  const cov = pipelineCoverage(leads, { commission: 200000, closed: 2 });
  assert.equal(cov.openCount, 3);
  assert.equal(cov.closingCount, 1);
  assert.equal(cov.negotiatingCount, 1);
  assert.equal(cov.visitCount, 1);
  assert.equal(cov.weightedCommission, 159000);
  assert.equal(cov.commissionGap, 41000);
  assert.equal(cov.commissionCoveragePct, 80);
  assert.equal(cov.stages.closing.weightedCommission, 120000);
  assert.equal(cov.stages.negotiating.weightedCommission, 30000);
  assert.equal(cov.stages.site_visit.weightedCommission, 9000);
  assert.equal(cov.topDeals.length, 3);
  assert.equal(cov.topDeals[0].id, 'p1');
  assert.equal(cov.weightedDeals, 1.6);
  assert.equal(cov.dealsCoveragePct, 80);
  assert.equal(cov.leads[0].id, 'p1');
});

test('teamPlanContribution ranks advisors by annual commission and calculates share of plan', () => {
  const leads = [
    { id: 'l1', ownerUid: 'u1', status: 'closed', executedPrice: 4000000, stageHistory: [{ s: 'closed', at: '2027-03-05T10:00:00Z' }] }, // 60k
    { id: 'l2', ownerUid: 'u2', status: 'closed', executedPrice: 2000000, stageHistory: [{ s: 'closed', at: '2027-03-10T10:00:00Z' }] }, // 30k
    { id: 'l3', ownerUid: 'u1', status: 'closing', dealValue: 2000000 } // weighted 24k
  ];
  const members = [{ uid: 'u1', name: 'Ahmed' }, { uid: 'u2', name: 'Sara' }];
  const plan = { closed: Array(12).fill(1), commission: Array(12).fill(10000) }; // 12 deals, 120k comm
  const rows = teamPlanContribution(leads, members, 2027, plan);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].name, 'Ahmed');
  assert.equal(rows[0].commission, 60000);
  assert.equal(rows[0].commissionSharePct, 50);
  assert.equal(rows[0].openWeighted, 24000);
  assert.equal(rows[1].name, 'Sara');
  assert.equal(rows[1].commissionSharePct, 25);
});

import { cascadeQuotas, baselineDiff } from '../../src/utils/yearPlan.js';
import { normalizeGoals } from '../../src/utils/goals.js';

test('cascadeQuotas distributes monthly targets equally and by performance with exact sum preservation', () => {
  const members = [
    { uid: 'u1', name: 'Ahmed' },
    { uid: 'u2', name: 'Sara' },
    { uid: 'u3', name: 'Omar', disabled: true },
    { uid: 'u4', name: 'Mona' }
  ];
  const monthTargets = { closed: 10, commission: 500000, viewings: 35 };

  const eq = cascadeQuotas({ monthTargets, members, mode: 'equal' });
  assert.equal(eq.length, 3); // disabled member excluded
  assert.equal(sum(eq.map((r) => r.closed)), 10);
  assert.equal(sum(eq.map((r) => r.commission)), 500000);
  assert.equal(sum(eq.map((r) => r.viewings)), 35);

  const perf = cascadeQuotas({
    monthTargets,
    members,
    teamRows: [{ uid: 'u1', commission: 300000, closed: 6, viewings: 20 }, { uid: 'u2', commission: 100000, closed: 2, viewings: 8 }],
    mode: 'performance'
  });
  assert.equal(sum(perf.map((r) => r.closed)), 10);
  assert.equal(sum(perf.map((r) => r.commission)), 500000);
  assert.ok(perf[0].commission > perf[1].commission);
  assert.ok(perf[2].commission > 0); // 25% floor guarantees newer advisor still gets a realistic quota
});

test('baselineDiff compares revised plan vs locked baseline and normalizeGoals preserves planBaseline', () => {
  const base = { closed: Array(12).fill(2), commission: Array(12).fill(100000) }; // 24 deals, 1.2M
  const revised = { closed: Array(12).fill(3), commission: Array(12).fill(125000) }; // 36 deals, 1.5M
  const diff = baselineDiff(revised, base);
  assert.equal(diff.hasBaseline, true);
  assert.equal(diff.hasChanges, true);
  assert.equal(diff.keys.closed.delta, 12);
  assert.equal(diff.keys.closed.deltaPct, 50);
  assert.equal(diff.keys.commission.delta, 300000);
  assert.equal(diff.keys.commission.deltaPct, 25);

  const normalized = normalizeGoals({ team: { plan: { 2027: revised }, planBaseline: { 2027: base } } });
  assert.equal(sum(normalized.team.planBaseline['2027'].commission), 1200000);
});




test('the month-by-month sales rows leave archived files out', () => {
  const day = Date.UTC(2026, 2, 10);
  const at = [{ s: 'closed', at: day }];
  const leads = [
    { id: 'a', createdAt: day, status: 'closed', stageHistory: at },
    { id: 'b', createdAt: day, status: 'closed', stageHistory: at, isArchived: true },
    { id: 'c', createdAt: Date.UTC(2025, 4, 1), status: 'new' }
  ];
  const rows = salesByMonth(leads, 2026);
  assert.equal(rows.newLeads[2], 1);
  assert.equal(rows.closed[2], 1);
  assert.deepEqual(salesYears(leads, day), [2026, 2025]);
  assert.equal(planLeadsFor(leads, 2026, 'closed', 2).length, 1);
  assert.equal(teamPlanContribution(leads, [], 2026).reduce((n, r) => n + r.closed, 0), 1);
});
