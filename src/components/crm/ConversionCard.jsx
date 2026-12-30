import { TrendingUp } from 'lucide-react';
import { metricList, metricTile } from '../../utils/reportMetrics';
import { Button, InfoTip, RingGauge } from '../ui';

/** «نسبة التحويل» as a ring beside the trend: of the period's new clients, how many have closed */
export default function ConversionCard({ report, hasPrev, onOpen, isAr = true }) {
  const L = (ar, en) => (isAr ? ar : en);
  const tile = metricTile('conversionPct', report.metrics, { isAr, hasPrev });
  const list = metricList('conversionPct', isAr);
  const moved = tile.delta;
  return (
    <section className="xs-card sd-ring" aria-label={tile.label}>
      <div className="pr-card-head">
        <h3 className="xs-h pr-sec-title"><span className="pr-sec-icon ui-tone-success"><TrendingUp size={16} aria-hidden="true" /></span><span>{tile.label}</span></h3>
        <InfoTip title={tile.label} closeLabel={L('إغلاق', 'Close')} label={L(`${tile.label}: إزاي بيتحسب؟`, `${tile.label}: how is it counted?`)} text={tile.info} />
      </div>
      <RingGauge value={tile.value} tone="success" size={160} />
      <p className="pr-note">{tile.value === null ? tile.emptyText : tile.hint}</p>
      {moved !== undefined && (
        <p className="pr-note">{moved === 0 ? L('زي الفترة المقارنة', 'Same as before') : `${moved > 0 ? '▲' : '▼'} ${Math.abs(moved)} ${tile.deltaLabel} ${L('عن الفترة المقارنة', 'on the comparison')}`}</p>
      )}
      <Button size="sm" variant="secondary" disabled={!report.metrics.converted.cur} onClick={() => onOpen({ id: list.id }, list.title)}>{L('افتحهم', 'Open them')}</Button>
    </section>
  );
}
