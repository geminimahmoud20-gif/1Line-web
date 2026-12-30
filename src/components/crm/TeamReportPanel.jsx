import { useMemo } from 'react';
import { AlertTriangle, Clock, Award, ListTodo, Users } from 'lucide-react';
import { useTasks } from '../../hooks/useTasks';
import { useReportList } from '../../hooks/useReportList';
import { teamComparison } from '../../utils/performanceReport';
import { sideReport } from '../../utils/sideReport';
import { REPORT_SIDES } from '../../utils/reportSides';
import { durationText, moneyParts } from '../../utils/reportMetrics';
import { rateText, shareText, MIN_RATE_SAMPLE } from '../../utils/replyStats';
import { KpiRow, KpiTile, EmptyState, Table } from '../ui';
import SideReports from './SideReports';
import ReplySpeedCard from './ReplySpeedCard';
import ReportFold from './ReportFold';
import ReportListDrawer from './ReportListDrawer';
import CallsReportPanel from './CallsReportPanel';
import './executive-summary.css';
import './performance-report.css';

const num = (n) => Number(n || 0).toLocaleString('en-US');
const FLAG_TEXT = {
  slow_reply: { ar: 'ردّه أبطأ من الفريق', en: 'Slower replies' },
  no_close: { ar: 'مفيش إقفال', en: 'No closes' },
  late_tasks: { ar: 'مهام متأخرة', en: 'Late tasks' }
};

/** «الفريق»: who needs help and why, everyone's reply speed, each seller against the team's own average, then the calls report */
export default function TeamReportPanel({ leads = [], range, prevRange = null, now, side, onSide, lang = 'ar', onOpenLead }) {
  const isAr = lang !== 'en';
  const L = (ar, en) => (isAr ? ar : en);
  const { tasks } = useTasks();
  const drawer = useReportList();
  const reports = useMemo(() => Object.fromEntries(REPORT_SIDES.map((s) => {
    const report = sideReport({ leads: leads.filter(s.filter), tasks, range, now, labels: s.labels, isAr });
    // Clients nobody holds are not a salesperson: they would show as an «unknown» seller and drag the averages
    return [s.id, { ...report, unowned: report.sellers.find((p) => p.key === '—'), ...teamComparison(report.sellers.filter((p) => p.key !== '—')) }];
  })), [leads, tasks, range, now, isAr]);
  const close = L('إغلاق', 'Close');
  const how = (label) => L(`${label}: إزاي بيتحسب؟`, `${label}: how is it counted?`);

  return (
    <div className="xs">
      <SideReports side={side} onSide={onSide} isAr={isAr}>
        {(s) => {
          const d = reports[s.id];
          const { avg, rows, unowned } = d;
          const scope = { ...d, range, now };
          const open = (what, title) => drawer.open(scope, what, title);
          const needHelp = rows.filter((r) => r.flags.length > 0);
          const overdue = rows.reduce((a, r) => a + r.tasksOverdue, 0);
          const nameOf = (r) => r.name || L('غير معروف', 'Unknown');
          // A number in the table that opens its list; zero has nothing to open
          const cell = (r, n, what, title, text = num(n)) => (n > 0
            ? <button type="button" className="pr-cell" onClick={() => open({ ...what, key: r.key }, `${nameOf(r)}: ${title}`)}>{text}</button>
            : text);
          const lateOf = (r) => r.judged - r.inTime;
          const teamReply = L('رد الفريق في الميعاد', 'Team replies in time');
          const teamDeals = L('صفقات الفريق', 'Team deals');
          const support = L('محتاجين دعم', 'Need support');
          return (
            <>
              <KpiRow label={L('ملخص الفريق', 'Team summary')}>
                <KpiTile label={support} icon={<AlertTriangle size={18} />} value={needHelp.length} tone={needHelp.length ? 'danger' : 'success'} info={L('ناس ردّهم أبطأ من متوسط الفريق، أو عندهم 8 عملاء ومفيش إقفال، أو 3 مهام متأخرة.', 'People slower than the team average, with 8 clients and no close, or with 3 late tasks.')} infoLabel={how(support)} closeLabel={close} hint={needHelp.map(nameOf).join(isAr ? '، ' : ', ') || L('كله تمام', 'All fine')} />
                <KpiTile label={teamReply} icon={<Clock size={18} />} value={avg.judged ? avg.inTimePct : null} unit="%" emptyText={L('مفيش حد يتحسب', 'Nobody to judge')} tone={avg.judged < MIN_RATE_SAMPLE ? 'neutral' : avg.inTimePct >= 80 ? 'success' : avg.inTimePct >= 60 ? 'warning' : 'danger'} hint={`${shareText(avg.inTime, avg.judged, isAr)} · ${L('الوسيط', 'median')} ${durationText(avg.medianReplyMs, isAr)}`} info={L('زي «الرد في الميعاد»، بس من غير العملاء اللي مالهمش مسؤول.', 'Like “Replied in time”, without the clients nobody holds.')} infoLabel={how(teamReply)} closeLabel={close} onClick={() => open({ id: 'teamLate' }, L('اتأخر الرد عليهم أو لسه مستنيين', 'Replied late or still waiting'))} />
                <KpiTile label={teamDeals} icon={<Award size={18} />} value={rows.reduce((a, r) => a + r.closed, 0)} tone="success" hint={L(`${avg.closePct}% من عملاء الفترة اتقفلوا`, `${avg.closePct}% of the period's clients closed`)} info={L('الصفقات اللي قفلها الفريق في الفترة، من غير اللي مالهاش مسؤول.', 'Deals the team closed in the period, without those nobody holds.')} infoLabel={how(teamDeals)} closeLabel={close} onClick={() => open({ id: 'teamClosed' }, teamDeals)} />
                <KpiTile label={L('مهام متأخرة دلوقتي', 'Late tasks now')} icon={<ListTodo size={18} />} value={overdue} tone={overdue ? 'danger' : 'success'} hint={L('مربوطة بعملاء', 'Tied to clients')} info={L('مهام مفتوحة فات ميعادها دلوقتي عند الفريق، مهما كانت الفترة.', 'Open tasks past their time right now, whatever the period.')} infoLabel={how(L('مهام متأخرة', 'Late tasks'))} closeLabel={close} onClick={() => open({ id: 'teamLateTasks' }, L('مهام متأخرة', 'Late tasks'))} />
              </KpiRow>

              <ReplySpeedCard report={d} onOpen={open} isAr={isAr} />

              <section className="xs-card" aria-label={L('كل واحد مقارنة بالفريق', 'Each seller against the team')}>
                <h3 className="xs-h pr-sec-title"><span className="pr-sec-icon ui-tone-info"><Users size={16} aria-hidden="true" /></span><span>{L('كل واحد مقارنة بالفريق', 'Each seller against the team')} <small>{L('المتوسط', 'Average')}: {rateText(avg.inTime, avg.judged, isAr)} · {avg.closePct}% {L('إقفال', 'closed')}</small></span></h3>
                <div className="pr-people"><Table
                  caption={L('كل واحد مقارنة بالفريق', 'Each seller against the team')}
                  rows={rows}
                  rowKey={(r) => r.key}
                  empty={<EmptyState title={L('مفيش عملاء أو مهام متوزعة في الفترة دي', 'No assigned clients or tasks in this period')} />}
                  columns={[
                    { key: 'name', label: L('البياع', 'Seller'), render: (r) => <b>{nameOf(r)}</b> },
                    { key: 'leads', label: L('عملاء', 'Clients'), render: (r) => cell(r, r.leads, { id: 'seller' }, L('عملاء الفترة', 'clients of the period')) },
                    { key: 'inTime', label: L('الرد في الميعاد', 'In time'), render: (r) => <span className={r.flags.includes('slow_reply') ? 'pr-bad' : ''}>{cell(r, lateOf(r), { id: 'sellerLate' }, L('ردود متأخرة', 'late replies'), rateText(r.inTime, r.judged, isAr))}</span> },
                    { key: 'reply', label: L('وقت الرد', 'Reply time'), render: (r) => durationText(r.medianReplyMs, isAr) },
                    { key: 'visits', label: L('وصلوا لمعاينة', 'Viewing'), render: (r) => cell(r, r.visits, { id: 'sellerVisits' }, L('وصلوا لمعاينة', 'reached a viewing')) },
                    { key: 'closed', label: L('اتقفلت', 'Closed'), render: (r) => <span className={r.flags.includes('no_close') ? 'pr-bad' : ''}>{cell(r, r.closed, { id: 'sellerClosed' }, L('صفقات اتقفلت', 'deals closed'))}</span> },
                    { key: 'commission', label: L('العمولة', 'Commission'), render: (r) => <span title={num(r.commission)}>{r.commission ? `${moneyParts(r.commission, isAr).value} ${moneyParts(r.commission, isAr).unit}` : '—'}</span> },
                    { key: 'late', label: L('مهام متأخرة', 'Late tasks'), render: (r) => <span className={r.tasksOverdue ? 'pr-bad' : ''}>{cell(r, r.tasksOverdue, { id: 'sellerLateTasks' }, L('مهام متأخرة', 'late tasks'))}</span> },
                    { key: 'needs', label: L('محتاج إيه', 'Needs'), render: (r) => (r.flags.length ? <span>{r.flags.map((f) => <span key={f} className="tm-flag">{isAr ? FLAG_TEXT[f].ar : FLAG_TEXT[f].en}</span>)}</span> : <span className="tm-ok">{L('تمام', 'OK')}</span>) }
                  ]}
                /></div>
                {unowned && (unowned.leads > 0 || unowned.closed > 0) && <p className="pr-note">{L(`من غير مسؤول، ومش محسوبين على حد هنا: ${unowned.leads} عميل و${unowned.closed} صفقة.`, `With no owner, counted under nobody here: ${unowned.leads} clients and ${unowned.closed} deals.`)}</p>}
              </section>
            </>
          );
        }}
      </SideReports>

      <ReportFold title={L('الاتصالات: العملاء بيردّوا إمتى؟', 'Calls: when clients answer')}>
        <CallsReportPanel leads={leads} range={range} prevRange={prevRange} lang={lang} />
      </ReportFold>
      <ReportListDrawer list={drawer.list} leads={leads} onClose={drawer.close} onOpenLead={onOpenLead} isAr={isAr} />
    </div>
  );
}
