import test from 'node:test';
import assert from 'node:assert/strict';
import { periodMetrics, metricLeads, cohortReports, sellerPerformance, teamComparison, insights, dailySeries, looseTasks, coverageNotes } from '../../src/utils/performanceReport.js';
import { sellerReport } from '../../src/utils/sellerReport.js';
import { ownersPeriodTable } from '../../src/utils/ownerPerformance.js';
import { dashboardView } from '../../src/utils/dashboardView.js';
import { kpiScorecard } from '../../src/utils/kpiScorecard.js';
import { lostReport } from '../../src/utils/lostReport.js';
import { resolveRange, comparisonRange, inRange } from '../../src/utils/reportPeriods.js';
import { buildWeeklyReport, weekWindow } from '../../api/_weekly-report-core.js';
import { bucketOf } from '../../src/utils/tasks.js';
import { bucketAt, cairoClock } from '../../src/utils/taskDue.js';

const NOW = Date.parse('2026-11-20T10:00:00Z');
const HOUR = 3600_000;
const DAY = 24 * HOUR;
const iso = (ms) => new Date(ms).toISOString();
const STATUSES = ['new', 'contacted', 'site_visit', 'negotiating', 'closing', 'closed', 'lost'];

// 120 clients over 60 days: every stage, three owners and none, some never answered, some with no history, some archived
const leads = Array.from({ length: 120 }, (_, i) => {
  const created = NOW - ((i * 11.7) % (60 * 24)) * HOUR - HOUR;
  const status = STATUSES[(i * 5) % 7];
  const moved = Math.min(NOW - 60_000, created + (6 + (i % 90)) * HOUR);
  const o = { id: `l${i}`, status, createdAt: iso(created), source: ['ads', 'website', 'manual'][i % 3], dealValue: 1e6, commissionPct: 2 };
  if (i % 4) { o.ownerUid = `u${i % 4}`; o.ownerName = `Seller ${i % 4}`; }
  if (status !== 'new' && i % 6) o.firstContactedAt = iso(created + (i % 5) * 40 * 60_000);
  if (status !== 'new' && i % 9) o.stageHistory = [{ s: 'new', at: iso(created) }, { s: status, at: iso(moved) }];
  if (i % 29 === 0) o.isArchived = true;
  return o;
});

test('the same clients and period give the same number in every report', () => {
  const range = resolveRange('30', NOW);
  const m = periodMetrics(leads, [], range, NOW);
  assert.ok(m.closed && m.lost && m.judged && m.undatedClosed, 'the sample covers every case');
  const add = (rows, k) => rows.reduce((s, r) => s + r[k], 0);

  const sellers = sellerPerformance(leads, [], range, NOW);
  const { funnel, sources } = cohortReports(leads, range, NOW);
  const sr = sellerReport(leads, { range, now: NOW });
  const owners = ownersPeriodTable(leads, [], [], range, null, NOW).map((r) => r.cur);
  // The dashboard's own window is this calendar month, not the 30-day rolling one the rest of this
  // test checks against, and its headline counts are buyers only (none of this sample's leads are
  // marked as a seller/owner, so that filter changes nothing here) — compared against its own range.
  const dash = dashboardView(leads, { now: NOW }).metrics;
  const dashM = periodMetrics(leads, [], resolveRange('month', NOW), NOW);
  const kpi = kpiScorecard(leads, { now: NOW }).items.find((k) => k.id === 'replyOnTime');
  const days = dailySeries(leads, range).buckets;
  const team = teamComparison(sellers);

  for (const [name, rows] of Object.entries({ sellers, sr, owners })) {
    for (const k of ['judged', 'inTime', 'closed']) assert.equal(add(rows, k), m[k], `${name}.${k}`);
  }
  for (const k of ['judged', 'inTime', 'replied']) assert.equal(add(sources, k), m[k], `sources.${k}`);
  assert.equal(add(sources, 'closed'), m.converted);
  assert.equal(funnel.rows.at(-1).reached, m.converted);
  assert.equal(add(sr, 'lost'), m.lost);
  assert.equal(add(sellers, 'leads'), m.newLeads);
  assert.equal(add(sellers, 'commission'), m.commission);
  assert.equal(add(sellers, 'viewings'), m.viewings);
  assert.equal(funnel.total, m.newLeads);
  assert.equal(add(days, 'newLeads'), m.newLeads);
  assert.equal(add(days, 'closed'), m.closed);
  assert.equal(lostReport(leads, { range }).total, m.lost);
  assert.equal(kpi.value, m.inTimePct);
  assert.equal(team.avg.inTimePct, m.inTimePct);
  assert.equal(team.avg.medianReplyMs, m.medianReplyMs);
  for (const k of ['newLeads', 'judged', 'inTimePct', 'medianReplyMs', 'viewings', 'closed', 'lost', 'conversionPct']) assert.equal(dash[k], dashM[k], `dashboard.${k}`);
});

test('the list behind a number is as long as the number', () => {
  for (const preset of ['today', '7', '30', 'lastMonth']) {
    const range = resolveRange(preset, NOW);
    const m = periodMetrics(leads, [], range, NOW);
    for (const id of ['newLeads', 'replied', 'judged', 'viewings', 'closed', 'lost', 'converted']) {
      assert.equal(metricLeads(leads, range, id, NOW).length, m[id], `${preset}: ${id}`);
    }
    assert.equal(metricLeads(leads, range, 'late', NOW).length, m.judged - m.inTime, `${preset}: late`);
  }
});

test('a client whose only contact is lastContactedAt, or a logged «لم يرد», is not «محدش كلّمه»', () => {
  const old = { status: 'new', createdAt: iso(NOW - 5 * DAY) };
  const say = (l) => insights({ leads: [l], range: resolveRange('30', NOW), now: NOW }).some((f) => /محدش كلّمهم/.test(f.text));
  assert.equal(say({ id: 'a', ...old }), true);
  assert.equal(say({ id: 'b', ...old, lastContactedAt: iso(NOW - DAY) }), false);
  assert.equal(say({ id: 'c', ...old, outcomes: [{ id: 'no_answer', at: iso(NOW - DAY) }] }), false);
});

test('a stage with no recorded date is reported as missing, not guessed and not hidden', () => {
  const l = { id: 'x', status: 'site_visit', createdAt: iso(NOW - 2 * DAY) };
  const m = periodMetrics([l], [], resolveRange('30', NOW), NOW);
  assert.deepEqual([m.viewings, m.undatedViewings], [0, 1]);
  assert.match(coverageNotes(m)[0], /1 وصل لمعاينة/);
});

test('a deal that closed and was then cancelled is a loss only, and pays nothing', () => {
  const l = {
    id: 'x', ownerUid: 'u', ownerName: 'A', createdAt: iso(NOW - 9 * DAY), status: 'lost', dealValue: 1e6, commissionPct: 2,
    stageHistory: [{ s: 'closed', at: iso(NOW - 5 * DAY) }, { s: 'lost', at: iso(NOW - 2 * DAY) }]
  };
  const range = resolveRange('30', NOW);
  const m = periodMetrics([l], [], range, NOW);
  assert.deepEqual([m.closed, m.lost, m.commission, m.converted], [0, 1, 0, 0]);
  assert.equal(sellerPerformance([l], [], range, NOW)[0].commission, 0);
  assert.equal(cohortReports([l], range, NOW).funnel.rows.at(-1).reached, 0);
});

test('whole months are compared with whole months, both ways round', () => {
  const nov = { from: '2026-11-01', to: '2026-11-30', days: 30 };
  const oct = { from: '2026-10-01', to: '2026-10-31', days: 31 };
  assert.deepEqual(comparisonRange(nov, 'lastMonth'), oct);
  assert.deepEqual(comparisonRange(nov, 'previous'), oct);
  assert.deepEqual(comparisonRange({ from: '2026-02-01', to: '2026-02-28', days: 28 }, 'previous'), { from: '2026-01-01', to: '2026-01-31', days: 31 });
  assert.deepEqual(comparisonRange(nov, 'previous', { rolling: true }), { from: '2026-10-02', to: '2026-10-31', days: 30 }, '«آخر ٣٠ يوم» stays 30 days');
  assert.deepEqual(comparisonRange({ from: '2026-11-01', to: '2026-11-14', days: 14 }, 'lastMonth'), { from: '2026-10-01', to: '2026-10-14', days: 14 });
});

test('today is compared with yesterday up to the same hour', () => {
  const prev = comparisonRange(resolveRange('today', NOW), 'previous', { now: NOW });
  assert.equal(prev.until, NOW - DAY);
  assert.equal(inRange(NOW - DAY - HOUR, prev), true);
  assert.equal(inRange(NOW - DAY + HOUR, prev), false);
  assert.equal(comparisonRange(resolveRange('yesterday', NOW), 'previous', { now: NOW }).until, undefined, 'a finished day is compared whole');
});

test('a late task is the same one on the tasks screen and in the reports', () => {
  const cairoNow = Date.parse('2026-11-20T10:00:00Z'); // 12:00 in Cairo
  const range = resolveRange('30', cairoNow);
  const task = (dueAt) => ({ id: dueAt, status: 'open', assigneeUid: 'u', assigneeName: 'A', dueAt });
  const tasks = [task('2026-11-19'), task('2026-11-20T09:00'), task('2026-11-20T18:00'), task('2026-11-20'), task('2026-11-21'), task('')];
  assert.deepEqual(tasks.map((t) => bucketAt(t, cairoClock(cairoNow))), ['overdue', 'overdue', 'today', 'today', 'upcoming', 'nodate']);
  assert.equal(sellerPerformance([], tasks, range, cairoNow)[0].tasksOverdue, 2);
  assert.match(insights({ tasks, range, now: cairoNow })[0].text, /^2 مهمة/);
  const local = new Date(2026, 10, 20, 12).getTime(); // noon on the device's own clock
  assert.equal(tasks.filter((t) => bucketOf(t, local) === 'overdue').length, 2);
  assert.deepEqual(looseTasks([...tasks, { ...task('2026-11-01'), leadId: 'k' }], [{ id: 'k' }], cairoNow), { open: 6, overdue: 2 });
});

test('findings about this minute are marked apart from the ones about the period', () => {
  const f = insights({ leads: [{ id: 'a', status: 'new', createdAt: iso(NOW - 5 * DAY) }], metrics: { judged: 10, inTime: 2, inTimePct: 20 }, range: resolveRange('7', NOW), now: NOW });
  assert.deepEqual(f.map((x) => Boolean(x.live)), [true, false]);
});

test('the team average comes from the clients, not from each seller\'s rounded percentage', () => {
  const made = NOW - 3 * DAY + 2 * HOUR; // 2 pm in Cairo: the office is open
  const mk = (owner, id, mins) => ({ id: `${owner}${id}`, ownerUid: owner, ownerName: owner, source: 'manual', status: 'contacted', createdAt: iso(made), firstContactedAt: iso(made + mins * 60_000) });
  const list = [mk('a', 1, 10), mk('a', 2, 20), mk('a', 3, 30), mk('b', 1, 300)];
  const { avg } = teamComparison(sellerPerformance(list, [], resolveRange('7', NOW), NOW));
  assert.equal(avg.medianReplyMs, 25 * 60_000, 'the middle of 10, 20, 30 and 300 minutes');
  assert.deepEqual([avg.inTime, avg.judged, avg.inTimePct], [3, 4, 75]);
});

test('a source is not blamed for clients who have not had time to reach a viewing', () => {
  const mk = (daysAgo) => Array.from({ length: 6 }, (_, i) => ({ id: `${daysAgo}-${i}`, status: 'new', source: 'manual', createdAt: iso(NOW - daysAgo * DAY), lastContactedAt: iso(NOW - daysAgo * DAY) }));
  const range = resolveRange('30', NOW);
  const say = (list) => insights({ leads: list, sources: cohortReports(list, range, NOW).sources, range, now: NOW }).some((f) => /معاينة/.test(f.text));
  assert.equal(say(mk(0.05)), false);
  assert.equal(say(mk(20)), true);
});

test('the weekly WhatsApp report prints the number the reports center shows', () => {
  const r = buildWeeklyReport({ leads, tasks: [] }, { now: NOW });
  const m = periodMetrics(leads, [], weekWindow(NOW).range, NOW);
  assert.ok(r.text.includes(`${m.inTimePct}% (${m.inTime} من ${m.judged}`), r.text);
});
