import { useMemo } from 'react';
import { ListTodo, Share2, Users, Banknote } from 'lucide-react';
import { useTasks } from '../../hooks/useTasks';
import { useReportList } from '../../hooks/useReportList';
import { looseTasks } from '../../utils/performanceReport';
import { sideReport } from '../../utils/sideReport';
import { REPORT_SIDES } from '../../utils/reportSides';
import { BarList, EmptyState } from '../ui';
import SideReports from './SideReports';
import MetricTiles from './MetricTiles';
import AttentionCard from './AttentionCard';
import ReplySpeedCard from './ReplySpeedCard';
import TrendCard from './TrendCard';
import FunnelCard from './FunnelCard';
import ReportListDrawer from './ReportListDrawer';
import ExecutiveDigestWidget from './ExecutiveDigestWidget';
import './executive-summary.css';

/**
 * «الملخص»: the headline executive numbers, who needs the manager now, the trend, how far clients get,
 * and open Bento cards for conversion, sources, and team activity. Buyers and owners are always separate.
 */
export default function ExecutiveSummaryPanel({ leads = [], properties = [], range, prevRange = null, now, side, onSide, lang = 'ar', onOpenLead, triggerToast }) {
  const isAr = lang !== 'en';
  const L = (ar, en) => (isAr ? ar : en);
  const { tasks } = useTasks();
  const drawer = useReportList();

  const reports = useMemo(() => Object.fromEntries(REPORT_SIDES.map((s) => [
    s.id, sideReport({ leads: leads.filter(s.filter), tasks, range, prevRange, now, labels: s.labels, isAr })
  ])), [leads, tasks, range, prevRange, now, isAr]);
  const loose = useMemo(() => looseTasks(tasks, leads, now), [tasks, leads, now]);
  const counts = Object.fromEntries(REPORT_SIDES.map((s) => [s.id, reports[s.id].alerts.filter((a) => a.level === 'urgent').length]));
  const hasPrev = Boolean(prevRange);

  return (
    <div className="xs">
      <SideReports side={side} onSide={onSide} isAr={isAr} counts={counts}>
        {(s) => {
          const d = reports[s.id];
          const scope = { ...d, range, now };
          const open = (what, title) => drawer.open(scope, what, title);
          const people = d.sellers.filter((p) => p.leads > 0 || p.closed > 0);
          return (
            <>
              <MetricTiles ids={['newLeads', 'inTimePct', 'viewings', 'closed']} report={d} hasPrev={hasPrev} onOpen={open} isAr={isAr} label={L('أهم الأرقام', 'Key figures')} />
              <div className="xs-grid">
                <TrendCard report={d} range={range} isAr={isAr} onOpenGroups={(title, parts) => drawer.openGroups(scope, title, parts)} />
                <FunnelCard report={d} side={s} onOpen={open} isAr={isAr} />
              </div>
              <div className="xs-grid">
                <AttentionCard alerts={d.alerts} scope={scope} onOpen={open} isAr={isAr} />
                <ReplySpeedCard report={d} onOpen={open} isAr={isAr} />
              </div>
              <section className="xs-card" aria-label={L('التحويل والعمولة', 'Conversion and commission')}>
                <h3 className="xs-h pr-sec-title"><span className="pr-sec-icon ui-tone-accent"><Banknote size={16} aria-hidden="true" /></span><span>{L('التحويل والعمولة', 'Conversion and commission')}</span></h3>
                <MetricTiles ids={['conversionPct', 'commission']} report={d} hasPrev={hasPrev} onOpen={open} isAr={isAr} label={L('التحويل والعمولة', 'Conversion and commission')} />
                {d.notes.map((t) => <p key={t} className="xs-note">{t}</p>)}
              </section>
              <div className="xs-grid xs-grid--even">
                <section className="xs-card" aria-label={L('مصادر العملاء', 'Lead sources')}>
                  <h3 className="xs-h pr-sec-title"><span className="pr-sec-icon ui-tone-violet"><Share2 size={16} aria-hidden="true" /></span><span>{L('مصادر العملاء', 'Lead sources')}</span></h3>
                  {d.sources.length === 0 ? <EmptyState title={L('مفيش عملاء جدد في الفترة', 'No new clients in this period')} /> : (
                    <BarList
                      items={d.sources.map((x) => ({ id: x.id, label: L(x.label, x.label_en), value: x.leads, note: `${Math.round((x.leads / d.funnel.total) * 100)}% · ${x.visits} ${L('وصلوا لمعاينة', 'reached a viewing')}` }))}
                      ariaLabel={L('العملاء الجدد من كل مصدر', 'New clients per source')}
                      onSelect={(it) => open({ id: 'source', key: it.id }, it.label)}
                    />
                  )}
                </section>
                <section className="xs-card" aria-label={L('عملاء كل واحد في الفريق', 'Clients per person')}>
                  <h3 className="xs-h pr-sec-title"><span className="pr-sec-icon ui-tone-info"><Users size={16} aria-hidden="true" /></span><span>{L('عملاء كل واحد في الفريق', 'Clients per person')}</span></h3>
                  {people.length === 0 ? <EmptyState title={L('مفيش نشاط فريق في الفترة دي', 'No team activity in this period')} /> : (
                    <BarList
                      items={people.map((p) => ({ id: p.key, label: p.name || L('من غير مسؤول', 'No owner'), value: p.leads, note: L(`${p.closed} اتقفل · ${p.visits} معاينة`, `${p.closed} closed · ${p.visits} viewings`) }))}
                      ariaLabel={L('عملاء الفترة عند كل واحد', 'Clients of the period per person')}
                      onSelect={(it) => open({ id: 'seller', key: it.id }, it.label)}
                    />
                  )}
                </section>
              </div>
            </>
          );
        }}
      </SideReports>

      <ExecutiveDigestWidget leads={leads} properties={properties} tasks={tasks} lang={lang} triggerToast={triggerToast} />

      {loose.open > 0 && (
        <ul className="xs-findings">
          <li className="is-info"><ListTodo size={16} aria-hidden="true" /><span>{L(`${loose.open} مهمة مفتوحة مش مربوطة بعميل (منهم ${loose.overdue} متأخرة)، ومش محسوبة في الأرقام دي.`, `${loose.open} open tasks are not tied to a client (${loose.overdue} late) and are left out of these numbers.`)}</span></li>
        </ul>
      )}

      <ReportListDrawer list={drawer.list} leads={leads} onClose={drawer.close} onOpenLead={onOpenLead} isAr={isAr} />
    </div>
  );
}
