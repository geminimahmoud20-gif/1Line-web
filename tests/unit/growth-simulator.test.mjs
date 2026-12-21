import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractBaselineFromReports,
  runGrowthSimulation,
  generateBottleneckSolutions,
} from '../../src/utils/growthSimulator.js';

const NOW = Date.parse('2026-12-01T10:00:00Z');
const daysAgo = (d) => new Date(NOW - d * 86400000).toISOString();

const SAMPLE_AREAS = [
  { id: 'sohag_east', name_ar: 'سوهاج شرق' },
  { id: 'new_sohag', name_ar: 'سوهاج الجديدة' },
];

const SAMPLE_MEMBERS = [
  { uid: 'u1', name: 'أحمد', role: 'sales' },
];

const SAMPLE_ACCESS = {
  roles: [{ id: 'sales', name_ar: 'مبيعات', perms: ['ld.edit'] }],
};

test('extractBaselineFromReports derives real counts, utilization, and deficit areas from CRM data', () => {
  const leads = Array.from({ length: 25 }, (_, i) => ({
    id: `l${i}`,
    status: i < 20 ? 'new' : 'site_visit',
    ownerUid: 'u1',
    createdAt: daysAgo(2),
    dealValue: 2000000,
  }));
  const demands = [
    { id: 'd1', area: 'new_sohag', status: 'active' },
    { id: 'd2', area: 'new_sohag', status: 'active' },
  ];
  const properties = [
    { id: 'p1', areaKey: 'sohag_east', status: 'published', type: 'apartment' },
  ];

  const baseline = extractBaselineFromReports({
    leads,
    properties,
    demands,
    members: SAMPLE_MEMBERS,
    access: SAMPLE_ACCESS,
    capacity: { team: { capacity: 20, closed: 3 } },
    areas: SAMPLE_AREAS,
    now: NOW,
  });

  assert.equal(baseline.counts.leads, 25);
  assert.equal(baseline.counts.openLeads, 25);
  assert.equal(baseline.counts.salesHeadcount, 1);
  assert.equal(baseline.counts.teamUtilizationPct, 125);
  assert.equal(baseline.counts.urgentDeficitAreas, 1);
  assert.equal(baseline.defaultLevers.targetMonthlyDeals, 3);
});

test('runGrowthSimulation detects bottleneck shift to Team Capacity when ad spend increases without adding agents', () => {
  const leads = Array.from({ length: 18 }, (_, i) => ({
    id: `l${i}`,
    status: 'new',
    ownerUid: 'u1',
    createdAt: daysAgo(3),
  }));

  const baseline = extractBaselineFromReports({
    leads,
    properties: [{ id: 'p1', areaKey: 'sohag_east', status: 'published', type: 'apartment' }],
    demands: [],
    members: SAMPLE_MEMBERS,
    access: SAMPLE_ACCESS,
    capacity: { team: { capacity: 25, deals: 2 } },
    areas: SAMPLE_AREAS,
    now: NOW,
  });

  // Crank up ad spend 4x without adding headcount => team capacity becomes overloaded (>100%)
  const sim = runGrowthSimulation(baseline, {
    ...baseline.defaultLevers,
    monthlySpendEgp: 30000,
    cplEgp: 200, // 150 leads/mo!
    salesHeadcount: 1,
    capacityPerAgent: 25,
  });

  assert.equal(sim.metrics.projectedLeads, 150);
  assert.ok(sim.metrics.utilizationPct > 100);
  assert.ok(sim.metrics.overloadPenaltyPct > 0);
  assert.equal(sim.primaryBottleneck.id, 'capacity');
  assert.equal(sim.primaryBottleneck.status, 'critical');
});

test('generateBottleneckSolutions produces 3 actionable scenarios that improve expected deals and reduce zero-deal risk', () => {
  const leads = Array.from({ length: 15 }, (_, i) => ({
    id: `l${i}`,
    status: 'new',
    ownerUid: 'u1',
    createdAt: daysAgo(4),
  }));

  const baseline = extractBaselineFromReports({
    leads,
    properties: [],
    demands: [{ id: 'd1', area: 'new_sohag', status: 'active' }],
    members: SAMPLE_MEMBERS,
    access: SAMPLE_ACCESS,
    capacity: { team: { capacity: 20, closed: 3 } },
    areas: SAMPLE_AREAS,
    now: NOW,
  });

  const currentSim = runGrowthSimulation(baseline, {
    ...baseline.defaultLevers,
    qualifyRatePct: 15,
    closingRatePct: 10,
  });

  const solutions = generateBottleneckSolutions(baseline, currentSim);
  assert.equal(solutions.length, 3);
  assert.ok(solutions[0].projectedDeals > currentSim.metrics.expectedDeals);
  assert.ok(solutions[2].zeroRiskPct <= currentSim.metrics.zeroDealRiskPct);
});
