import { Clock, CalendarClock, CheckCircle2, Flame, UserX } from 'lucide-react';
import { RollingText } from '../ui';

/** What needs doing now, one tap each (a second tap shows everyone again). Who the clients are is in the chips below */
export default function LeadsKpiStrip({ isAr, counts, kpiStats, shown = (n) => n, leadFilter, setLeadFilter, temperatureFilter, setTemperatureFilter }) {
  const L = (ar, en) => (isAr ? ar : en);
  const view = (id) => () => setLeadFilter(leadFilter === id ? 'all' : id);
  const tiles = [
    { id: 'unanswered', Icon: Clock, label: L('مستني أول رد', 'Awaiting reply'), value: counts.unanswered, on: leadFilter === 'unanswered', act: view('unanswered'),
      hint: counts.late > 0 ? L(`${counts.late} اتأخر الرد عليهم`, `${counts.late} waiting too long`) : L('الكل في الوقت', 'All on time'), tone: counts.late > 0 ? 'is-danger ui-tone-danger' : 'ui-tone-info' },
    { id: 'due', Icon: CalendarClock, label: L('متابعات النهارده', 'Follow-ups today'), value: counts.due, on: leadFilter === 'due', act: view('due'),
      hint: counts.overdue > 0 ? L(`${counts.overdue} متأخرة`, `${counts.overdue} overdue`) : L('في ميعادها', 'On time'), tone: counts.overdue > 0 ? 'is-warn ui-tone-warning' : 'ui-tone-accent' },
    { id: 'hot', Icon: Flame, label: L('ساخنين', 'Hot'), value: counts.hot, on: temperatureFilter === 'hot', act: () => setTemperatureFilter(temperatureFilter === 'hot' ? 'all' : 'hot'),
      hint: L('قريبين من القرار', 'Close to deciding'), tone: 'ui-tone-rose' },
    { id: 'unassigned', Icon: UserX, label: L('من غير مسؤول', 'Unassigned'), value: counts.unassigned, on: leadFilter === 'unassigned', act: view('unassigned'),
      hint: counts.unassigned > 0 ? L('محتاجين توزيع', 'To hand out') : L('الكل متوزّع', 'All handed out'), tone: 'ui-tone-violet' }
  ];
  return (
    <div className="crm-leads__kpis" role="group" aria-label={L('محتاج شغل دلوقتي', 'Needs work now')}>
      {tiles.map(({ id, Icon, label, value, on, act, hint, tone }) => (
        <button key={id} type="button" aria-pressed={on} className={`crm-kpi ${tone}${on ? ' is-on' : ''}`} onClick={act}>
          <span className="crm-kpi__icon" aria-hidden="true"><Icon size={18} /></span>
          <span className="crm-kpi__text"><span className="crm-kpi__label">{label}</span><small>{hint}</small></span>
          <b className="crm-kpi__value"><RollingText text={value} />{shown(value) === value ? '' : '+'}</b>
        </button>
      ))}
      <div className="crm-kpi is-static ui-tone-success">
        <span className="crm-kpi__icon" aria-hidden="true"><CheckCircle2 size={18} /></span>
        <span className="crm-kpi__text"><span className="crm-kpi__label">{L('نسبة الإغلاق', 'Win rate')}</span><small>{kpiStats.decided > 0 ? L(`${kpiStats.won} من ${kpiStats.decided} قرار`, `${kpiStats.won} of ${kpiStats.decided} decided`) : L('لسه مفيش قرارات', 'No decisions yet')}</small></span>
        <b className="crm-kpi__value"><bdi>{kpiStats.decided > 0 ? <RollingText text={`${kpiStats.winRate}%`} /> : '—'}</bdi></b>
      </div>
    </div>
  );
}
