// =============================================================
//  «محاكي النمو وكشف الاختناقات» (Interactive Growth & Bottleneck Simulator)
//  Reads real CRM reports (flowReport, orgReport, moneyReport, detectAreaSupplyDeficits,
//  goals, ad spend) to extract the live operational baseline, identifies the primary
//  Theory-of-Constraints bottleneck, simulates "What-If" changes on internal variables,
//  and computes concrete solution scenarios to break the bottleneck.
//  Pure JS: tested in tests/unit/growth-simulator.test.mjs
// =============================================================
import { flowReport } from './flowReport.js';
import { orgReport, DEFAULT_CAPACITY } from './orgReport.js';
import { moneyReport, funnelSteps } from './moneyReport.js';
import { detectAreaSupplyDeficits } from './supplyGapMatcher.js';
import { leadCommission, dealValue } from './commission.js';
import { isActiveListing } from './listingDedupe.js';
import { leadCreatedMs } from './crmLeadViews.js';

const DAY_MS = 86400000;
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const round1 = (n) => Math.round(n * 10) / 10;

// Poisson probability of 0 events in a month when expected rate is lambda: e^(-lambda)
const poissonZeroPct = (lambda) => {
  if (!(lambda > 0)) return 100;
  return round1(Math.exp(-lambda) * 100);
};

/**
 * Extracts the live system baseline from actual CRM data and reports.
 */
export function extractBaselineFromReports({
  leads = [],
  properties = [],
  demands = [],
  members = [],
  access = {},
  capacity = {},
  spend = {},
  areas = [],
  now = Date.now(),
} = {}) {
  const flow = flowReport(leads, { now });
  const org = orgReport(leads, members, access, capacity, { now });
  const money = moneyReport(leads, { spend, now });
  const funnel = money.funnel || funnelSteps(leads);
  const deficits = detectAreaSupplyDeficits(properties, demands, areas);

  // Recent 30-day lead inflow (falls back to average monthly or active open leads if dates are sparse)
  const cutoff30 = now - 30 * DAY_MS;
  const recentLeads = leads.filter((l) => l && !l.isArchived && leadCreatedMs(l) >= cutoff30).length;
  const totalNonArchived = leads.filter((l) => l && !l.isArchived).length;
  const monthlyLeads = recentLeads > 0 ? recentLeads : Math.max(totalNonArchived, flow.totals.open, 10);

  // Funnel conversion rates from real stage history
  const stepMap = Object.fromEntries((funnel.steps || []).map((s) => [s.id, s]));
  const totalReached = stepMap.new?.reached || monthlyLeads || 1;
  // `reached` is cumulative (a client who closed also counts as having reached the viewing), so no summing
  const visitReached = stepMap.site_visit?.reached || 0;
  const wonReached = stepMap.closed?.reached || 0;

  // Use real funnel ratios when sample >= 5, else realistic CRM defaults
  const rawQualifyPct = totalReached >= 5 && stepMap.site_visit
    ? clamp(Math.round((stepMap.site_visit.reached / totalReached) * 100), 5, 85)
    : 28;
  const rawClosingPct = (stepMap.site_visit?.reached || 0) >= 3
    ? clamp(Math.round((wonReached / stepMap.site_visit.reached) * 100), 4, 70)
    : 16;

  // Marketing spend & CPL from real logged spend (or estimated baseline if not entered yet)
  const hasRealSpend = Boolean(money.ads?.hasSpend && money.ads.spend > 0);
  const realCpl = hasRealSpend && money.ads.costPerLead > 0
    ? money.ads.costPerLead
    : 220;
  const monthlySpendEgp = hasRealSpend
    ? Math.round(money.ads.spend / Math.max(1, Math.ceil((totalNonArchived || 1) / Math.max(1, monthlyLeads))))
    : Math.round(monthlyLeads * realCpl);

  // Team capacity from orgReport
  const salesPeople = (org.people || []).filter((p) => p.tier === 'sales' || p.tier === 'manager');
  const salesHeadcount = Math.max(1, salesPeople.length);
  const capacityPerAgent = Math.round(
    (org.totals?.capacity || salesHeadcount * DEFAULT_CAPACITY) / salesHeadcount
  ) || DEFAULT_CAPACITY;

  // Inventory & Supply coverage
  const activeProperties = (properties || []).filter((p) => p && !p.isDemo && isActiveListing(p));
  const activeDemands = (demands || []).filter((d) => d && !d.deleted && d.status !== 'closed' && d.status !== 'cancelled');
  const urgentDeficitAreas = deficits.filter((d) => d.buyerDemandsCount > 0 && (d.severity === 'critical' || d.severity === 'high'));

  // Average deal value & commission rate from real won/open deals
  const pricedLeads = leads.filter((l) => dealValue(l) > 0);
  const avgDealValueEgp = pricedLeads.length > 0
    ? Math.round(pricedLeads.reduce((s, l) => s + dealValue(l), 0) / pricedLeads.length)
    : 2500000;

  const wonWithComm = leads.filter((l) => (l?.status === 'closed_won' || l?.status === 'closed') && dealValue(l) > 0);
  const avgCommPct = wonWithComm.length > 0
    ? round1(clamp(
        (wonWithComm.reduce((s, l) => s + (leadCommission(l)?.commission || 0), 0) / wonWithComm.reduce((s, l) => s + dealValue(l), 0)) * 100,
        0.5,
        5
      ))
    : 2.0;

  const targetMonthlyDeals = Math.max(1, Number(capacity?.team?.closed || capacity?.closed) || 2);

  const defaultLevers = {
    monthlySpendEgp: Math.max(2000, monthlySpendEgp),
    cplEgp: clamp(realCpl, 50, 2000),
    qualifyRatePct: rawQualifyPct,
    closingRatePct: rawClosingPct,
    salesHeadcount,
    capacityPerAgent,
    newUnitsPerMonth: Math.max(0, urgentDeficitAreas.length * 2),
    avgDealValueEgp,
    commissionPct: avgCommPct,
    targetMonthlyDeals,
  };

  return {
    counts: {
      leads: totalNonArchived,
      recentLeads30d: monthlyLeads,
      openLeads: flow.totals.open,
      lateLeads: flow.totals.late,
      latePct: flow.totals.latePct,
      unassignedLeads: org.unassigned?.open || 0,
      activeProperties: activeProperties.length,
      activeDemands: activeDemands.length,
      urgentDeficitAreas: urgentDeficitAreas.length,
      urgentDeficitAreaNames: urgentDeficitAreas.slice(0, 4).map((d) => d.areaName),
      salesHeadcount,
      teamUtilizationPct: org.totals?.pct || 0,
      visitReached,
      wonReached,
    },
    flowBottleneck: flow.bottleneck,
    hasRealSpend,
    defaultLevers,
  };
}

/**
 * Simulates the 6-stage operational & growth pipeline for a given set of internal levers
 * against the real system baseline, detecting the exact Theory-of-Constraints bottleneck.
 */
export function runGrowthSimulation(baseline, levers) {
  const b = baseline || extractBaselineFromReports();
  const l = { ...b.defaultLevers, ...(levers || {}) };

  const monthlySpend = Math.max(0, Number(l.monthlySpendEgp) || 0);
  const cpl = Math.max(25, Number(l.cplEgp) || 220);
  const qualifyRate = clamp(Number(l.qualifyRatePct) || 25, 1, 95) / 100;
  const closingRate = clamp(Number(l.closingRatePct) || 15, 1, 95) / 100;
  const headcount = Math.max(1, Math.round(Number(l.salesHeadcount) || 1));
  const capPerAgent = Math.max(5, Math.round(Number(l.capacityPerAgent) || 35));
  const newUnits = Math.max(0, Math.round(Number(l.newUnitsPerMonth) || 0));
  const avgDeal = Math.max(100000, Number(l.avgDealValueEgp) || 2500000);
  const commRate = clamp(Number(l.commissionPct) || 2, 0.2, 10) / 100;
  const targetDeals = Math.max(1, Number(l.targetMonthlyDeals) || 2);

  // 1. Marketing inflow
  const projectedLeads = Math.round(monthlySpend / cpl);

  // 2. Team Capacity & SLA pressure
  // Open load scales with new monthly leads + existing backlog minus resolved leads
  const totalTeamCap = headcount * capPerAgent;
  const leadDelta = projectedLeads - b.counts.recentLeads30d;
  const projectedOpenLoad = Math.max(0, b.counts.openLeads + Math.round(leadDelta * 0.75));
  const utilizationPct = totalTeamCap > 0 ? Math.round((projectedOpenLoad / totalTeamCap) * 100) : 100;

  // Overloaded teams suffer SLA & conversion decay (nonlinear penalty above 85% utilization)
  const overloadPenalty = utilizationPct > 100
    ? clamp(1 - (utilizationPct - 100) * 0.008, 0.45, 0.95)
    : utilizationPct > 85
      ? clamp(1 - (utilizationPct - 85) * 0.005, 0.9, 1)
      : 1;

  const effectiveQualifyRate = qualifyRate * overloadPenalty;
  const projectedVisits = Math.round(projectedLeads * effectiveQualifyRate * 10) / 10;

  // 3. Inventory & Supply coverage
  // If urgent deficit areas exist and newUnits doesn't cover them, supply caps closing potential
  const projectedSupply = b.counts.activeProperties + newUnits;
  const demandPressure = Math.max(1, b.counts.activeDemands);
  const supplyRatio = projectedSupply / demandPressure;
  // When active supply is far below demand & deficit areas remain uncovered, deals face stockout friction
  const uncoveredDeficits = Math.max(0, b.counts.urgentDeficitAreas - Math.floor(newUnits / 2));
  const inventoryFactor = b.counts.activeDemands > 0
    ? clamp(0.55 + Math.min(0.45, supplyRatio * 0.45) - uncoveredDeficits * 0.05, 0.4, 1)
    : 1;

  // 4. Closing & Deals (expected monthly lambda)
  const rawExpectedDeals = projectedVisits * closingRate * inventoryFactor;
  const expectedDeals = Math.round(rawExpectedDeals * 100) / 100;

  // 5. Financial & Risk Metrics
  const commPerDeal = Math.round(avgDeal * commRate);
  const expectedCommission = Math.round(expectedDeals * commPerDeal);
  const netProfit = expectedCommission - monthlySpend;
  const roiPct = monthlySpend > 0 ? Math.round((netProfit / monthlySpend) * 100) : 0;
  const zeroDealRiskPct = poissonZeroPct(expectedDeals);
  const targetAchievementPct = Math.round((expectedDeals / targetDeals) * 100);

  // Stage-by-stage health & bottleneck scoring (higher score = worse bottleneck)
  const requiredLeadsForTarget = Math.ceil(targetDeals / Math.max(0.001, qualifyRate * closingRate));
  const marketingRatio = projectedLeads / Math.max(1, requiredLeadsForTarget);

  const stages = [
    {
      id: 'marketing',
      label_ar: 'التسويق وتدفق العملاء',
      label_en: 'Marketing & Leads',
      metricValue: `${projectedLeads} عميل/شهر`,
      metricEn: `${projectedLeads} leads/mo`,
      sub_ar: `مطلوب ~${requiredLeadsForTarget} عميل لهدف ${targetDeals} صفقات`,
      sub_en: `~${requiredLeadsForTarget} needed for ${targetDeals} deals`,
      score: marketingRatio < 0.65 ? 90 : marketingRatio < 0.9 ? 55 : 15,
      status: marketingRatio < 0.65 ? 'critical' : marketingRatio < 0.9 ? 'warning' : 'ok',
      tab: 'marketing',
      controlGroup: 'marketing',
    },
    {
      id: 'qualification',
      label_ar: 'التأهيل والمتابعة (SLA)',
      label_en: 'Qualification & SLA',
      metricValue: `${Math.round(effectiveQualifyRate * 100)}% (${projectedVisits} معاينة)`,
      metricEn: `${Math.round(effectiveQualifyRate * 100)}% (${projectedVisits} visits)`,
      sub_ar: overloadPenalty < 1 ? `تراجع ${Math.round((1 - overloadPenalty) * 100)}% بسبب ضغط الفريق` : `معدل التحويل للمعاينة`,
      sub_en: overloadPenalty < 1 ? `-${Math.round((1 - overloadPenalty) * 100)}% due to overload` : 'Lead-to-viewing rate',
      score: effectiveQualifyRate < 0.15 ? 85 : effectiveQualifyRate < 0.25 || b.counts.latePct >= 30 ? 55 : 18,
      status: effectiveQualifyRate < 0.15 ? 'critical' : effectiveQualifyRate < 0.25 || b.counts.latePct >= 30 ? 'warning' : 'ok',
      tab: 'flow',
      controlGroup: 'conversion',
    },
    {
      id: 'capacity',
      label_ar: 'سعة الفريق البشري',
      label_en: 'Team Capacity',
      metricValue: `${utilizationPct}% إشغال`,
      metricEn: `${utilizationPct}% load`,
      sub_ar: `${projectedOpenLoad} عميل مفتوح ÷ ${totalTeamCap} سعة (${headcount} مستشار)`,
      sub_en: `${projectedOpenLoad} open / ${totalTeamCap} cap (${headcount} agents)`,
      score: utilizationPct > 100 ? 98 : utilizationPct >= 85 ? 65 : 10,
      status: utilizationPct > 100 ? 'critical' : utilizationPct >= 85 ? 'warning' : 'ok',
      tab: 'org',
      controlGroup: 'capacity',
    },
    {
      id: 'inventory',
      label_ar: 'المخزون وتغطية المناطق',
      label_en: 'Inventory & Supply',
      metricValue: `${projectedSupply} وحدة`,
      metricEn: `${projectedSupply} units`,
      sub_ar: uncoveredDeficits > 0 ? `${uncoveredDeficits} مناطق عجز طلب غير مغطاة` : 'تغطية متوازنة للطلب النشط',
      sub_en: uncoveredDeficits > 0 ? `${uncoveredDeficits} deficit areas` : 'Balanced supply coverage',
      score: inventoryFactor < 0.72 || uncoveredDeficits >= 2 ? 88 : inventoryFactor < 0.9 || uncoveredDeficits === 1 ? 52 : 12,
      status: inventoryFactor < 0.72 || uncoveredDeficits >= 2 ? 'critical' : inventoryFactor < 0.9 || uncoveredDeficits === 1 ? 'warning' : 'ok',
      tab: 'stock',
      controlGroup: 'inventory',
    },
    {
      id: 'closing',
      label_ar: 'التفاوض وإغلاق الصفقات',
      label_en: 'Negotiation & Closing',
      metricValue: `${expectedDeals} صفقة/شهر`,
      metricEn: `${expectedDeals} deals/mo`,
      sub_ar: `إغلاق ${Math.round(closingRate * 100)}% من المعاينات · المستهدف ${targetDeals}`,
      sub_en: `${Math.round(closingRate * 100)}% visit-to-deal · target ${targetDeals}`,
      score: expectedDeals < targetDeals * 0.6 ? 82 : expectedDeals < targetDeals ? 50 : 10,
      status: expectedDeals < targetDeals * 0.6 ? 'critical' : expectedDeals < targetDeals ? 'warning' : 'ok',
      tab: 'sales',
      controlGroup: 'conversion',
    },
    {
      id: 'finance',
      label_ar: 'العائد الصافي والمخاطر',
      label_en: 'Finance & Risk',
      metricValue: `${netProfit.toLocaleString('en-US')} ج.م`,
      metricEn: `${netProfit.toLocaleString('en-US')} EGP`,
      sub_ar: `مخاطر شهر صفري: ${zeroDealRiskPct}% · عائد ${roiPct}%`,
      sub_en: `Zero-deal risk: ${zeroDealRiskPct}% · ROI ${roiPct}%`,
      score: netProfit < 0 ? 95 : zeroDealRiskPct > 25 ? 60 : 10,
      status: netProfit < 0 ? 'critical' : zeroDealRiskPct > 25 ? 'warning' : 'ok',
      tab: 'sales',
      controlGroup: 'finance',
    },
  ];

  // Primary bottleneck = highest score stage (tie-breaker: earlier operational constraint)
  const sortedStages = [...stages].sort((a, b2) => b2.score - a.score);
  const primaryBottleneck = sortedStages[0];

  // 90-day projection (3 months cumulative)
  const projection90d = [1, 2, 3].map((m) => ({
    month: m,
    deals: round1(expectedDeals * m),
    commission: Math.round(expectedCommission * m),
    spend: Math.round(monthlySpend * m),
    net: Math.round(netProfit * m),
  }));

  return {
    levers: {
      monthlySpendEgp: monthlySpend,
      cplEgp: cpl,
      qualifyRatePct: Math.round(qualifyRate * 100),
      closingRatePct: Math.round(closingRate * 100),
      salesHeadcount: headcount,
      capacityPerAgent: capPerAgent,
      newUnitsPerMonth: newUnits,
      avgDealValueEgp: avgDeal,
      commissionPct: round1(commRate * 100),
      targetMonthlyDeals: targetDeals,
    },
    metrics: {
      projectedLeads,
      projectedOpenLoad,
      totalTeamCap,
      utilizationPct,
      overloadPenaltyPct: Math.round((1 - overloadPenalty) * 100),
      effectiveQualifyPct: Math.round(effectiveQualifyRate * 100),
      projectedVisits,
      projectedSupply,
      inventoryFactorPct: Math.round(inventoryFactor * 100),
      expectedDeals,
      expectedCommission,
      netProfit,
      roiPct,
      zeroDealRiskPct,
      targetAchievementPct,
    },
    stages,
    primaryBottleneck,
    projection90d,
  };
}

/**
 * Generates 3 concrete, actionable solution presets based on the current simulation
 * and bottleneck so the user can test solutions with 1 click.
 */
export function generateBottleneckSolutions(baseline, currentSim) {
  const l = currentSim.levers;
  const target = l.targetMonthlyDeals;
  const b = baseline;

  // Solution 1: Zero-Budget Efficiency Fix (boost conversion & clear SLA bottlenecks)
  const effQualify = clamp(l.qualifyRatePct + 10, 15, 65);
  const effClosing = clamp(l.closingRatePct + 8, 10, 50);
  const efficiencyLevers = {
    ...l,
    qualifyRatePct: effQualify,
    closingRatePct: effClosing,
  };
  const effSim = runGrowthSimulation(b, efficiencyLevers);

  // Solution 2: Capacity & Supply Expansion (fix team overload & deficit areas)
  const neededAgents = Math.max(l.salesHeadcount, Math.ceil(currentSim.metrics.projectedOpenLoad / Math.max(10, l.capacityPerAgent * 0.78)));
  const neededUnits = Math.max(l.newUnitsPerMonth, b.counts.urgentDeficitAreas * 2);
  const capacityLevers = {
    ...l,
    salesHeadcount: neededAgents,
    newUnitsPerMonth: neededUnits,
  };
  const capSim = runGrowthSimulation(b, capacityLevers);

  // Solution 3: Balanced Growth Blueprint (hit target deals with <80% load & <15% zero-deal risk)
  const targetLambda = Math.max(target, 2.2);
  const balQualify = clamp(Math.max(l.qualifyRatePct, 32), 20, 60);
  const balClosing = clamp(Math.max(l.closingRatePct, 20), 12, 45);
  const neededLeads = Math.ceil(targetLambda / ((balQualify / 100) * (balClosing / 100)));
  const balSpend = Math.max(l.monthlySpendEgp, neededLeads * l.cplEgp);
  const balProjectedOpen = Math.max(0, b.counts.openLeads + Math.round((neededLeads - b.counts.recentLeads30d) * 0.75));
  const balAgents = Math.max(l.salesHeadcount, Math.ceil(balProjectedOpen / Math.max(10, l.capacityPerAgent * 0.75)));
  const balancedLevers = {
    ...l,
    monthlySpendEgp: balSpend,
    qualifyRatePct: balQualify,
    closingRatePct: balClosing,
    salesHeadcount: balAgents,
    newUnitsPerMonth: Math.max(l.newUnitsPerMonth, b.counts.urgentDeficitAreas * 2),
  };
  const balSim = runGrowthSimulation(b, balancedLevers);

  return [
    {
      id: 'efficiency',
      title_ar: 'حل ١: رفع كفاءة التحويل (بدون زيادة ميزانية)',
      title_en: 'Solution 1: Boost Conversion Efficiency',
      desc_ar: `رفع التأهيل إلى ${effQualify}% والإغلاق إلى ${effClosing}% عبر تسريع الرد ومعالجة العملاء المتأخرين.`,
      desc_en: `Raise qualification to ${effQualify}% and closing to ${effClosing}% via faster SLA follow-up.`,
      levers: efficiencyLevers,
      projectedDeals: effSim.metrics.expectedDeals,
      projectedNet: effSim.metrics.netProfit,
      zeroRiskPct: effSim.metrics.zeroDealRiskPct,
    },
    {
      id: 'capacity_supply',
      title_ar: 'حل ٢: فك اختناق الفريق والمخزون',
      title_en: 'Solution 2: Expand Team & Supply',
      desc_ar: `ضبط الفريق إلى ${neededAgents} مستشارين وإضافة ${neededUnits} وحدة شهرياً لتغطية مناطق العجز.`,
      desc_en: `Scale team to ${neededAgents} agents and add ${neededUnits} units/mo for deficit areas.`,
      levers: capacityLevers,
      projectedDeals: capSim.metrics.expectedDeals,
      projectedNet: capSim.metrics.netProfit,
      zeroRiskPct: capSim.metrics.zeroDealRiskPct,
    },
    {
      id: 'balanced_growth',
      title_ar: 'حل ٣: خطة النمو المتوازن (تحقيق المستهدف)',
      title_en: 'Solution 3: Balanced Growth Blueprint',
      desc_ar: `ميزانية ${balSpend.toLocaleString('en-US')} ج.م مع ${balAgents} مستشارين وتحويل ${balQualify}%/${balClosing}% لكسر كل الاختناقات.`,
      desc_en: `${balSpend.toLocaleString('en-US')} EGP spend, ${balAgents} agents, ${balQualify}%/${balClosing}% rates.`,
      levers: balancedLevers,
      projectedDeals: balSim.metrics.expectedDeals,
      projectedNet: balSim.metrics.netProfit,
      zeroRiskPct: balSim.metrics.zeroDealRiskPct,
    },
  ];
}
