import { useMemo } from 'react';
import { TrendingUp, TrendingDown, Download, AlertTriangle, CheckCircle2, Lightbulb, Users, Building } from 'lucide-react';
import { useTasks } from '../../hooks/useTasks';
import { periodMetrics, compareMetrics, dailySeries, cohortReports, sellerPerformance, insights, coverageNotes, looseTasks, STAGE_LABELS, STAGE_LABELS_SELLER } from '../../utils/performanceReport';
import { dateText, rangeText } from '../../utils/reportPeriods';
import { rateText } from '../../utils/replyStats';
import RightNow from './RightNow';
import { LOST_REASONS, isSellerLead } from '../../utils/crmLeadViews';
import { EmptyState, AreaChart } from '../ui';
import { biggestDrop } from '../../utils/performanceReport';
import './executive-summary.css';
import './performance-report.css';

const num = (n) => Number(n || 0).toLocaleString('en-US');
const mins = (ms) => {
  if (!ms) return '—';
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m} د`;
  const h = Math.round(m / 6) / 10;
  return h < 48 ? `${h} س` : `${Math.round(h / 24)} يوم`;
};

// The headline numbers: how each is shown, and whether a fall is the good direction
const METRICS = [
  { id: 'newLeads', ar: 'عملاء جدد', en: 'New clients', fmt: num },
  { id: 'replied', ar: 'اتردّ عليهم', en: 'First replies', fmt: num },
  { id: 'inTimePct', ar: 'الرد في الميعاد', en: 'Replied in time', fmt: (v, m, isAr) => rateText(m.inTime, m.judged, isAr), points: true, of: 'judged' },
  { id: 'medianReplyMs', ar: 'وقت الرد (الوسيط)', en: 'Reply time (median)', fmt: mins, lowerBetter: true },
  { id: 'viewings', ar: 'وصلوا لمعاينة', en: 'Reached a viewing', fmt: num },
  { id: 'closed', ar: 'صفقات اتقفلت', en: 'Deals closed', fmt: num },
  { id: 'conversionPct', ar: 'نسبة التحويل', en: 'Conversion', fmt: (v, m, isAr) => rateText(m.converted, m.newLeads, isAr), points: true, of: 'newLeads' },
  { id: 'lost', ar: 'عملاء خسرناهم', en: 'Clients lost', fmt: num, lowerBetter: true },
  { id: 'commission', ar: 'عمولة الصفقات', en: 'Commission won', fmt: (v) => `${num(v)} ج` },
  { id: 'tasksDone', ar: 'مهام خلصت', en: 'Tasks done', fmt: num }
];

// Always shown as two separate reports — a buyer looking for a unit and an owner offering one go through
// different stages at a different pace, and mixing them hid both (CRM feedback, 2026-12-19).
const SIDES = [
  { id: 'buyer', ar: 'عملاء الشراء', en: 'Buyer clients', icon: Users, filter: (l) => !isSellerLead(l), labels: STAGE_LABELS },
  { id: 'seller', ar: 'عروض البيع (الملاك)', en: 'Sell offers (owners)', icon: Building, filter: (l) => isSellerLead(l), labels: STAGE_LABELS_SELLER }
];

/** How a number moved against the comparison: the text, and good / bad / flat */
function delta(m, v, data, L = (ar) => ar) {
  if (!data.prev) return null;
  if (m.of && !(data.cur[m.of] && data.prev[m.of])) return null; // a percentage of nobody is not 0%
  const { cur, prev, change } = v;
  if (m.points) {
    const d = cur - prev;
    return { text: d === 0 ? L('زي ما هو', 'No change') : `${d > 0 ? '+' : ''}${d} ${L('نقطة', 'pts')}`, tone: d === 0 ? 'flat' : (d > 0) !== Boolean(m.lowerBetter) ? 'good' : 'bad', up: d > 0 };
  }
  if (change === null) return { text: cur > 0 ? L('جديد', 'new') : '—', tone: 'flat', up: cur > 0 };
  if (change === 0) return { text: L('زي ما هو', 'No change'), tone: 'flat', up: false };
  return { text: `${change > 0 ? '+' : ''}${change}%`, tone: (change > 0) !== Boolean(m.lowerBetter) ? 'good' : 'bad', up: change > 0 };
}

const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

/** The sales half of the reports hub: the range and comparison come from the hub's controls (managers) */
export default function PerformanceReportPanel({ leads = [], lang = 'ar', range, prevRange = null, now, canExport = false, hide = [] }) {
  const isAr = lang !== 'en';
  const L = (ar, en) => (isAr ? ar : en);
  const { tasks } = useTasks();

  const bySide = useMemo(() => {
    const build = (subset, labels) => {
      const subsetIds = new Set(subset.map((l) => l.id));
      const sideTasks = tasks.filter((t) => t?.leadId && subsetIds.has(t.leadId));
      const cur = periodMetrics(subset, sideTasks, range, now);
      const prev = prevRange ? periodMetrics(subset, sideTasks, prevRange, now) : null;
      const reports = cohortReports(subset, range, now);
      const prevReports = prevRange ? cohortReports(subset, prevRange, now) : null;
      const sellers = sellerPerformance(subset, sideTasks, range, now);
      const findings = insights({ metrics: cur, prev, funnel: reports.funnel, sources: reports.sources, sellers, leads: subset, tasks: sideTasks, range, now, stageLabels: labels });
      return {
        cur, prev, compared: compareMetrics(cur, prev), reports, prevReports, sellers,
        trend: dailySeries(subset, range), prevTrend: prevRange ? dailySeries(subset, prevRange) : null,
        liveFindings: findings.filter((f) => f.live),
        periodFindings: findings.filter((f) => !f.live)
      };
    };
    return SIDES.map((side) => ({ side, data: build(leads.filter(side.filter), side.labels) }));
  }, [leads, tasks, range, prevRange, now]);

  const loose = useMemo(() => looseTasks(tasks, leads, now), [tasks, leads, now]);
  const hasPrev = Boolean(prevRange);
  const reasonLabel = (id) => LOST_REASONS.find((r) => r.id === id)?.ar || id;
  const toneIcon = { warn: AlertTriangle, good: CheckCircle2, info: Lightbulb };

  const exportCsv = () => {
    const rows = [];
    for (const { side, data } of bySide) {
      rows.push([L(side.ar, side.en)]);
      rows.push([L('المؤشر', 'Metric'), rangeText(range), prevRange ? rangeText(prevRange) : '', L('التغيير', 'Change')]);
      for (const m of METRICS) {
        const v = data.compared[m.id];
        const d = delta(m, v, data, L);
        rows.push([L(m.ar, m.en), m.fmt(v.cur, data.cur, isAr), hasPrev ? m.fmt(v.prev, data.prev, isAr) : '', d?.text || '']);
      }
      rows.push([], [L('المصدر', 'Source'), L('عملاء', 'Clients'), L('اتردّ عليهم', 'Replied'), L('وقت الرد', 'Reply time'), L('في الميعاد', 'In time'), L('وصلوا لمعاينة', 'Reached a viewing'), L('اتقفلت', 'Closed')]);
      for (const s of data.reports.sources) rows.push([s.label, s.leads, s.replied, mins(s.medianReplyMs), rateText(s.inTime, s.judged, isAr), rateText(s.visits, s.leads, isAr), s.closed]);
      rows.push([], [L('البياع', 'Seller'), L('عملاء', 'Clients'), L('اتردّ عليهم', 'Replied'), L('وقت الرد', 'Reply time'), L('في الميعاد', 'In time'), L('اتقفلت', 'Closed'), L('العمولة', 'Commission'), L('مهام خلصت', 'Tasks done'), L('متأخرة دلوقتي', 'Overdue now')]);
      for (const s of data.sellers) rows.push([s.name || s.uid, s.leads, s.replied, mins(s.medianReplyMs), rateText(s.inTime, s.judged, isAr), s.closed, s.commission, s.tasksDone, s.tasksOverdue]);
      rows.push([]);
    }
    const blob = new Blob([`\uFEFF${rows.map((r) => r.map(csvCell).join(',')).join('\n')}`], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `performance-${range.from}_${range.to}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <section className="pr-panel">
      {canExport && (
        <div className="pr-toolbar">
          <button type="button" className="pr-export" onClick={exportCsv}><Download size={16} aria-hidden="true" /> {L('تصدير CSV', 'Export CSV')}</button>
        </div>
      )}

      <RightNow findings={bySide.map(({ side, data }) => ({ side, list: data.liveFindings }))} loose={loose} isAr={isAr} />

      {bySide.map(({ side, data }) => {
        const drop = biggestDrop(data.reports.funnel);
        const { funnel, sources } = data.reports;
        const prevSource = (id) => data.prevReports?.sources.find((s) => s.id === id);
        const Icon = side.icon;
        return (
          <div key={side.id} className="pr-side">
            <h2 className="pr-side__title"><Icon size={18} aria-hidden="true" /> {L(side.ar, side.en)}</h2>

            {data.periodFindings.length > 0 && (
              <ul className="pr-findings" aria-label={L('ملاحظات', 'Findings')}>
                {data.periodFindings.map((f) => {
                  const FIcon = toneIcon[f.tone];
                  return <li key={f.text} className={`is-${f.tone}`}><FIcon size={18} aria-hidden="true" /><span>{f.text}</span></li>;
                })}
              </ul>
            )}

            <div className="pr-cards">
              {METRICS.map((m) => {
                const v = data.compared[m.id];
                const d = delta(m, v, data, L);
                return (
                  <div key={m.id} className="pr-card">
                    <span className="pr-card__label">{L(m.ar, m.en)}</span>
                    <strong className="pr-card__value">{m.fmt(v.cur, data.cur, isAr)}</strong>
                    {d ? (
                      <span className={`pr-card__delta is-${d.tone}`}>
                        {d.tone !== 'flat' && (d.up ? <TrendingUp size={14} aria-hidden="true" /> : <TrendingDown size={14} aria-hidden="true" />)} {d.text}
                        <small>{L('كان', 'was')} {m.fmt(v.prev, data.prev, isAr)}</small>
                      </span>
                    ) : <span className="pr-card__delta">&nbsp;</span>}
                  </div>
                );
              })}
            </div>

            {coverageNotes(data.cur, isAr).map((t) => <p key={t} className="pr-note">{t}</p>)}

            <div className="pr-block">
              <h3>{L('العملاء الجدد يوم بيوم', 'New clients over time')}</h3>
              <AreaChart
                series={[
                  { id: 'n', label: L('عملاء جدد', 'New clients'), values: data.trend.buckets.map((b) => b.newLeads), tone: 'info' },
                  ...(data.prevTrend && data.prevTrend.step === data.trend.step ? [{ id: 'p', label: L('الفترة المقارنة', 'Comparison'), values: data.prevTrend.buckets.slice(0, data.trend.buckets.length).map((b) => b.newLeads), tone: 'neutral' }] : []),
                  { id: 'c', label: L('صفقات', 'Deals'), values: data.trend.buckets.map((b) => b.closed), tone: 'success' }
                ]}
                labels={data.trend.buckets.map((b) => dateText(b.day))}
                ariaLabel={L('العملاء الجدد والصفقات على الفترة، مع الفترة المقارنة', 'New clients and deals over the period, with the comparison')}
                smooth
              />
              {data.trend.step === 7 && <p className="pr-note">{L('كل نقطة أسبوع', 'One point = a week')}</p>}
            </div>

            <div className="pr-block">
              <h3>{L('العميل بيوصل لحد فين؟', 'How far clients get')} <small>({num(funnel.total)} {L('عميل وصل في الفترة', 'arrived in the period')}{data.prevReports ? ` · ${L('قبلها', 'before')} ${num(data.prevReports.funnel.total)}` : ''})</small></h3>
              {funnel.total === 0 ? <EmptyState title={L('مفيش عملاء في الفترة دي', 'No clients in this period')} /> : (
                <ol className="xs-funnel xs-funnel--detail">
                  {funnel.rows.map((r, i) => (
                    <li key={r.id} className={drop?.id === r.id ? 'is-drop' : ''}>
                      <span className="xs-funnel__label">{isAr ? side.labels[r.id].ar : side.labels[r.id].en}</span>
                      <span className="xs-funnel__bar" aria-hidden="true"><i style={{ inlineSize: `${Math.max(r.ofAll, r.reached ? 3 : 0)}%` }} /></span>
                      <b className="xs-funnel__num">{num(r.reached)}<small> · {r.ofAll}%{r.id !== 'new' ? ` · ${r.ofPrevious}% ${L('من اللي قبلها', 'of previous')}` : ''}{r.avgDays ? ` · ${r.avgDays} ${L('يوم', 'd')}` : ''}{data.prevReports ? ` · ${L('قبلها', 'before')} ${num(data.prevReports.funnel.rows[i].reached)}` : ''}</small></b>
                    </li>
                  ))}
                </ol>
              )}
              {funnel.lost > 0 && <p className="pr-note">{L('منهم', 'Of them')} {num(funnel.lost)} {L('اتخسروا لحد دلوقتي', 'are lost by now')}{funnel.topLostReason ? ` — ${L('أكتر سبب', 'main reason')}: ${reasonLabel(funnel.topLostReason.id)} (${funnel.topLostReason.count})` : ''}</p>}
            </div>

            {!hide.includes('sources') && <div className="pr-block">
              <h3>{L('كل مصدر عامل إيه؟', 'How each source does')}</h3>
              {sources.length === 0 ? <EmptyState title={L('مفيش عملاء في الفترة دي', 'No clients in this period')} /> : (
                <div className="pr-table-wrap">
                  <table className="pr-table">
                    <thead><tr>
                      <th>{L('المصدر', 'Source')}</th><th>{L('عملاء', 'Clients')}</th>{hasPrev && <th>{L('قبلها', 'Before')}</th>}<th>{L('اتردّ عليهم', 'Replied')}</th>
                      <th>{L('وقت الرد', 'Reply time')}</th><th>{L('في الميعاد', 'In time')}</th><th>{L('معاينة', 'Viewing')}</th><th>{L('اتقفلت', 'Closed')}</th>
                    </tr></thead>
                    <tbody>
                      {sources.map((s) => (
                        <tr key={s.id}>
                          <th scope="row">{s.label}</th><td>{num(s.leads)}</td>{hasPrev && <td>{num(prevSource(s.id)?.leads || 0)}</td>}<td>{num(s.replied)}</td>
                          <td>{mins(s.medianReplyMs)}</td><td>{rateText(s.inTime, s.judged, isAr)}</td><td>{rateText(s.visits, s.leads, isAr)}</td><td>{num(s.closed)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>}

            {!hide.includes('team') && <div className="pr-block">
              <h3>{L('أداء الفريق', 'Team performance')}</h3>
              {data.sellers.length === 0 ? <EmptyState title={L('مفيش عملاء أو مهام متوزعة في الفترة دي', 'No assigned clients or tasks in this period')} /> : (
                <div className="pr-table-wrap">
                  <table className="pr-table">
                    <thead><tr>
                      <th>{L('البياع', 'Seller')}</th><th>{L('عملاء', 'Clients')}</th><th>{L('وقت الرد', 'Reply time')}</th><th>{L('في الميعاد', 'In time')}</th>
                      <th>{L('اتقفلت', 'Closed')}</th><th>{L('العمولة', 'Commission')}</th><th>{L('مهام خلصت', 'Tasks done')}</th><th>{L('متأخرة دلوقتي', 'Overdue now')}</th>
                    </tr></thead>
                    <tbody>
                      {data.sellers.map((s) => (
                        <tr key={s.key}>
                          <th scope="row">{s.name || L('غير معروف', 'Unknown')}</th><td>{num(s.leads)}</td><td>{mins(s.medianReplyMs)}</td><td>{rateText(s.inTime, s.judged, isAr)}</td>
                          <td>{num(s.closed)}</td><td>{num(s.commission)}</td><td>{num(s.tasksDone)}</td><td className={s.tasksOverdue ? 'is-bad' : ''}>{num(s.tasksOverdue)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>}
          </div>
        );
      })}
    </section>
  );
}
