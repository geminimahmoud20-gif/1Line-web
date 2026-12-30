import { useMemo } from 'react';
import { useTasks } from '../../hooks/useTasks';
import { useReportList } from '../../hooks/useReportList';
import { sideReport } from '../../utils/sideReport';
import { REPORT_SIDES } from '../../utils/reportSides';
import { LOST_REASONS } from '../../utils/crmLeadViews';
import { Button } from '../ui';
import SideReports from './SideReports';
import MetricTiles from './MetricTiles';
import AttentionCard from './AttentionCard';
import TrendCard from './TrendCard';
import FunnelCard from './FunnelCard';
import ReportFold from './ReportFold';
import ReportListDrawer from './ReportListDrawer';
import ConversionCard from './ConversionCard';
import './executive-summary.css';
import './performance-report.css';
import './sales-dashboard.css';

/** The sales half of the sales tab: deals and money first, then what needs a hand, the trend, and each step of the funnel */
export default function PerformanceReportPanel({ leads = [], lang = 'ar', range, prevRange = null, now, side, onSide, onOpenLead }) {
  const isAr = lang !== 'en';
  const L = (ar, en) => (isAr ? ar : en);
  const { tasks } = useTasks();
  const drawer = useReportList();
  const reports = useMemo(() => Object.fromEntries(REPORT_SIDES.map((s) => [
    s.id, sideReport({ leads: leads.filter(s.filter), tasks, range, prevRange, now, labels: s.labels, isAr })
  ])), [leads, tasks, range, prevRange, now, isAr]);
  const counts = Object.fromEntries(REPORT_SIDES.map((s) => [s.id, reports[s.id].alerts.filter((a) => a.level === 'urgent').length]));
  const hasPrev = Boolean(prevRange);
  const reasonOf = (id) => { const r = LOST_REASONS.find((x) => x.id === id); return r ? L(r.ar, r.en) : id; };

  return (
    <div className="xs">
      <SideReports side={side} onSide={onSide} isAr={isAr} counts={counts}>
        {(s) => {
          const d = reports[s.id];
          const scope = { ...d, range, now };
          const open = (what, title) => drawer.open(scope, what, title);
          const { lost, topLostReason } = d.funnel;
          return (
            <>
              <div className="sd-hero">
                <TrendCard compare smooth report={d} range={range} isAr={isAr} onOpenGroups={(title, parts) => drawer.openGroups(scope, title, parts)} />
                <ConversionCard report={d} hasPrev={hasPrev} onOpen={open} isAr={isAr} />
              </div>
              <MetricTiles ids={['closed', 'commission', 'viewings', 'newLeads']} report={d} hasPrev={hasPrev} onOpen={open} isAr={isAr} label={L('أهم الأرقام', 'Key figures')} />
              <div className="sd-two">
                <FunnelCard report={d} side={s} onOpen={open} detail centered isAr={isAr} />
                <AttentionCard alerts={d.alerts} scope={scope} onOpen={open} isAr={isAr} />
              </div>
              {lost > 0 && (
                <div className="xs-card pr-lost-line">
                  <p className="pr-note">{L(`${lost} من عملاء الفترة اتخسروا لحد دلوقتي`, `${lost} of the period's clients are lost by now`)}{topLostReason && <>. {L('أكتر سبب', 'Main reason')}: {reasonOf(topLostReason.id)} ({topLostReason.count})</>}</p>
                  <Button size="sm" variant="secondary" onClick={() => open({ id: 'lostOfPeriod' }, L('اتخسروا من عملاء الفترة', 'Lost from the period'))}>{L('افتحهم', 'Open them')}</Button>
                </div>
              )}
              <ReportFold title={L('باقي الأرقام', 'The other numbers')}>
                <MetricTiles ids={['replied', 'inTimePct', 'medianReplyMs', 'lost', 'tasksDone']} report={d} hasPrev={hasPrev} onOpen={open} isAr={isAr} label={L('باقي الأرقام', 'The other numbers')} />
                {d.notes.map((t) => <p key={t} className="xs-note">{t}</p>)}
              </ReportFold>
            </>
          );
        }}
      </SideReports>
      <ReportListDrawer list={drawer.list} leads={leads} onClose={drawer.close} onOpenLead={onOpenLead} isAr={isAr} />
    </div>
  );
}
