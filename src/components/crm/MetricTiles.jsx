import { metricList, metricTile } from '../../utils/reportMetrics';
import { KpiRow, KpiTile } from '../ui';

/** The headline numbers named in `ids`: each opens its list, and its «i» says how it is counted */
export default function MetricTiles({ ids, report, hasPrev, onOpen, label, isAr = true }) {
  return (
    <KpiRow label={label}>
      {ids.map((id) => {
        const tile = metricTile(id, report.metrics, { isAr, hasPrev });
        const list = metricList(id, isAr);
        return <KpiTile key={id} {...tile} infoLabel={isAr ? `${tile.label}: إزاي بيتحسب؟` : `${tile.label}: how is it counted?`} closeLabel={isAr ? 'إغلاق' : 'Close'} onClick={() => onOpen({ id: list.id }, list.title)} />;
      })}
    </KpiRow>
  );
}
