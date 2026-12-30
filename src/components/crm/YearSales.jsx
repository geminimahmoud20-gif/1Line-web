import { useMemo, useState } from 'react';
import { CalendarRange } from 'lucide-react';
import { useGoals } from '../../hooks/useGoals';
import { useReportList } from '../../hooks/useReportList';
import { planLeadsFor, salesByMonth, salesYears, sum } from '../../utils/yearPlan';
import { moneyParts } from '../../utils/reportMetrics';
import { dayOf } from '../../utils/reportPeriods';
import { listBehind } from '../../utils/sideReport';
import { Badge, Button, ColumnChart } from '../ui';
import ReportListDrawer from './ReportListDrawer';
import './sales-dashboard.css';

const METRICS = [
  { id: 'commission', ar: 'العمولة', en: 'Commission', money: true },
  { id: 'closed', ar: 'الصفقات', en: 'Deals' },
  { id: 'viewings', ar: 'المعاينات اللي اتعملت', en: 'Viewings held' }
];
const monthName = (i, isAr) => new Date(Date.UTC(2000, i, 15)).toLocaleDateString(isAr ? 'ar-EG' : 'en-GB', { month: 'long', timeZone: 'UTC' });
const num = (n) => Number(n || 0).toLocaleString('en-US');

/**
 * The year month by month: a column per month against the year plan, and the same numbers as a table.
 * The whole team for one year, whatever the range and side above. The plan is the team's, so only managers
 * (who see every client) are measured against it.
 */
export default function YearSales({ leads = [], now, lang = 'ar', canManage = false, onOpenLead, onOpenGoals }) {
  const isAr = lang !== 'en';
  const L = (ar, en) => (isAr ? ar : en);
  const thisYear = Number(dayOf(now).slice(0, 4));
  const thisMonth = Number(dayOf(now).slice(5, 7)) - 1;
  const [year, setYear] = useState(thisYear);
  const [metricId, setMetricId] = useState('commission');
  const { goals, loaded } = useGoals();
  const drawer = useReportList();
  const rows = useMemo(() => salesByMonth(leads, year), [leads, year]);
  const years = useMemo(() => salesYears(leads, now), [leads, now]);
  const metric = METRICS.find((m) => m.id === metricId);
  const plan = loaded && canManage ? goals.team?.plan?.[year]?.[metricId] : undefined;
  const done = sum(rows[metricId]);
  const target = sum(plan);
  const future = (i) => year > thisYear || (year === thisYear && i > thisMonth);
  const short = (v) => {
    if (!metric.money) return num(v);
    const m = moneyParts(v, isAr);
    return `${m.value} ${v >= 1e6 ? L('م', 'M') : v >= 1e3 ? L('ألف', 'K') : ''}`.trim();
  };
  const open = (i) => {
    const mm = String(i + 1).padStart(2, '0');
    const range = { from: `${year}-${mm}-01`, to: `${year}-${mm}-${String(new Date(Date.UTC(year, i + 1, 0)).getUTCDate()).padStart(2, '0')}` };
    const scope = { subset: leads, tasks: [], range, now };
    drawer.showGroups(`${monthName(i, isAr)} ${year}`, [
      { title: L('عملاء جدد', 'New clients'), ...listBehind({ id: 'newLeads' }, scope) },
      // the viewings behind the column are the ones held, not the clients who first reached that stage
      { title: L('اتعملهم معاينة', 'Had a viewing'), leads: planLeadsFor(leads, year, 'viewings', i) },
      { title: L('صفقات اتقفلت', 'Deals closed'), ...listBehind({ id: 'closed' }, scope) }
    ]);
  };
  const empty = !sum(rows.newLeads) && !sum(rows.closed) && !sum(rows.viewings);
  return (
    <section className="xs-card sd-year" aria-labelledby="hub-year">
      <div className="pr-sec-head">
        <h2 id="hub-year" className="xs-h pr-sec-title"><span className="pr-sec-icon ui-tone-info"><CalendarRange size={16} aria-hidden="true" /></span><span>{L('السنة شهر بشهر', 'The year, month by month')}</span></h2>
        <Badge tone="info">{L('كل الفريق · مشترين وملاك', 'Whole team · buyers and owners')}</Badge>
        <select className="ui-select sd-year__select" value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label={L('السنة', 'Year')}>
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
      </div>
      <div className="sd-year__metrics" role="group" aria-label={L('الرقم المعروض', 'Number shown')}>
        {METRICS.map((m) => (
          <Button key={m.id} size="sm" variant={m.id === metricId ? 'primary' : 'secondary'} aria-pressed={m.id === metricId} onClick={() => setMetricId(m.id)}>{isAr ? m.ar : m.en}</Button>
        ))}
      </div>
      <p className="pr-note">
        {target > 0
          ? L(`اتحقق ${short(done)} من ${short(target)}: ${Math.round((done / target) * 100)}% من مستهدف السنة.`, `${short(done)} of ${short(target)}: ${Math.round((done / target) * 100)}% of the year's target.`)
          : L(`إجمالي السنة: ${short(done)}.`, `Year total: ${short(done)}.`)}
        {loaded && canManage && !target && <> <button type="button" className="sd-link" onClick={onOpenGoals}>{L('حدّد مستهدف السنة', 'Set the year target')}</button></>}
      </p>
      {empty && years.includes(year - 1) && (
        <Button size="sm" variant="secondary" onClick={() => setYear(year - 1)}>{L(`مفيش حركة في ${year} لسه، شوف ${year - 1}`, `Nothing in ${year} yet, see ${year - 1}`)}</Button>
      )}
      <ColumnChart
        labels={rows.newLeads.map((_, i) => String(i + 1))}
        series={[{ id: metricId, label: isAr ? metric.ar : metric.en, values: rows[metricId], tone: 'primary' }]}
        targets={target > 0 ? plan : undefined}
        targetLabel={L('المستهدف', 'Target')}
        valueText={short}
        height={220}
        ariaLabel={L(`${metric.ar} شهر بشهر سنة ${year}`, `${metric.en} by month in ${year}`)}
        onSelect={open}
        hint={L('اضغط على أي شهر تشوف عملاءه', 'Tap a month to see its clients')}
      />
      <div className="pr-table-wrap">
        <table className="pr-table sd-table">
          <thead>
            <tr>
              <th scope="col">{L('الشهر', 'Month')}</th>
              <th scope="col">{L('عملاء جدد', 'New clients')}</th>
              <th scope="col">{L('معاينات اتعملت', 'Viewings held')}</th>
              <th scope="col">{L('صفقات', 'Deals')}</th>
              <th scope="col">{L('العمولة', 'Commission')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.newLeads.map((n, i) => (
              <tr key={i}>
                <th scope="row">
                  <button type="button" className="sd-link" onClick={() => open(i)} disabled={future(i)}>{monthName(i, isAr)}</button>
                  {year === thisYear && i === thisMonth && <small> {L('(لسه شغال)', '(so far)')}</small>}
                </th>
                {[n, rows.viewings[i], rows.closed[i], rows.commission[i]].map((v, k) => <td key={k}>{future(i) ? '—' : num(v)}</td>)}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">{L('الإجمالي', 'Total')}</th>
              {['newLeads', 'viewings', 'closed', 'commission'].map((k) => <td key={k}>{num(sum(rows[k]))}</td>)}
            </tr>
          </tfoot>
        </table>
      </div>
      <ReportListDrawer list={drawer.list} leads={leads} onClose={drawer.close} onOpenLead={onOpenLead} isAr={isAr} />
    </section>
  );
}
