import test from 'node:test';
import assert from 'node:assert/strict';
import { goalProgress, goalLeads, GOAL_KEYS, SIDES } from '../../src/utils/goals.js';
import { orgReport, orgLeads } from '../../src/utils/orgReport.js';
import { marketingMonthly, monthlyLeads } from '../../src/utils/marketingMonthly.js';
import { portfolioReport, demandsReport, intakeReport } from '../../src/utils/operationsReport.js';
import { campaignReport, campaignTotals, campaignLeads, typeSummary } from '../../src/utils/campaignReport.js';
import { cohortReports, metricLeads } from '../../src/utils/performanceReport.js';
import { calculateDaysOnMarket, calculateBuyerDemandDensity } from '../../src/utils/propertyDeepReports.js';
import { buildDecisionInsights } from '../../src/utils/decisionInsights.js';
import { commissionForecast, leadsMissingValue } from '../../src/utils/commission.js';
import { propertyRows, requestRows, personRows, deptRowsOf } from '../../src/utils/listRows.js';
import { countText, listSize } from '../../src/utils/sideReport.js';

// The decisions, marketing, stock, structure and goals tabs: each number must open a list of its own size
const D = 86_400_000;
const now = Date.UTC(2026, 5, 20, 12);
const iso = (t) => new Date(t).toISOString();
const range = { from: '2026-05-22', to: '2026-06-20' };
const prevRange = { from: '2026-04-22', to: '2026-05-21' };
const STAGES = ['new', 'contacted', 'site_visit', 'negotiating', 'closing', 'closed', 'lost'];
const leads = Array.from({ length: 160 }, (_, i) => {
  const at = now - (i % 80) * D;
  const status = STAGES[(i * 5) % 7];
  return {
    id: `l${i}`, name: `c${i}`, createdAt: iso(at), status, type: i % 4 ? 'buyer' : 'seller',
    source: ['ads', 'website', 'manual'][i % 3], phone: `0100000${1000 + (i % 120)}`,
    ...(i % 3 ? { marketingAttribution: { campaign: `sale-${i % 4}`, source: 'facebook' } } : {}),
    ...(i % 6 ? { ownerUid: `u${i % 3}`, ownerName: `s${i % 3}` } : {}),
    ...(i % 5 ? { dealValue: 1e6, commissionPct: 2 } : {}),
    ...(status === 'lost' ? { lostReason: i % 2 ? 'price' : 'no_answer' } : {}),
    ...(status === 'new' ? {} : { stageHistory: [{ s: 'new', at: iso(at) }, { s: status, at: iso(Math.min(now, at + (i % 6) * D)) }] }),
    ...(i % 31 ? {} : { isArchived: true })
  };
});
const access = { roles: [{ id: 'agent', name_ar: 'بياع', perms: ['ld.edit'] }, { id: 'lead', name_ar: 'مدير', perms: ['ld.manage'] }], teams: [] };
const members = [{ uid: 'u0', role: 'agent', name: 'A', desk: 'x' }, { uid: 'u1', role: 'agent', name: 'B', desk: 'x' }, { uid: 'u2', role: 'lead', name: 'C', desk: 'y' }];

test('goals: every actual opens its clients, for the team and per person', () => {
  const each = Object.fromEntries(GOAL_KEYS.map((k) => [k.id, 5]));
  const goals = { team: { buyer: each, seller: each }, people: { u1: { buyer: each, seller: each } } };
  const p = goalProgress(leads, goals, now);
  let seen = 0;
  for (const { id } of SIDES) {
    for (const [rows, uid] of [[p[id].team, ''], [p[id].people[0].rows, 'u1']]) {
      for (const r of rows.filter((x) => x.key !== 'commission')) {
        assert.equal(goalLeads(leads, id, r.key, { uid, now }).length, r.actual, `${id} ${uid} ${r.key}`);
        seen += r.actual;
      }
      const deals = rows.find((r) => r.key === 'closed').actual;
      assert.equal(goalLeads(leads, id, 'commission', { uid, now }).length, deals, 'the commission opens the deals that paid it');
    }
  }
  assert.ok(seen > 20, 'the sample is not empty');
  assert.deepEqual(goalLeads(leads, 'buyer', 'nothing', { now }), []);
});

test('structure: load, teams, people and the unassigned open their clients', () => {
  const r = orgReport(leads, members, access, {}, { now });
  const size = (owners, opts) => orgLeads(leads, owners, { ...opts, now }).length;
  assert.equal(size(['']), r.unassigned.open);
  assert.equal(size([''], { side: 'seller' }), r.unassigned.sellers);
  assert.equal(size([''], { side: 'buyer' }), r.unassigned.buyers);
  const sellers = r.people.filter((p) => p.tier === 'sales').map((p) => p.uid);
  assert.equal(sellers.length, r.totals.sellers);
  assert.equal(size([...sellers, '']), r.totals.open);
  for (const t of r.teams) assert.equal(size(t.counted), t.open, t.id);
  for (const p of r.people) {
    assert.equal(size([p.uid]), p.open);
    assert.equal(size([p.uid], { side: 'seller' }), p.sellers);
    assert.equal(size([p.uid], { side: 'buyer' }), p.buyers);
    assert.equal(size([p.uid], { idle: true }), p.idle);
  }
  assert.ok(r.unassigned.open > 0 && r.people.some((p) => p.idle > 0));
});

test('marketing by month: every cell and every total opens its clients', () => {
  const r = marketingMonthly(leads, {}, { now });
  for (const id of ['leads', 'owners', 'buyers', 'ads', 'qualified', 'visits', 'deals']) {
    for (const m of r.rows) assert.equal(monthlyLeads(leads, id, { month: m.month, now }).length, m[id], `${m.month} ${id}`);
    assert.equal(monthlyLeads(leads, id, { now }).length, r.totals[id], `total ${id}`);
  }
  for (const [id, key] of [['ads', 'ads'], ['qualified', 'adQualified'], ['visits', 'adVisits'], ['deals', 'adDeals'], ['owners', 'adOwners'], ['buyers', 'adBuyers']]) {
    assert.equal(monthlyLeads(leads, id, { ads: true, now }).length, r.totals[key], key);
  }
  assert.ok(r.totals.adDeals > 0);
});

test('marketing by source: arrivals and viewings', () => {
  for (const s of cohortReports(leads, range, now).sources) {
    assert.equal(metricLeads(leads, range, 'source', now, s.id).length, s.leads);
    assert.equal(metricLeads(leads, range, 'sourceVisits', now, s.id).length, s.visits);
  }
});

test('campaigns: rows, kinds of ad and totals open one request per person', () => {
  const rows = campaignReport(leads, { range, now });
  assert.ok(rows.length > 1);
  const totals = campaignTotals(rows);
  for (const id of ['leads', 'contacted', 'visits', 'closed', 'lost']) {
    for (const r of rows) assert.equal(campaignLeads([r], id).length, r[id], `${r.key} ${id}`);
    if (id in totals) assert.equal(campaignLeads(rows, id).length, totals[id], id);
    for (const k of typeSummary(rows)) if (id in k) assert.equal(campaignLeads(k.rows, id).length, k[id], `${k.type} ${id}`);
  }
  assert.deepEqual(campaignLeads([{ key: 'taps only' }], 'leads'), []);
});

const STATUS = ['published', 'published', 'published', 'sold', 'hidden', 'under_negotiation', 'trash'];
const properties = Array.from({ length: 60 }, (_, i) => ({
  id: `p${i}`, title_ar: `شقة ${i}`, type: 'apartment', status: STATUS[i % 7], areaKey: ['sohag', 'cairo', ''][i % 3], price: 1e6 + i, size: 100,
  createdAt: iso(now - i * 3 * D), ...(i % 7 === 3 && i % 2 ? { soldAt: iso(now - i * D) } : {}), ...(i % 11 ? {} : { approval: 'pending' })
}));

test('stock: portfolio cards, kinds, areas and warnings', () => {
  const r = portfolioReport(properties, { range, prevRange, now });
  assert.equal(r.lists.total.length, r.total);
  for (const [id, n] of Object.entries(r.byStatus)) assert.equal(r.lists[id].length, n, id);
  assert.equal(r.lists.incomplete.length, r.incomplete);
  assert.equal(r.lists.stale.length, r.stale);
  assert.equal(r.lists.sold.filter((p) => !r.hasSoldDate(p)).length, r.byStatus.sold - r.soldWithDate);
  for (const x of [r.added, r.soldIn]) assert.equal(x.list.length, x.cur);
  for (const x of [...r.kinds, ...r.areas]) assert.equal(x.list.length, x.count, x.label);
  assert.ok(r.byStatus.published > 5 && r.stale > 0 && r.incomplete > 0);
});

test('stock: age brackets and the buyers who fit a listing', () => {
  const r = calculateDaysOnMarket(properties, now);
  for (const b of ['fresh', 'mature', 'slow', 'stale']) assert.equal(r.items.filter((d) => d.bracket === b).length, r.brackets[`${b}Count`], b);
  for (const d of calculateBuyerDemandDensity(properties, leads)) assert.equal(d.buyers.length, d.readyBuyersCount);
});

test('stock: demands and the expat / trade-in requests', () => {
  const demands = Array.from({ length: 20 }, (_, i) => ({ id: `d${i}`, clientName: `n${i}`, status: ['published', 'pending', 'archived'][i % 3], areaKey: ['sohag', ''][i % 2], budget: i % 4 ? '2,000,000' : '', createdAt: iso(now - i * 4 * D) }));
  const r = demandsReport(demands, { range, prevRange });
  for (const id of ['total', 'pending', 'published', 'archived']) assert.equal(r.lists[id].length, r[id], id);
  assert.equal(r.added.list.length, r.added.cur);
  for (const a of r.areas) assert.equal(a.list.length, a.count, a.id);
  assert.equal(r.lists.budgeted.length, r.lists.published.filter((d) => d.budget).length);

  const intake = ['new', 'done', 'closed', 'scheduled'].map((status, i) => ({ id: `r${i}`, _kind: 'remote_inspections', status, createdAt: iso(now - i * D) }));
  const { expat } = intakeReport(intake, { range, now });
  assert.equal(expat.open, 2, 'a finished visit is not an open request');
  assert.equal(expat.lists.open.length, expat.open);
  assert.equal(expat.lists.total.length, expat.total);
  assert.equal(expat.added.list.length, expat.added.cur);
});

test('decisions: the ones about clients carry them, as many as they say', () => {
  const list = buildDecisionInsights({ leads, members, access, now });
  const by = Object.fromEntries(list.map((i) => [i.id, i]));
  assert.equal(by['team-unassigned'].leads.length, orgReport(leads, members, access, {}, { now }).unassigned.open);
  assert.equal(by['finance-missing-value'].leads.length, commissionForecast(leads, { now }).missingValue);
  assert.equal(leadsMissingValue(leads).length, commissionForecast(leads, { now }).missingValue);
  const stuck = by['flow-bottleneck'];
  assert.ok(stuck.detail_ar.startsWith(`${stuck.leads.length} من `), stuck.detail_ar);
  const lost = by['risk-top-lost-reason'];
  assert.ok(lost.detail_ar.includes(` ${lost.leads.length} عميل`), lost.detail_ar);
});

test('rows: a listing links to its page only when it is on the site; every row has a name', () => {
  const rows = propertyRows(properties, { areaNames: { sohag: 'سوهاج' }, noteOf: () => 'x' });
  assert.deepEqual(rows[0].sub, ['x', 'سوهاج', '1,000,000 ج']);
  assert.equal(rows[1].href, '/properties/p1');
  assert.equal(rows[0].href, '', 'waiting for approval');
  assert.equal(propertyRows([{ id: 'n', status: 'under_negotiation' }])[0].href, '/properties/n', 'still on the site while negotiating');
  assert.equal(propertyRows([{ id: 'h', status: 'hidden' }])[0].href, '');
  assert.equal(rows[3].href, '', 'sold');
  assert.equal(requestRows([{ id: 1 }])[0].name, 'من غير اسم');
  assert.deepEqual(personRows([{ uid: 'a', name: 'A', roleLabel: 'x', level: 'ok', open: 3, capacity: 10, pct: 30 }], { isAr: false })[0].sub, ['x', '3 of 10 clients (30%)']);
  assert.equal(deptRowsOf([{ id: 'a', label_ar: 'تصوير', demand: 5, capacity: 2, gap: 3 }])[0].sub[2], 'عجز 3');
  assert.equal(listSize({ rows }), rows.length);
  assert.equal(countText(3, true, 'listing'), '3 عقارات');
  assert.equal(countText(12, true, 'request'), '12 طلب');
  assert.equal(countText(2, false, 'person'), '2 people');
});
