import { Users, Clock, Eye, Handshake, TrendingUp, Banknote, CheckCircle2, Timer, UserX, ListChecks } from 'lucide-react';
import { metricList, metricTile } from '../../utils/reportMetrics';
import { KpiRow, KpiTile } from '../ui';

const METRIC_ICONS = {
  newLeads: Users,
  inTimePct: Clock,
  viewings: Eye,
  closed: Handshake,
  conversionPct: TrendingUp,
  commission: Banknote,
  replied: CheckCircle2,
  medianReplyMs: Timer,
  lost: UserX,
  tasksDone: ListChecks
};

/** The headline numbers named in `ids`: each opens its list, and its «i» says how it is counted */
export default function MetricTiles({ ids, report, hasPrev, onOpen, label, isAr = true }) {
  const buckets = report?.trend?.buckets || [];
  const sparkFor = (id) => {
    if (buckets.length < 2) return undefined;
    if (id === 'newLeads') return buckets.map((b) => b.newLeads || 0);
    if (id === 'closed') return buckets.map((b) => b.closed || 0);
    return undefined;
  };
  return (
    <KpiRow label={label}>
      {ids.map((id) => {
        const tile = metricTile(id, report.metrics, { isAr, hasPrev });
        const list = metricList(id, isAr);
        const Icon = METRIC_ICONS[id];
        return (
          <KpiTile
            key={id}
            {...tile}
            icon={Icon ? <Icon size={18} /> : null}
            trend={sparkFor(id)}
            infoLabel={isAr ? `${tile.label}: إزاي بيتحسب؟` : `${tile.label}: how is it counted?`}
            closeLabel={isAr ? 'إغلاق' : 'Close'}
            onClick={() => onOpen({ id: list.id }, list.title)}
          />
        );
      })}
    </KpiRow>
  );
}
