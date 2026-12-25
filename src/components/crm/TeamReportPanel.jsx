import { useMemo } from 'react';
import { Users, Building, Clock, Handshake, AlertTriangle } from 'lucide-react';
import { useTasks } from '../../hooks/useTasks';
import { sellerPerformance, teamComparison } from '../../utils/performanceReport';
import { rateText, shareText, MIN_RATE_SAMPLE } from '../../utils/replyStats';
import { isSellerLead } from '../../utils/crmLeadViews';
import { KpiRow, KpiTile, EmptyState } from '../ui';
import CallsReportPanel from './CallsReportPanel';
import './executive-summary.css';
import './performance-report.css';

const SIDES = [
  { id: 'buyer', ar: 'عملاء الشراء', en: 'Buyer clients', icon: Users, filter: (l) => !isSellerLead(l) },
  { id: 'seller', ar: 'عروض البيع (الملاك)', en: 'Sell offers (owners)', icon: Building, filter: (l) => isSellerLead(l) }
];

const num = (n) => Number(n || 0).toLocaleString('en-US');
const mins = (ms) => {
  if (!ms) return '—';
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m} د`;
  const h = Math.round(m / 6) / 10;
  return h < 48 ? `${h} س` : `${Math.round(h / 24)} يوم`;
};
const FLAG_TEXT = {
  slow_reply: { ar: 'ردّه أبطأ من الفريق', en: 'Slower replies' },
  no_close: { ar: 'مفيش إقفال', en: 'No closes' },
  late_tasks: { ar: 'مهام متأخرة', en: 'Late tasks' }
};

/** «الفريق»: each seller against the team's own average, who needs help and why, then the calls report */
export default function TeamReportPanel({ leads = [], range, prevRange = null, now, lang = 'ar' }) {
  const isAr = lang !== 'en';
  const L = (ar, en) => (isAr ? ar : en);
  const { tasks } = useTasks();
  const bySide = useMemo(
    // Clients nobody holds are not a salesperson: they would show as an «unknown» seller and drag the averages
    () => SIDES.map((side) => {
      const subset = leads.filter(side.filter);
      const subsetIds = new Set(subset.map((l) => l.id));
      const sideTasks = tasks.filter((t) => t?.leadId && subsetIds.has(t.leadId));
      const people = sellerPerformance(subset, sideTasks, range, now);
      return { side, unowned: people.find((s) => s.key === '—'), ...teamComparison(people.filter((s) => s.key !== '—')) };
    }),
    [leads, tasks, range, now]
  );

  return (
    <div className="xs">
      {bySide.map(({ side, avg, rows, unowned }) => {
        const needHelp = rows.filter((r) => r.flags.length > 0);
        const overdue = rows.reduce((a, r) => a + r.tasksOverdue, 0);
        const closed = rows.reduce((a, r) => a + r.closed, 0);
        const Icon = side.icon;
        return (
          <section key={side.id} className="pr-side">
            <h2 className="pr-side__title"><Icon size={18} /> {L(side.ar, side.en)}</h2>

            <KpiRow label={L('ملخص الفريق', 'Team summary')}>
              <KpiTile label={L('في الفريق', 'Sellers')} value={rows.length} tone="info" icon={<Users size={16} />} />
              <KpiTile label={L('الرد في الميعاد (الفريق)', 'Team in-time replies')} value={avg.judged ? avg.inTimePct : null} unit="%" tone={avg.judged < MIN_RATE_SAMPLE ? 'neutral' : avg.inTimePct >= 80 ? 'success' : avg.inTimePct >= 60 ? 'warning' : 'danger'} hint={`${shareText(avg.inTime, avg.judged, isAr)} · ${L('وسيط الرد', 'median')} ${mins(avg.medianReplyMs)}`} icon={<Clock size={16} />} />
              <KpiTile label={L('صفقات الفريق', 'Team deals')} value={closed} tone="success" hint={L(`${avg.closePct}% من عملاء الفترة اتقفلوا`, `${avg.closePct}% of the period's clients closed`)} icon={<Handshake size={16} />} />
              <KpiTile label={L('محتاجين دعم', 'Need support')} value={needHelp.length} tone={needHelp.length ? 'danger' : 'success'} hint={overdue ? L(`${overdue} مهمة متأخرة دلوقتي`, `${overdue} late tasks now`) : L('مفيش مهام متأخرة', 'No late tasks')} icon={<AlertTriangle size={16} />} />
            </KpiRow>

            <section className="xs-card" aria-labelledby={`tm-table-${side.id}`}>
              <h3 id={`tm-table-${side.id}`} className="xs-h">{L('كل واحد مقارنة بمتوسط الفريق', 'Each seller against the team average')}</h3>
              {rows.length === 0 ? <EmptyState title={L('مفيش عملاء أو مهام متوزعة في الفترة دي', 'No assigned clients or tasks in this period')} /> : (
                <div className="pr-table-wrap">
                  <table className="pr-table tm-table">
                    <thead><tr>
                      <th>{L('البياع', 'Seller')}</th><th>{L('عملاء', 'Clients')}</th><th>{L('في الميعاد', 'In time')}</th><th>{L('وقت الرد', 'Reply time')}</th>
                      <th>{L('معاينة', 'Viewing')}</th><th>{L('اتقفلت', 'Closed')}</th><th>{L('العمولة', 'Commission')}</th><th>{L('متأخرة دلوقتي', 'Late now')}</th><th>{L('محتاج إيه', 'Needs')}</th>
                    </tr></thead>
                    <tbody>
                      <tr className="tm-avg"><th scope="row">{L('متوسط الفريق', 'Team average')}</th><td>—</td><td>{rateText(avg.inTime, avg.judged, isAr)}</td><td>{mins(avg.medianReplyMs)}</td><td>—</td><td>{avg.closePct}%</td><td>—</td><td>—</td><td /></tr>
                      {rows.map((r) => (
                        <tr key={r.key} className={r.flags.length ? 'is-flagged' : ''}>
                          <th scope="row">{r.name || L('غير معروف', 'Unknown')}</th>
                          <td>{num(r.leads)}</td>
                          <td className={r.flags.includes('slow_reply') ? 'is-bad' : r.judged >= MIN_RATE_SAMPLE && r.inTimePct >= avg.inTimePct ? 'is-good' : ''}>{rateText(r.inTime, r.judged, isAr)}</td>
                          <td>{mins(r.medianReplyMs)}</td>
                          <td>{rateText(r.visits, r.leads, isAr)}</td>
                          <td className={r.flags.includes('no_close') ? 'is-bad' : ''}>{num(r.closed)}{r.leads ? <small> · {L('من عملاء الفترة', 'of period clients')} {r.won}/{r.leads}</small> : null}</td>
                          <td>{num(r.commission)}</td>
                          <td className={r.tasksOverdue ? 'is-bad' : ''}>{num(r.tasksOverdue)}</td>
                          <td>{r.flags.length ? r.flags.map((f) => <span key={f} className="tm-flag">{isAr ? FLAG_TEXT[f].ar : FLAG_TEXT[f].en}</span>) : <span className="tm-ok">{L('تمام', 'OK')}</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {unowned && (unowned.leads > 0 || unowned.closed > 0) && <p className="pr-note">{L(`من غير مسؤول، ومش محسوبين على حد هنا: ${unowned.leads} عميل و${unowned.closed} صفقة.`, `With no owner, counted under nobody here: ${unowned.leads} clients and ${unowned.closed} deals.`)}</p>}
            </section>
          </section>
        );
      })}

      <section className="xs-card" aria-labelledby="tm-calls">
        <h2 id="tm-calls" className="xs-h">{L('الاتصالات: العملاء بيردّوا إمتى؟', 'Calls: when clients answer')}</h2>
        <CallsReportPanel leads={leads} range={range} prevRange={prevRange} lang={lang} />
      </section>
    </div>
  );
}
