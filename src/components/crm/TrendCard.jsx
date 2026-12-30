import { TrendingUp } from 'lucide-react';
import { dateText, addDays } from '../../utils/reportPeriods';
import { AreaChart, EmptyState } from '../ui';

/** New clients and closed deals day by day (or week by week); a point opens who arrived and who closed then */
export default function TrendCard({ report, range, onOpenGroups, compare = false, smooth = false, isAr = true }) {
  const L = (ar, en) => (isAr ? ar : en);
  const { trend, prevTrend } = report;
  const { buckets, step } = trend;
  const news = buckets.map((b) => b.newLeads);
  const deals = buckets.map((b) => b.closed);
  const title = step === 7 ? L('العملاء الجدد والصفقات أسبوع بأسبوع', 'New clients and deals by week') : L('العملاء الجدد والصفقات يوم بيوم', 'New clients and deals by day');
  const was = compare && prevTrend && prevTrend.step === step ? buckets.map((_, i) => prevTrend.buckets[i]?.newLeads ?? 0) : null;
  const openPoint = (i) => {
    const from = buckets[i].day;
    const last = addDays(from, step - 1);
    const to = last > range.to ? range.to : last;
    const own = { from, to };
    onOpenGroups(from === to ? dateText(from, isAr) : `${dateText(from, isAr)} – ${dateText(to, isAr)}`, [
      { id: 'newLeads', range: own, title: L('عملاء جدد', 'New clients') },
      { id: 'closed', range: own, title: L('صفقات اتقفلت', 'Deals closed') }
    ]);
  };
  return (
    <section className="xs-card" aria-label={title}>
      <h3 className="xs-h pr-sec-title"><span className="pr-sec-icon ui-tone-info"><TrendingUp size={16} aria-hidden="true" /></span><span>{title}</span></h3>
      {news.some(Boolean) || deals.some(Boolean) ? (
        <AreaChart
          series={[
            { id: 'n', label: L('عملاء جدد', 'New clients'), values: news, tone: 'info' },
            ...(was ? [{ id: 'p', label: L('الفترة المقارنة', 'Comparison'), values: was, tone: 'neutral', dashed: true }] : []),
            { id: 'c', label: L('صفقات', 'Deals'), values: deals, tone: 'success' }
          ]}
          labels={buckets.map((b) => dateText(b.day, isAr))}
          ariaLabel={title}
          smooth={smooth}
          height={smooth ? 220 : undefined}
          onSelect={openPoint}
          hint={L('اضغط على أي نقطة تشوف عملاءها', 'Tap a point to see its clients')}
        />
      ) : <EmptyState title={L('مفيش حركة في الفترة دي', 'No activity in this period')} description={L('جرّب فترة أطول من فوق.', 'Try a longer period above.')} />}
    </section>
  );
}
