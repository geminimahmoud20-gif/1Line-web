import { shortfallTrend } from '../../utils/decisionTrend';

const TONE = { up: 'danger', down: 'success', flat: 'info' };
const WORD_AR = { up: 'العجز بيكبر', down: 'العجز بيصغر', flat: 'العجز ثابت' };
const WORD_EN = { up: 'Shortfall is growing', down: 'Shortfall is shrinking', flat: 'Shortfall is steady' };

/**
 * «اتجاه العجز»: trend over recorded daily snapshots (decision_snapshots).
 */
export default function DecisionTrendBar({ snapshots = [], lang = 'ar' }) {
  const isAr = lang !== 'en';
  const trend = shortfallTrend(snapshots);
  if (!trend) return null;
  const WORD = isAr ? WORD_AR : WORD_EN;
  const tone = TONE[trend.direction];
  const max = Math.max(1, ...trend.points);
  const w = 120;
  const h = 28;
  const stepX = trend.points.length > 1 ? w / (trend.points.length - 1) : 0;
  const poly = trend.points.map((v, i) => `${i * stepX},${h - (v / max) * h}`).join(' ');

  return (
    <div className={`dc-trend ui-tone-${tone}`}>
      <svg width={w} height={h} aria-hidden="true" className="dc-trend__spark">
        <polyline points={poly} fill="none" stroke="var(--tone)" strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" />
      </svg>
      <div className="dc-trend__body">
        <strong>{WORD[trend.direction]}</strong>
        <p>
          {isAr
            ? `من ${trend.first} لـ ${trend.last} موظف إضافي مطلوب، على مدار آخر ${trend.days} يوم اتسجلوا.`
            : `From ${trend.first} to ${trend.last} extra heads needed, over the last ${trend.days} recorded days.`}
        </p>
      </div>
    </div>
  );
}
