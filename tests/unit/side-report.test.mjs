import test from 'node:test';
import assert from 'node:assert/strict';
import { flowReport, flowLeads } from '../../src/utils/flowReport.js';
import { lostReport, lostLeads } from '../../src/utils/lostReport.js';
import { kpiScorecard } from '../../src/utils/kpiScorecard.js';
import { sideReport, listBehind, listSize, countText } from '../../src/utils/sideReport.js';
import { REPORT_METRICS, durationParts, durationText, moneyParts, metricTile, metricList } from '../../src/utils/reportMetrics.js';
import { REPORT_SIDES } from '../../src/utils/reportSides.js';

// A number that opens a list of another size is a number nobody trusts: every figure of the report is checked against
// the list it opens, on a mixed set of clients (late, unanswered, unowned, archived, reopened, lost, closed)
const H = 3600e3;
const D = 24 * H;
const now = Date.UTC(2026, 5, 30, 12);
const iso = (t) => new Date(t).toISOString();
const range = { from: '2026-06-01', to: '2026-06-30' };
const prevRange = { from: '2026-05-02', to: '2026-05-31' };
const STAGES = ['new', 'contacted', 'qualified', 'visit', 'negotiating', 'closed', 'lost'];
const leads = Array.from({ length: 140 }, (_, i) => {
  const at = now - (i % 58) * D - (i % 20) * H;
  const status = STAGES[(i * 5) % 7];
  const l = { id: `l${i}`, name: `c${i}`, createdAt: iso(at), status, source: ['facebook', 'website', 'referral'][i % 3], type: i % 4 === 0 ? 'seller' : 'buyer' };
  if (i % 6) Object.assign(l, { ownerUid: `u${i % 3}`, ownerName: `s${i % 3}` });
  if (status !== 'new') {
    l.firstContactedAt = iso(at + (1 + (i % 6)) * 40 * 60e3);
    if (i % 9) l.stageHistory = [{ s: 'new', at: iso(at) }, { s: status, at: iso(Math.min(now, at + (i % 7) * D)) }];
  }
  if (status === 'closed') l.commission = 20000;
  if (status === 'lost') l.lostReason = i % 2 ? 'price' : 'no_answer';
  if (i % 31 === 0) l.isArchived = true;
  return l;
});
const tasks = Array.from({ length: 40 }, (_, i) => ({
  id: `t${i}`, leadId: i % 8 ? `l${i * 3}` : '', assigneeUid: i % 5 ? `u${i % 3}` : '', title: `t${i}`,
  status: i % 3 ? 'open' : 'done', dueAt: iso(now + (i % 2 ? -2 : 2) * D), doneAt: i % 3 ? null : iso(now - i * D)
}));
const reports = REPORT_SIDES.map((s) => ({ side: s.id, d: sideReport({ leads: leads.filter(s.filter), tasks, range, prevRange, now, labels: s.labels }) }));
const sizeOf = (d, what) => listSize(listBehind(what, { ...d, range, now }));

test('every client belongs to exactly one side', () => {
  for (const l of leads) assert.equal(REPORT_SIDES.filter((s) => s.filter(l)).length, 1, l.id);
});

for (const { side, d } of reports) {
  test(`${side}: every counted metric opens as many rows as it says`, () => {
    for (const [id, def] of Object.entries(REPORT_METRICS)) {
      if (def.share || def.money || def.time) continue;
      assert.equal(sizeOf(d, { id: def.list }), d.metrics[id].cur, id);
    }
    assert.ok(d.metrics.newLeads.cur > 10, 'the sample is not empty');
  });

  test(`${side}: a percentage opens the part of its fraction it promises`, () => {
    assert.equal(sizeOf(d, { id: 'late' }), d.metrics.judged.cur - d.metrics.inTime.cur);
    assert.equal(sizeOf(d, { id: 'converted' }), d.metrics.converted.cur);
  });

  test(`${side}: every funnel step and the drop between two steps`, () => {
    for (const s of d.funnel.rows) assert.equal(sizeOf(d, { id: 'stage', key: s.id }), s.reached, s.id);
    assert.equal(sizeOf(d, { id: 'dropped', key: d.drop.id }), d.drop.lostHere);
    assert.equal(sizeOf(d, { id: 'lostOfPeriod' }), d.funnel.lost);
  });

  test(`${side}: every source and every seller`, () => {
    for (const s of d.sources) assert.equal(sizeOf(d, { id: 'source', key: s.id }), s.leads, s.id);
    for (const p of d.sellers) {
      assert.equal(sizeOf(d, { id: 'seller', key: p.key }), p.leads, p.key);
      assert.equal(sizeOf(d, { id: 'sellerLate', key: p.key }), p.judged - p.inTime, p.key);
      assert.equal(sizeOf(d, { id: 'sellerVisits', key: p.key }), p.visits, p.key);
      assert.equal(sizeOf(d, { id: 'sellerClosed', key: p.key }), p.closed, p.key);
      if (p.key !== '—') assert.equal(sizeOf(d, { id: 'sellerLateTasks', key: p.key }), p.tasksOverdue, p.key);
    }
  });

  test(`${side}: the team tab's totals are the sum of its people`, () => {
    const team = d.sellers.filter((p) => p.key !== '—');
    const sum = (f) => team.reduce((a, p) => a + f(p), 0);
    assert.equal(sizeOf(d, { id: 'teamLate' }), sum((p) => p.judged - p.inTime));
    assert.equal(sizeOf(d, { id: 'teamClosed' }), sum((p) => p.closed));
    assert.equal(sizeOf(d, { id: 'teamLateTasks' }), sum((p) => p.tasksOverdue));
  });

  test(`${side}: every alert that shows a count opens that many, most urgent first`, () => {
    const order = ['urgent', 'important', 'info', 'good'];
    const levels = d.alerts.map((a) => order.indexOf(a.level));
    assert.deepEqual(levels, [...levels].sort((a, b) => a - b));
    assert.ok(d.alerts.some((a) => a.list), 'the sample raises alerts');
    for (const a of d.alerts) {
      if (/^\d+$/.test(a.value)) assert.equal(sizeOf(d, a.list), Number(a.value), a.id);
    }
  });

  test(`${side}: the chart's days add up to the headline, and each day opens its own clients`, () => {
    const sum = d.trend.buckets.reduce((a, p) => a + p.newLeads, 0);
    assert.equal(sum, d.metrics.newLeads.cur);
    for (const b of d.trend.buckets) assert.equal(sizeOf(d, { id: 'newLeads', range: { from: b.day, to: b.day } }), b.newLeads, b.day);
  });
}

test('counts read as Arabic plurals', () => {
  assert.equal(countText(1), '1 عميل');
  assert.equal(countText(3), '3 عملاء');
  assert.equal(countText(12), '12 عميل');
  assert.equal(countText(4, true, 'task'), '4 مهام');
  assert.equal(countText(1, false), '1 client');
  assert.equal(countText(1200, false, 'task'), '1,200 tasks');
});

test('durations and money fit a tile', () => {
  assert.equal(durationText(0), '—');
  assert.deepEqual(durationParts(80 * 60e3), { value: 1.3, unit: 'س', digits: 1 });
  assert.deepEqual(durationParts(72 * H, false), { value: 9, unit: 'working days', digits: 0 }, 'office hours, 8 to a day');
  assert.equal(durationText(1), '1 د', 'answered before the office opened: shown, not «—»');
  assert.deepEqual(moneyParts(120450), { value: 120.5, unit: 'ألف ج.م', digits: 1, exact: false });
  assert.deepEqual(moneyParts(500, false), { value: 500, unit: 'EGP', digits: 0, exact: true });
});

test('a percentage of nobody has no value and no change', () => {
  const zero = { cur: 0, prev: 0, change: null };
  const m = { inTimePct: zero, inTime: zero, judged: zero };
  const tile = metricTile('inTimePct', m);
  assert.equal(tile.value, null);
  assert.equal(tile.delta, undefined);
});

test('every metric explains itself in both languages', () => {
  for (const [id, def] of Object.entries(REPORT_METRICS)) {
    for (const k of ['ar', 'en', 'info_ar', 'info_en', 'list']) assert.ok(def[k], `${id}.${k}`);
    assert.ok(metricList(id, false).title);
    assert.doesNotMatch(def.info_ar + def.info_en, /[٠-٩]/, id);
  }
});

for (const s of REPORT_SIDES) {
  const own = leads.filter(s.filter);
  test(`${s.id}: the workflow, loss and scorecard numbers open lists of their size too`, () => {
    const flow = flowReport(own, { now });
    const size = (id, by) => flowLeads(own, id, { now, ...by }).length;
    assert.equal(size('open'), flow.totals.open);
    assert.equal(size('late'), flow.totals.late);
    assert.equal(size('idle'), flow.totals.idle);
    for (const st of flow.stages) {
      assert.equal(size('open', { stage: st.id }), st.count, st.id);
      assert.equal(size('late', { stage: st.id }), st.late, st.id);
    }
    for (const o of flow.owners) assert.equal(size('late', { owner: o.id }), o.late, o.id);

    const r = lostReport(own, { range });
    const lost = (id, key) => lostLeads(own, range, id, key).length;
    assert.ok(r.total > 0);
    assert.equal(lost('all'), r.total);
    assert.equal(lost('close'), r.close);
    for (const x of r.reasons) assert.equal(lost('reason', x.id), x.count, x.id);
    for (const x of r.stages) assert.equal(lost('stage', x.id), x.count, x.id);
    for (const x of r.sources) assert.equal(lost('source', x.id), x.count, x.id);
    for (const x of r.sellers) assert.deepEqual([lost('seller', x.id), lost('sellerClose', x.id)], [x.count, x.close], x.id);

    for (const k of kpiScorecard(own, { now }).items) {
      if (!k.leads) continue;
      const [part, whole] = (k.note.match(/\d+/g) || []).map(Number);
      const said = k.id === 'replyOnTime' ? whole - part : k.id === 'unassigned' ? k.value : part;
      assert.equal(k.leads.length, said, k.id);
    }
  });
}
