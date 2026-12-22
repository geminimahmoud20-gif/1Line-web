import { Users, Clock, CalendarClock, CheckCircle2 } from 'lucide-react';

export default function LeadsKpiStrip({
  isAr,
  leadsCount,
  leadsHasMore,
  filteredCount,
  counts,
  kpiStats,
  leadFilter,
  setLeadFilter
}) {
  return (
    <div className="crm-leads__kpis" role="group" aria-label={isAr ? 'ملخص العملاء' : 'Clients summary'}>
      <button type="button" className={`crm-kpi ui-tone-info ${leadFilter === 'all' ? 'is-on' : ''}`} onClick={() => setLeadFilter('all')}>
        <div className="crm-kpi__top">
          <span className="crm-kpi__icon" aria-hidden="true"><Users size={16} /></span>
          <span className="crm-kpi__label">{isAr ? 'إجمالي العملاء' : 'Clients'}</span>
          <b className="crm-kpi__value">{leadsCount}{leadsHasMore ? '+' : ''}</b>
        </div>
        <small>{isAr ? `${filteredCount} ظاهر` : `${filteredCount} shown`}{counts.lost > 0 ? ` · ${counts.lost} ${isAr ? 'خسارة' : 'lost'}` : ''}</small>
      </button>
      <button type="button" className={`crm-kpi ${counts.late > 0 ? 'is-danger ui-tone-danger' : 'ui-tone-primary'} ${leadFilter === 'unanswered' ? 'is-on' : ''}`} onClick={() => setLeadFilter('unanswered')}>
        <div className="crm-kpi__top">
          <span className="crm-kpi__icon" aria-hidden="true"><Clock size={16} /></span>
          <span className="crm-kpi__label">{isAr ? 'مستني أول رد' : 'Awaiting reply'}</span>
          <b className="crm-kpi__value">{counts.unanswered}</b>
        </div>
        <small>{counts.late > 0 ? (isAr ? `${counts.late} اتأخر الرد عليهم` : `${counts.late} waiting too long`) : (isAr ? 'الكل في الوقت' : 'All on time')}</small>
      </button>
      <button type="button" className={`crm-kpi ${counts.overdue > 0 ? 'is-warn ui-tone-warning' : 'ui-tone-accent'} ${leadFilter === 'due' ? 'is-on' : ''}`} onClick={() => setLeadFilter('due')}>
        <div className="crm-kpi__top">
          <span className="crm-kpi__icon" aria-hidden="true"><CalendarClock size={16} /></span>
          <span className="crm-kpi__label">{isAr ? 'متابعات النهارده' : 'Follow-ups today'}</span>
          <b className="crm-kpi__value">{counts.due}</b>
        </div>
        <small>{counts.overdue > 0 ? (isAr ? `${counts.overdue} متأخرة` : `${counts.overdue} overdue`) : (isAr ? 'في ميعادها' : 'On time')}</small>
      </button>
      <div className="crm-kpi is-static ui-tone-success">
        <div className="crm-kpi__top">
          <span className="crm-kpi__icon" aria-hidden="true"><CheckCircle2 size={16} /></span>
          <span className="crm-kpi__label">{isAr ? 'نسبة الإغلاق' : 'Win rate'}</span>
          <b className="crm-kpi__value"><bdi>{kpiStats.winRate}%</bdi></b>
        </div>
        <small>{kpiStats.decided > 0 ? (isAr ? `${kpiStats.won} من ${kpiStats.decided} قرار` : `${kpiStats.won} of ${kpiStats.decided} decided`) : (isAr ? 'من القرارات النهائية' : 'Final decisions')}</small>
      </div>
    </div>
  );
}
