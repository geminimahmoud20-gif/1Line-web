import { Fragment, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Award,
  BarChart3,
  BookmarkCheck,
  Briefcase,
  CalendarRange,
  Check,
  CheckCircle2,
  ChevronLeft,
  Coins,
  Copy,
  Download,
  Eye,
  Link2,
  Pencil,
  Printer,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Table2,
  Target,
  TrendingUp,
  Users,
  Zap
} from 'lucide-react';
import { useGoals } from '../../hooks/useGoals';
import {
  PLAN_KEYS,
  RAMP_WEIGHTS,
  SEASONAL_WEIGHTS,
  baselineDiff,
  buildPlanCsv,
  cascadeQuotas,
  funnelCheck,
  monthPace,
  pipelineCoverage,
  planLeadsFor,
  planProgress,
  quarterlyBreakdown,
  quarterlyTotals,
  rebalanceRemaining,
  smartRiskAlerts,
  splitYear,
  sum,
  teamPlanContribution,
  yearActuals,
  yearForecast,
  yearOverYear
} from '../../utils/yearPlan';
import { normalizeGoals } from '../../utils/goals';
import { dayOf } from '../../utils/reportPeriods';
import { isSellerLead } from '../../utils/crmLeadViews';
import { Badge, Button, Modal, RollingText } from '../ui';
import ReportListDrawer from './ReportListDrawer';
import './activity-report.css';
import './year-plan.css';

const num = (n) => Number(n || 0).toLocaleString('en-US');
const compactNum = (n) => {
  const v = Number(n || 0);
  if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (Math.abs(v) >= 1_000) return `${Math.round(v / 1_000)}K`;
  return String(v);
};

const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const QUARTERS_AR = ['الربع الأول (Q1)', 'الربع الثاني (Q2)', 'الربع الثالث (Q3)', 'الربع الرابع (Q4)'];
const QUARTERS_EN = ['First Quarter (Q1)', 'Second Quarter (Q2)', 'Third Quarter (Q3)', 'Fourth Quarter (Q4)'];

const kpiIcon = (id) => {
  if (id === 'commission') return <Coins size={18} aria-hidden="true" />;
  if (id === 'viewings') return <Eye size={18} aria-hidden="true" />;
  return <Award size={18} aria-hidden="true" />;
};

const statusMeta = (status, L) => {
  if (status === 'ahead') return { label: L('متقدم على الخطة', 'Ahead'), tone: 'success', cls: 'is-ahead' };
  if (status === 'on_track') return { label: L('على المسار', 'On track'), tone: 'info', cls: '' };
  if (status === 'at_risk') return { label: L('تحت الضغط', 'At risk'), tone: 'warning', cls: 'is-risk' };
  if (status === 'critical') return { label: L('فجوة حرجة', 'Critical'), tone: 'danger', cls: 'is-critical' };
  return { label: L('خطة قادمة', 'Planned'), tone: 'neutral', cls: '' };
};

const quarterStatusMeta = (status, L) => {
  if (status === 'met') return { label: L('مُحقق ✓', 'Met ✓'), tone: 'success', cls: 'is-ahead' };
  if (status === 'on_pace') return { label: L('على الإيقاع', 'On pace'), tone: 'info', cls: '' };
  if (status === 'behind') return { label: L('متأخر', 'Behind'), tone: 'danger', cls: 'is-critical' };
  return { label: L('قادم', 'Planned'), tone: 'neutral', cls: '' };
};

/** Smooth Catmull-Rom to cubic Bezier SVG path for fluid executive trend lines */
function smoothPath(pts = []) {
  if (!pts.length) return '';
  if (pts.length === 1) return `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}

/** Clean rounded SVG progress bar (zero inline styles) */
function GaugeBar({ pct = 0, expectedPct = 0, cls = '', showTick = false }) {
  const fillW = Math.max(0, Math.min(100, Number(pct) || 0)) * 2;
  const tickX = Math.max(2, Math.min(198, (Number(expectedPct) || 0) * 2));
  return (
    <svg className="yp-gauge-svg" viewBox="0 0 200 12" preserveAspectRatio="none" dir="ltr" aria-hidden="true">
      <rect className="yp-gauge-track" x="0" y="3" width="200" height="6" rx="3" />
      <rect className={`yp-gauge-fill ${cls}`} x="0" y="3" width={fillW} height="6" rx="3" />
      {showTick && expectedPct > 0 && expectedPct < 100 && (
        <line className="yp-gauge-tick" x1={tickX} y1="0" x2={tickX} y2="12" />
      )}
    </svg>
  );
}

/** Compact inline attainment bar for matrix cells */
function MiniBar({ pct = 0, cls = '' }) {
  const fillW = Math.max(0, Math.min(100, Number(pct) || 0)) * 0.72;
  return (
    <svg className="yp-mini-bar" viewBox="0 0 72 5" dir="ltr" aria-hidden="true">
      <rect className="yp-gauge-track" x="0" y="0" width="72" height="5" rx="2.5" />
      <rect className={`yp-gauge-fill ${cls}`} x="0" y="0" width={fillW} height="5" rx="2.5" />
    </svg>
  );
}

/** Inline 12-month Mini Sparkline for KPI Cards (gives instant visual pulse) */
function MiniSparkline({ values = [] }) {
  const nums = Array.from({ length: 12 }, (_, i) => Math.max(0, Number(values[i]) || 0));
  const max = Math.max(1, ...nums);
  const W = 96;
  const H = 28;
  const pts = nums.map((v, i) => [4 + (i * (W - 8)) / 11, H - 4 - (v / max) * (H - 8)]);
  const d = smoothPath(pts);
  const areaD = `${d} L ${(W - 4).toFixed(1)} ${(H - 2).toFixed(1)} L 4 ${(H - 2).toFixed(1)} Z`;
  return (
    <svg className="yp-spark" viewBox={`0 0 ${W} ${H}`} dir="ltr" aria-hidden="true">
      <path className="yp-spark__area" d={areaD} />
      <path className="yp-spark__line" d={d} />
    </svg>
  );
}

/** Crisp Radial Progress Ring for active/past KPI attainment */
function RadialRing({ pct = 0, cls = '' }) {
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  const r = 17;
  const c = 2 * Math.PI * r;
  const offset = c - (clamped / 100) * c;
  return (
    <svg className={`yp-ring ${cls}`} viewBox="0 0 42 42" dir="ltr" aria-hidden="true">
      <circle className="yp-ring__track" cx="21" cy="21" r={r} />
      <circle
        className="yp-ring__fill"
        cx="21"
        cy="21"
        r={r}
        strokeDasharray={c.toFixed(1)}
        strokeDashoffset={offset.toFixed(1)}
        transform="rotate(-90 21 21)"
      />
      <text className="yp-ring__text" x="21" y="24.5" textAnchor="middle">{clamped}%</text>
    </svg>
  );
}

/**
 * Executive Combined Bar + Smooth Bezier Curve SVG Chart with Live Hover Crosshair & Floating Tooltip:
 * - Blue (--ui-info): Actual / Prior year
 * - Gold (--ui-accent): Annual Plan Target
 * - Teal (--ui-teal): What-If Forecast Simulation (distinct from Green achieved!)
 */
function PlanChart({
  focusKey,
  mode,
  monthsTarget,
  monthsActual,
  monthsForecast,
  year,
  thisYear,
  curMonthIdx,
  selectedMonth,
  onSelectMonth,
  isAr
}) {
  const [hoverMonth, setHoverMonth] = useState(null);
  const W = 740;
  const H = 236;
  const padL = 44;
  const padR = 14;
  const padT = 24;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const step = plotW / 12;
  const baselineY = padT + plotH;

  const cumTarget = [];
  const cumActual = [];
  const cumForecast = [];
  let ct = 0;
  let ca = 0;
  let cf = 0;
  for (let i = 0; i < 12; i += 1) {
    ct += Number(monthsTarget[i]) || 0;
    ca += Number(monthsActual[i]) || 0;
    cf += Number(monthsForecast[i]) || 0;
    cumTarget.push(ct);
    cumActual.push(ca);
    cumForecast.push(cf);
  }

  const hasBlue = sum(monthsActual) > 0;
  const hasForecastDiff = monthsForecast.some((v, i) => Math.abs((Number(v) || 0) - (Number(monthsTarget[i]) || 0)) > 0);
  const maxMonthly = Math.max(1, ...monthsTarget, ...monthsActual, ...monthsForecast) * 1.08;
  const maxCum = Math.max(1, cumTarget[11] || 0, cumActual[11] || 0, cumForecast[11] || 0) * 1.06;
  const maxVal = mode === 'cumulative' ? maxCum : maxMonthly;

  const yOf = (v) => padT + plotH - (Math.max(0, Number(v) || 0) / maxVal) * plotH;
  const xCenter = (i) => padL + i * step + step / 2;
  const gridTicks = [0, 0.25, 0.5, 0.75, 1];

  const targetPts = (mode === 'cumulative' ? cumTarget : monthsTarget).map((v, i) => [xCenter(i), yOf(v)]);
  const forecastPts = (mode === 'cumulative' ? cumForecast : monthsForecast).map((v, i) => [xCenter(i), yOf(v)]);
  const actualPts = (mode === 'cumulative' ? cumActual : monthsActual).map((v, i) => [xCenter(i), yOf(v)]);

  const targetD = smoothPath(targetPts);
  const forecastD = smoothPath(forecastPts);
  const actualD = smoothPath(actualPts);
  const areaBaseD = hasForecastDiff ? forecastD : targetD;
  const areaPathD = `${areaBaseD} L ${xCenter(11).toFixed(1)} ${baselineY.toFixed(1)} L ${xCenter(0).toFixed(1)} ${baselineY.toFixed(1)} Z`;

  const activeIdx = hoverMonth !== null ? hoverMonth : selectedMonth;
  const activeCx = xCenter(activeIdx);
  const tipTarget = mode === 'cumulative' ? cumTarget[activeIdx] : (Number(monthsTarget[activeIdx]) || 0);
  const tipActual = mode === 'cumulative' ? cumActual[activeIdx] : (Number(monthsActual[activeIdx]) || 0);
  const tipForecast = mode === 'cumulative' ? cumForecast[activeIdx] : (Number(monthsForecast[activeIdx]) || 0);
  const tipW = 136;
  const tipLines = 1 + (hasBlue ? 1 : 0) + (hasForecastDiff ? 1 : 0);
  const tipH = 26 + tipLines * 15;
  const tipX = activeIdx >= 8 ? activeCx - tipW - 10 : activeCx + 10;
  const tipY = padT + 4;

  return (
    <div className="yp-chart-wrap" onMouseLeave={() => setHoverMonth(null)}>
      <svg
        className={`yp-chart-svg yp-chart-svg--${focusKey}`}
        viewBox={`0 0 ${W} ${H}`}
        dir="ltr"
        role="img"
        aria-label={isAr ? 'تحليل الأداء والمبيعات الشهري' : 'Monthly performance & sales chart'}
      >
        {year === thisYear && curMonthIdx >= 0 && curMonthIdx < 12 && (
          <rect
            className="yp-chart-now-band"
            x={padL + curMonthIdx * step + 2}
            y={padT}
            width={step - 4}
            height={plotH}
            rx="6"
          />
        )}

        {gridTicks.map((ratio) => {
          const y = padT + plotH * (1 - ratio);
          return (
            <g key={ratio}>
              <line className="yp-chart-grid" x1={padL} y1={y} x2={W - padR} y2={y} />
              <text className="yp-chart-axis-text" x={padL - 6} y={y + 4} textAnchor="end">
                {compactNum(Math.round(maxVal * ratio))}
              </text>
            </g>
          );
        })}

        {/* Live vertical Hover/Select Crosshair */}
        <line className="yp-chart-crosshair" x1={activeCx} y1={padT} x2={activeCx} y2={baselineY} />

        {mode === 'monthly' && (
          <g>
            {monthsTarget.map((tVal, i) => {
              const aVal = Number(monthsActual[i]) || 0;
              const fVal = Number(monthsForecast[i]) || 0;
              const cx = xCenter(i);
              const series = [];
              if (hasBlue) series.push({ key: 'actual', val: aVal, cls: 'yp-bar-actual' });
              series.push({ key: 'target', val: Number(tVal) || 0, cls: 'yp-bar-target' });
              if (hasForecastDiff) series.push({ key: 'forecast', val: fVal, cls: 'yp-bar-forecast' });

              const count = series.length;
              const gap = 3;
              const barW = count === 1 ? Math.min(24, step * 0.44) : count === 2 ? Math.min(16, step * 0.32) : Math.max(8, step * 0.23);
              const groupW = count * barW + (count - 1) * gap;
              const startX = cx - groupW / 2;
              const isAct = activeIdx === i;

              return (
                <g key={i} onMouseEnter={() => setHoverMonth(i)} onClick={() => onSelectMonth(i)}>
                  <rect
                    className={`yp-bar-hit ${isAct ? 'is-selected' : ''}`}
                    x={padL + i * step + 2}
                    y={padT}
                    width={step - 4}
                    height={plotH}
                    rx="6"
                  />
                  {series.map((s, idx) => {
                    const h = Math.max(0, baselineY - yOf(s.val));
                    return (
                      <rect
                        key={s.key}
                        className={s.cls}
                        x={startX + idx * (barW + gap)}
                        y={yOf(s.val)}
                        width={barW}
                        height={h}
                        rx="3.5"
                      />
                    );
                  })}
                </g>
              );
            })}
            <path className="yp-line-target" d={targetD} />
            {hasForecastDiff && <path className="yp-line-forecast" d={forecastD} />}
            {monthsTarget.map((tVal, i) => {
              const fVal = Number(monthsForecast[i]) || 0;
              const isAct = activeIdx === i;
              return (
                <g key={`dots-${i}`} onMouseEnter={() => setHoverMonth(i)} onClick={() => onSelectMonth(i)}>
                  <circle className="yp-dot-target" cx={xCenter(i)} cy={yOf(tVal)} r={isAct ? '4.8' : '3'} />
                  {hasForecastDiff && <circle className="yp-dot-forecast" cx={xCenter(i)} cy={yOf(fVal)} r={isAct ? '4.8' : '3'} />}
                </g>
              );
            })}
          </g>
        )}

        {mode === 'cumulative' && (
          <g>
            {monthsTarget.map((_, i) => (
              <rect
                key={i}
                className={`yp-bar-hit ${activeIdx === i ? 'is-selected' : ''}`}
                x={padL + i * step + 2}
                y={padT}
                width={step - 4}
                height={plotH}
                rx="6"
                onMouseEnter={() => setHoverMonth(i)}
                onClick={() => onSelectMonth(i)}
              />
            ))}
            <path className="yp-area-forecast" d={areaPathD} />
            <path className="yp-line-target" d={targetD} />
            {hasForecastDiff && <path className="yp-line-forecast" d={forecastD} />}
            {hasBlue && <path className="yp-line-actual" d={actualD} />}
            {cumTarget.map((v, i) => {
              const isAct = activeIdx === i;
              const isQuarterEnd = i === 2 || i === 5 || i === 8 || i === 11;
              const labelVal = hasForecastDiff ? cumForecast[i] : v;
              return (
                <g key={`cdots-${i}`} onMouseEnter={() => setHoverMonth(i)} onClick={() => onSelectMonth(i)}>
                  <circle className="yp-dot-target" cx={xCenter(i)} cy={yOf(v)} r={isAct ? '5.2' : '3.2'} />
                  {hasForecastDiff && <circle className="yp-dot-forecast" cx={xCenter(i)} cy={yOf(cumForecast[i])} r={isAct ? '5.2' : '3.2'} />}
                  {isQuarterEnd && labelVal > 0 && (
                    <text className="yp-curve-label" x={xCenter(i)} y={Math.max(12, yOf(labelVal) - 8)} textAnchor="middle">
                      {compactNum(labelVal)}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        )}

        {/* Floating Live SVG Tooltip Card (auto-flips near right edge) */}
        {hoverMonth !== null && (
          <g className="yp-tooltip" pointerEvents="none">
            <rect className="yp-tooltip__bg" x={tipX} y={tipY} width={tipW} height={tipH} rx="8" />
            <text className="yp-tooltip__title" x={tipX + 10} y={tipY + 16}>
              {isAr ? MONTHS_AR[activeIdx] : MONTHS_EN[activeIdx]} {year}
            </text>
            <text className="yp-tooltip__row yp-tooltip__row--target" x={tipX + 10} y={tipY + 32}>
              {isAr ? 'هدف:' : 'Tgt:'} {compactNum(tipTarget)}
            </text>
            {hasForecastDiff && (
              <text className="yp-tooltip__row yp-tooltip__row--forecast" x={tipX + 10} y={tipY + 47}>
                {isAr ? 'محاكي:' : 'Sim:'} {compactNum(tipForecast)}
              </text>
            )}
            {hasBlue && (
              <text className="yp-tooltip__row yp-tooltip__row--actual" x={tipX + 10} y={tipY + (hasForecastDiff ? 62 : 47)}>
                {isAr ? 'فعلي:' : 'Act:'} {compactNum(tipActual)}
              </text>
            )}
          </g>
        )}

        {MONTHS_EN.map((mEn, i) => (
          <text
            key={mEn}
            className={`yp-chart-axis-text ${year === thisYear && i === curMonthIdx ? 'is-now' : ''}`}
            x={xCenter(i)}
            y={H - 8}
            textAnchor="middle"
          >
            {isAr ? MONTHS_AR[i] : mEn}
          </text>
        ))}
      </svg>
    </div>
  );
}

/** Interactive Proportional Sales Funnel — supports True Linear & Enhanced Visual scaling, stage value, and drill-down */
function VisualFunnel({ stages = [], onPickStage, isAr }) {
  const [scaleMode, setScaleMode] = useState('linear'); // 'linear' | 'sqrt'
  const L = (ar, en) => (isAr ? ar : en);
  const maxVal = Math.max(1, ...stages.map((s) => Number(s.count) || 0));
  const topVal = Math.max(1, Number(stages[0]?.count) || 1);
  const trackW = 240;

  const formatPct = (count) => {
    if (!count) return '0%';
    const raw = (count / topVal) * 100;
    if (raw >= 99.95) return '100%';
    if (raw < 10) return `${Math.max(0.1, raw).toFixed(1)}%`;
    return `${Math.round(raw)}%`;
  };

  const widthFor = (count) => {
    if (!count) return 0;
    const ratio = Math.min(1, count / maxVal);
    const scaled = scaleMode === 'sqrt' ? Math.sqrt(ratio) : ratio;
    return Math.max(scaleMode === 'sqrt' ? 8 : 4, Math.round(scaled * trackW * 10) / 10);
  };

  return (
    <div className="yp-pfunnel" role="list" aria-label={L('قمع تحويل الصفقات النسبي', 'Proportional sales conversion funnel')}>
      <div className="yp-pfunnel__toolbar">
        <span className="yp-pfunnel__hint">
          {scaleMode === 'linear'
            ? L(`عرض حقيقي متناسب مع العدد (من ${num(topVal)})`, `True linear scale (of ${num(topVal)})`)
            : L('عرض مرئي جذري لإبراز المراحل الصغيرة', 'Sqrt scale to spotlight small stages')}
        </span>
        <div className="yp-seg yp-seg--xs" role="group" aria-label={L('مقياس القمع', 'Funnel scale')}>
          <button
            type="button"
            aria-pressed={scaleMode === 'linear'}
            className={`yp-seg__btn ${scaleMode === 'linear' ? 'is-active' : ''}`}
            onClick={() => setScaleMode('linear')}
          >
            {L('حقيقي', 'Linear')}
          </button>
          <button
            type="button"
            aria-pressed={scaleMode === 'sqrt'}
            className={`yp-seg__btn ${scaleMode === 'sqrt' ? 'is-active' : ''}`}
            onClick={() => setScaleMode('sqrt')}
          >
            {L('مرئي', 'Visual')}
          </button>
        </div>
      </div>

      {stages.map((st, idx) => {
        const count = Number(st.count) || 0;
        const isZero = count === 0;
        const barW = widthFor(count);
        const barX = (trackW - barW) / 2;
        const pctText = formatPct(count);
        const clickable = count > 0 && Boolean(st.leads?.length) && Boolean(onPickStage);
        const Tag = clickable ? 'button' : 'div';
        const prevCount = idx > 0 ? Number(stages[idx - 1]?.count) || 0 : 0;
        const isInverted = idx > 1 && prevCount > 0 && count > prevCount;

        return (
          <Tag
            key={st.id}
            type={clickable ? 'button' : undefined}
            role="listitem"
            className={`yp-pfunnel__row yp-pfunnel__row--${st.tone}${isZero ? ' is-zero' : ''}${clickable ? ' is-click' : ''}`}
            onClick={clickable ? () => onPickStage(st) : undefined}
            title={L(
              `${st.label}: ${num(count)} عميل (${pctText} من الإجمالي)`,
              `${st.label}: ${num(count)} leads (${pctText} of total)`
            )}
          >
            <span className="yp-pfunnel__meta">
              <span className="yp-pfunnel__dot" aria-hidden="true" />
              <span className="yp-pfunnel__title-stack">
                <span className="yp-pfunnel__title-line">
                  <span className="yp-pfunnel__label">{st.label}</span>
                  {st.prob && <span className="yp-pfunnel__prob yp-num">{st.prob}</span>}
                  {isInverted && (
                    <span className="yp-pfunnel__flag" title={L('أكبر من المرحلة السابقة', 'Larger than previous stage')}>
                      ▲
                    </span>
                  )}
                </span>
                {st.sub && <span className="yp-pfunnel__sub">{st.sub}</span>}
              </span>
            </span>

            <span className="yp-pfunnel__track" aria-hidden="true">
              <svg className="yp-pfunnel__svg" viewBox={`0 0 ${trackW} 24`} preserveAspectRatio="none">
                <line className="yp-pfunnel__axis" x1={trackW / 2} y1={0} x2={trackW / 2} y2={24} />
                {barW > 0 && (
                  <rect
                    className={`yp-pfunnel__fill yp-pfunnel__fill--${st.tone}`}
                    x={barX}
                    y={0}
                    width={barW}
                    height={24}
                  />
                )}
              </svg>
            </span>

            <span className="yp-pfunnel__nums">
              <strong className="yp-pfunnel__count yp-num">{num(count)}</strong>
              <span className="yp-pfunnel__pct yp-num">{pctText}</span>
              {clickable && <ChevronLeft className="yp-pfunnel__chev" size={14} aria-hidden="true" />}
            </span>
          </Tag>
        );
      })}

      <div className="yp-pfunnel__legend">
        <span>{L('اضغط على أي مرحلة لعرض عملائها', 'Click any stage to inspect its leads')}</span>
        <span className="yp-pfunnel__scale yp-num">0 — 50% — 100%</span>
      </div>
    </div>
  );
}

/** Executive Annual Plan & Live Forecast Suite — Balanced, Zero Scroll-Fatigue, Sub-View Architecture */
export default function YearPlan({ leads = [], members = [], onOpenLead, me, canManage = false, lang = 'ar', triggerToast }) {
  const isAr = lang !== 'en';
  const L = (ar, en) => (isAr ? ar : en);
  const { goals, ready, save } = useGoals();
  const [now] = useState(() => Date.now());
  const thisYear = Number(dayOf(now).slice(0, 4));
  const curMonthIdx = Number(dayOf(now).slice(5, 7)) - 1;

  // In December the plan worth writing is next year's
  const [year, setYear] = useState(() => (dayOf(now).slice(5, 7) === '12' ? thisYear + 1 : thisYear));
  const [draft, setDraft] = useState(null);
  const [totals, setTotals] = useState({});
  const [saving, setSaving] = useState(false);
  const [syncingGoals, setSyncingGoals] = useState(false);

  // Interactive UI controls
  const [subView, setSubView] = useState('overview'); // 'overview' | 'pipeline' | 'matrix'
  const [focusKey, setFocusKey] = useState('commission');
  const [chartMode, setChartMode] = useState('monthly'); // 'monthly' | 'cumulative'
  const [selectedMonth, setSelectedMonth] = useState(curMonthIdx);
  const [quarterFilter, setQuarterFilter] = useState('all'); // 'all' | 0 | 1 | 2 | 3
  const [sideFilter, setSideFilter] = useState('all'); // 'all' | 'buyer' | 'seller'
  const [drawerGroup, setDrawerGroup] = useState(null);
  const [simExtraDeals, setSimExtraDeals] = useState(1);
  const [cascadeOpen, setCascadeOpen] = useState(false);
  const [cascadeMode, setCascadeMode] = useState('equal'); // 'equal' | 'performance'
  const [cascading, setCascading] = useState(false);

  const actual = useMemo(() => yearActuals(leads, year, sideFilter), [leads, year, sideFilter]);
  const last = useMemo(() => yearActuals(leads, year - 1, sideFilter), [leads, year, sideFilter]);
  const plan = useMemo(() => goals.team?.plan?.[year] || {}, [goals, year]);
  const baselinePlan = useMemo(() => goals.team?.planBaseline?.[year] || {}, [goals, year]);
  const baseDiff = useMemo(() => baselineDiff(plan, baselinePlan), [plan, baselinePlan]);
  const prevPlan = goals.team?.plan?.[year - 1] || {};
  const hasPrevPlan = PLAN_KEYS.some((k) => sum(prevPlan[k.id]) > 0);

  const peopleMonthlyMap = useMemo(() => {
    const out = {};
    for (const k of PLAN_KEYS) {
      out[k.id] = k.id === 'viewings'
        ? 0
        : Object.values(goals.people || {}).reduce((a, p) => {
          if (sideFilter === 'buyer') return a + (p.buyer?.[k.id] || 0);
          if (sideFilter === 'seller') return a + (p.seller?.[k.id] || 0);
          return a + (p.buyer?.[k.id] || 0) + (p.seller?.[k.id] || 0);
        }, 0);
    }
    return out;
  }, [goals.people, sideFilter]);

  const shown = useMemo(() => PLAN_KEYS.filter((k) => draft || plan[k.id]), [draft, plan]);
  const activeCols = draft ? PLAN_KEYS : shown;

  const effectiveFocusKey = useMemo(() => {
    if (activeCols.some((k) => k.id === focusKey)) return focusKey;
    return activeCols[0]?.id || 'closed';
  }, [activeCols, focusKey]);

  const activeFocusMeta = PLAN_KEYS.find((k) => k.id === effectiveFocusKey) || PLAN_KEYS[0];

  const forecasts = useMemo(
    () => Object.fromEntries(PLAN_KEYS.map((k) => [k.id, yearForecast(plan[k.id] || [], actual[k.id] || [], year, now)])),
    [plan, actual, year, now]
  );

  const yoyMap = useMemo(
    () => Object.fromEntries(PLAN_KEYS.map((k) => [k.id, yearOverYear(actual[k.id] || [], last[k.id] || [], plan[k.id] || [], year, now)])),
    [actual, last, plan, year, now]
  );

  const remainingMap = useMemo(() => ({
    closed: Math.max(0, sum(plan.closed) - sum(actual.closed)),
    commission: Math.max(0, sum(plan.commission) - sum(actual.commission)),
    viewings: Math.max(0, sum(plan.viewings) - sum(actual.viewings))
  }), [plan, actual]);

  const pipeline = useMemo(
    () => pipelineCoverage(leads, remainingMap, sideFilter),
    [leads, remainingMap, sideFilter]
  );

  const teamRows = useMemo(
    () => teamPlanContribution(leads, members, year, plan, sideFilter),
    [leads, members, year, plan, sideFilter]
  );

  const focusQuarters = useMemo(
    () => quarterlyBreakdown(plan[effectiveFocusKey] || [], actual[effectiveFocusKey] || [], year, now),
    [plan, actual, effectiveFocusKey, year, now]
  );

  const diagnostics = useMemo(
    () => (draft ? [] : smartRiskAlerts({ plan, actual, peopleMonthly: peopleMonthlyMap, year, now })),
    [draft, plan, actual, peopleMonthlyMap, year, now]
  );

  const funnel = useMemo(() => {
    const src = draft ? totals : Object.fromEntries(PLAN_KEYS.map((k) => [k.id, sum(plan[k.id])]));
    return funnelCheck({
      closedTarget: Number(src.closed) || 0,
      viewingsTarget: Number(src.viewings) || 0,
      commissionTarget: Number(src.commission) || 0
    });
  }, [draft, totals, plan]);

  if (!ready) return null;

  const openDrill = (title, list) => setDrawerGroup({ title, groups: [{ leads: list || [] }] });

  const openKpiDrill = (k, monthIdx = null) => {
    const list = planLeadsFor(leads, year, k.id, monthIdx, sideFilter);
    const periodLabel = monthIdx === null
      ? String(year)
      : `${isAr ? MONTHS_AR[monthIdx] : MONTHS_EN[monthIdx]} ${year}`;
    openDrill(`${isAr ? k.ar : k.en} — ${periodLabel}`, list);
  };

  const switchYear = (y) => {
    setYear(y);
    setDraft(null);
    setQuarterFilter('all');
    setSelectedMonth(y === thisYear ? curMonthIdx : y < thisYear ? 11 : 0);
  };

  const toggleQuarterFilter = (q) => {
    setQuarterFilter((prev) => {
      const next = prev === q ? 'all' : q;
      if (next !== 'all') setSelectedMonth(next * 3);
      return next;
    });
  };

  const edit = () => {
    setDraft(Object.fromEntries(PLAN_KEYS.map((k) => [k.id, [...(plan[k.id] || Array(12).fill(0))]])));
    setTotals(Object.fromEntries(PLAN_KEYS.map((k) => [k.id, sum(plan[k.id]) || ''])));
  };

  const resetDraft = () => {
    edit();
    triggerToast?.(L('تمت استعادة القيم المحفوظة', 'Draft reset to saved values'), 'info');
  };

  const copyPrevPlan = () => {
    if (!hasPrevPlan) return;
    const nextDraft = Object.fromEntries(PLAN_KEYS.map((k) => [k.id, [...(prevPlan[k.id] || Array(12).fill(0))]]));
    setDraft(nextDraft);
    setTotals(Object.fromEntries(PLAN_KEYS.map((k) => [k.id, sum(nextDraft[k.id]) || ''])));
    triggerToast?.(L(`تم نسخ خطة ${year - 1} للتعديل`, `Copied ${year - 1} plan into draft`), 'info');
  };

  const spread = (id, mode) => {
    let weights = null;
    if (mode === 'seasonal') weights = SEASONAL_WEIGHTS;
    else if (mode === 'ramp') weights = RAMP_WEIGHTS;
    else if (mode === 'last' && sum(last[id]) >= 12) weights = last[id];
    setDraft((d) => ({ ...d, [id]: splitYear(totals[id], weights) }));
  };

  const scaleTarget = (id, factor) => {
    const cur = Number(totals[id]) || sum(draft?.[id]) || 0;
    if (!cur) return;
    const scaled = Math.round(cur * factor);
    setTotals((t) => ({ ...t, [id]: String(scaled) }));
    setDraft((d) => ({ ...d, [id]: splitYear(scaled, sum(d[id]) > 0 ? d[id] : null) }));
  };

  const applyCatchUpRebalance = (id) => {
    const nextMonths = rebalanceRemaining(draft[id], actual[id], year, now);
    setDraft((d) => ({ ...d, [id]: nextMonths }));
    setTotals((t) => ({ ...t, [id]: String(sum(nextMonths)) }));
    triggerToast?.(L('تم توزيع العجز تلقائياً على الشهور المتبقية', 'Deficit redistributed across remaining months'), 'info');
  };

  const syncTotalToMonths = (id) => {
    const mSum = sum(draft?.[id]);
    setTotals((t) => ({ ...t, [id]: mSum ? String(mSum) : '' }));
  };

  const syncMonthToGoals = async () => {
    if (!canManage || year !== thisYear || curMonthIdx < 0 || curMonthIdx > 11) return;
    const monthClosed = Number(plan.closed?.[curMonthIdx]) || 0;
    const monthComm = Number(plan.commission?.[curMonthIdx]) || 0;
    const monthViewings = Number(plan.viewings?.[curMonthIdx]) || 0;
    if (!monthClosed && !monthComm && !monthViewings) {
      return triggerToast?.(L('لا توجد أرقام في خطة الشهر الحالي للمزامنة', 'No targets in current month to sync'), 'info');
    }
    setSyncingGoals(true);
    const prevBuyer = goals.team?.buyer || {};
    const nextBuyer = {
      ...prevBuyer,
      ...(monthClosed ? { closed: monthClosed } : {}),
      ...(monthComm ? { commission: monthComm } : {}),
      ...(monthViewings ? { viewings: monthViewings } : {})
    };
    const next = normalizeGoals({ ...goals, team: { ...goals.team, buyer: nextBuyer } });
    const ok = await save(next, me?.uid);
    setSyncingGoals(false);
    triggerToast?.(
      ok
        ? L(`تمت مزامنة مستهدف ${MONTHS_AR[curMonthIdx]} مع «أهداف الشهر» ولوحة التحكم`, `Synced ${MONTHS_EN[curMonthIdx]} targets to Monthly Goals`)
        : L('تعذّرت المزامنة. جرّب مرة أخرى.', 'Sync failed'),
      ok ? 'success' : 'error'
    );
  };

  const exportCsv = () => {
    const csv = buildPlanCsv(plan, actual, year, lang);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `1line-year-plan-${year}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    triggerToast?.(L(`تم تصدير خطة ${year} بصيغة CSV`, `Exported ${year} plan CSV`), 'success');
  };

  const submit = async () => {
    const months = {};
    for (const k of PLAN_KEYS) {
      const total = Number(totals[k.id]) || 0;
      months[k.id] = total && !sum(draft[k.id]) ? splitYear(total) : draft[k.id];
      if (total && sum(months[k.id]) !== total) {
        return triggerToast?.(
          L(`${k.ar}: مجموع الشهور (${num(sum(months[k.id]))}) لا يساوي مستهدف السنة (${num(total)})`, `${k.en}: months do not add up to the year`),
          'error'
        );
      }
    }
    setSaving(true);
    const existingBaselines = goals.team?.planBaseline || {};
    const nextBaselines = baseDiff.hasBaseline ? existingBaselines : { ...existingBaselines, [year]: months };
    const next = normalizeGoals({
      ...goals,
      team: {
        ...goals.team,
        plan: { ...(goals.team?.plan || {}), [year]: months },
        planBaseline: nextBaselines
      }
    });
    const ok = await save(next, me?.uid);
    setSaving(false);
    triggerToast?.(
      ok ? L(`تم حفظ خطة ${year} بنجاح`, `${year} plan saved`) : L('تعذّر حفظ الخطة. حدّث الصفحة وجرّب مرة أخرى.', 'Not saved'),
      ok ? 'success' : 'error'
    );
    if (ok) setDraft(null);
  };

  /** Explicitly lock the current saved plan as the new original baseline snapshot */
  const lockBaseline = async () => {
    if (!canManage || !shown.length) return;
    setSaving(true);
    const next = normalizeGoals({
      ...goals,
      team: {
        ...goals.team,
        planBaseline: { ...(goals.team?.planBaseline || {}), [year]: plan }
      }
    });
    const ok = await save(next, me?.uid);
    setSaving(false);
    triggerToast?.(
      ok ? L(`تم تثبيت خطة ${year} كمرجع أصلي (Baseline)`, `Locked ${year} plan as baseline`) : L('تعذّر تثبيت المرجع', 'Failed to lock baseline'),
      ok ? 'success' : 'error'
    );
  };

  const cascadeMonthIdx = year === thisYear && curMonthIdx >= 0 && curMonthIdx < 12 ? curMonthIdx : 0;
  // plain values: these sit below the «not ready» return, where a hook would break the next render
  const cascadeMonthTargets = {
    closed: year === thisYear ? (Number(plan.closed?.[cascadeMonthIdx]) || 0) : Math.ceil(sum(plan.closed) / 12),
    commission: year === thisYear ? (Number(plan.commission?.[cascadeMonthIdx]) || 0) : Math.ceil(sum(plan.commission) / 12),
    viewings: year === thisYear ? (Number(plan.viewings?.[cascadeMonthIdx]) || 0) : Math.ceil(sum(plan.viewings) / 12)
  };

  const quotaPreview = cascadeQuotas({ monthTargets: cascadeMonthTargets, members, teamRows, mode: cascadeMode });

  const applyQuotaCascade = async () => {
    if (!canManage || !quotaPreview.length) return;
    setCascading(true);
    const nextPeople = { ...(goals.people || {}) };
    for (const row of quotaPreview) {
      const prev = nextPeople[row.uid] || {};
      const prevBuyer = prev.buyer || {};
      nextPeople[row.uid] = {
        ...prev,
        buyer: {
          ...prevBuyer,
          ...(row.closed > 0 ? { closed: row.closed } : {}),
          ...(row.commission > 0 ? { commission: row.commission } : {}),
          ...(row.viewings > 0 ? { viewings: row.viewings } : {})
        }
      };
    }
    const next = normalizeGoals({ ...goals, people: nextPeople });
    const ok = await save(next, me?.uid);
    setCascading(false);
    if (ok) setCascadeOpen(false);
    triggerToast?.(
      ok
        ? L(`تم توزيع واعتماد حصص ${quotaPreview.length} مستشارين في «أهداف الفريق»`, `Cascaded quotas to ${quotaPreview.length} advisors`)
        : L('تعذّر حفظ الحصص. جرّب مرة أخرى.', 'Failed to save quotas'),
      ok ? 'success' : 'error'
    );
  };

  const isFutureYear = year > thisYear;
  const activeAdvisors = Math.max(1, (members || []).filter((m) => m && !m.disabled).length);
  const avgDealComm = funnel.impliedAvgCommission || 50000;
  const extraAnnualDeals = simExtraDeals * 12;
  const extraAnnualComm = extraAnnualDeals * avgDealComm;
  const baseAnnualComm = sum(plan.commission);
  const simBoostPct = baseAnnualComm > 0 ? Math.round((extraAnnualComm / baseAnnualComm) * 100) : 0;

  const applySimToDraft = () => {
    if (!canManage || simExtraDeals <= 0) return;
    const nextClosedTotal = sum(plan.closed) + extraAnnualDeals;
    const nextCommTotal = baseAnnualComm + extraAnnualComm;
    const nextViewingsTotal = sum(plan.viewings) + extraAnnualDeals * 4;
    const nextDraft = {
      closed: splitYear(nextClosedTotal, sum(plan.closed) > 0 ? plan.closed : null),
      commission: splitYear(nextCommTotal, baseAnnualComm > 0 ? plan.commission : null),
      viewings: splitYear(nextViewingsTotal, sum(plan.viewings) > 0 ? plan.viewings : null)
    };
    setDraft(nextDraft);
    setTotals({
      closed: String(nextClosedTotal),
      commission: String(nextCommTotal),
      viewings: String(nextViewingsTotal)
    });
    triggerToast?.(L(`تم تطبيق سيناريو +${simExtraDeals} صفقة/شهر على مسودة التعديل — راجع واحفظ`, `Applied +${simExtraDeals} deal/mo scenario to draft`), 'info');
  };

  const focusMonthsTarget = plan[effectiveFocusKey] || Array(12).fill(0);
  const focusMonthsActual = actual[effectiveFocusKey] || Array(12).fill(0);
  const focusMonthsPrev = last[effectiveFocusKey] || Array(12).fill(0);
  const chartBlueSeries = isFutureYear ? focusMonthsPrev : focusMonthsActual;
  const monthlySimDelta = effectiveFocusKey === 'closed'
    ? simExtraDeals
    : effectiveFocusKey === 'commission'
      ? simExtraDeals * avgDealComm
      : simExtraDeals * 4;
  const chartForecastSeries = focusMonthsTarget.map((t, i) => {
    const base = !isFutureYear && year === thisYear && i < curMonthIdx
      ? Number(focusMonthsActual[i]) || 0
      : (Number(t) || 0) + monthlySimDelta;
    return Math.max(0, Math.round(base));
  });

  const inspectedTarget = Number(focusMonthsTarget[selectedMonth]) || 0;
  const inspectedActual = Number(focusMonthsActual[selectedMonth]) || 0;
  const inspectedPrev = Number(focusMonthsPrev[selectedMonth]) || 0;
  const visibleQuarters = quarterFilter === 'all' ? [0, 1, 2, 3] : [Number(quarterFilter)];
  const unitSuffix = effectiveFocusKey === 'commission' ? L(' ج.م', ' EGP') : '';

  return (
    <section className="yp-shell" aria-label={L('خطة السنة', 'Year plan')}>
      {/* Print-only Executive Brief Header */}
      <div className="yp-print-head">
        <h2>{L(`1Line — التقرير التنفيذي لخطة سنة ${year}`, `1Line — ${year} Executive Annual Plan Brief`)}</h2>
        <span>{dayOf(now)}</span>
      </div>

      {/* ── Clean Borderless Single-Row Toolbar ── */}
      <header className="yp-toolbar">
        <div className="yp-toolbar__start">
          <span className="yp-toolbar__brand">
            <CalendarRange size={19} aria-hidden="true" />
            <h3>{L(`خطة سنة ${year}`, `${year} Plan`)}</h3>
          </span>
          {draft && <Badge tone="warning">{L('تعديلات غير محفوظة', 'Unsaved')}</Badge>}
          {!draft && baseDiff.hasChanges && (
            <Badge tone="info">{L('معدّلة عن الأصل', 'Revised vs baseline')}</Badge>
          )}
          <select
            className="yp-select-pill"
            aria-label={L('السنة', 'Year')}
            value={year}
            onChange={(e) => switchYear(Number(e.target.value))}
          >
            {[thisYear - 1, thisYear, thisYear + 1].map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
          {!draft && (
            <select
              className="yp-select-pill"
              aria-label={L('القطاع', 'Side')}
              value={sideFilter}
              onChange={(e) => setSideFilter(e.target.value)}
            >
              <option value="all">{L('كل القطاعات', 'All sides')}</option>
              <option value="buyer">{L('عملاء الشراء', 'Buyers')}</option>
              <option value="seller">{L('عروض الملاك', 'Sellers')}</option>
            </select>
          )}
        </div>

        <div className="yp-toolbar__end">
          {!draft && shown.length > 0 && (
            <div className="yp-seg" role="tablist" aria-label={L('عرض الخطة', 'Plan view')}>
              <button
                type="button"
                role="tab"
                aria-selected={subView === 'overview'}
                className={`yp-seg__btn ${subView === 'overview' ? 'is-active' : ''}`}
                onClick={() => setSubView('overview')}
              >
                <BarChart3 size={14} aria-hidden="true" />
                <span>{L('التحليل', 'Analytics')}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={subView === 'pipeline'}
                className={`yp-seg__btn ${subView === 'pipeline' ? 'is-active' : ''}`}
                onClick={() => setSubView('pipeline')}
              >
                <Users size={14} aria-hidden="true" />
                <span>{L('المسار والفريق', 'Pipeline & Team')}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={subView === 'matrix'}
                className={`yp-seg__btn ${subView === 'matrix' ? 'is-active' : ''}`}
                onClick={() => setSubView('matrix')}
              >
                <Table2 size={14} aria-hidden="true" />
                <span>{L('الجدول الشهري', 'Monthly Table')}</span>
              </button>
            </div>
          )}

          {!draft && shown.length > 0 && canManage && year === thisYear && (
            <Button
              size="sm"
              variant="secondary"
              icon={<Link2 size={14} aria-hidden="true" />}
              disabled={syncingGoals}
              onClick={syncMonthToGoals}
            >
              {syncingGoals ? L('جاري المزامنة…', 'Syncing…') : L(`مزامنة ${MONTHS_AR[curMonthIdx]}`, `Sync ${MONTHS_EN[curMonthIdx]}`)}
            </Button>
          )}
          {!draft && shown.length > 0 && (
            <>
              <Button size="sm" variant="secondary" icon={<Download size={14} aria-hidden="true" />} onClick={exportCsv}>
                {L('CSV', 'CSV')}
              </Button>
              <Button size="sm" variant="ghost" icon={<Printer size={14} aria-hidden="true" />} onClick={() => window.print()}>
                {L('PDF', 'PDF')}
              </Button>
            </>
          )}
          {canManage && !draft && (
            <Button size="sm" variant="primary" icon={<Pencil size={14} aria-hidden="true" />} onClick={edit}>
              {shown.length ? L('تعديل الخطة', 'Edit') : L('إعداد الخطة', 'Create')}
            </Button>
          )}
          {draft && (
            <>
              {hasPrevPlan && (
                <Button size="sm" variant="ghost" icon={<Copy size={14} aria-hidden="true" />} onClick={copyPrevPlan}>
                  {L(`نسخ ${year - 1}`, `Copy ${year - 1}`)}
                </Button>
              )}
              {baseDiff.hasChanges && (
                <Button size="sm" variant="ghost" icon={<BookmarkCheck size={14} aria-hidden="true" />} disabled={saving} onClick={lockBaseline}>
                  {L('تثبيت كأصل', 'Lock baseline')}
                </Button>
              )}
              <Button size="sm" variant="ghost" icon={<RotateCcw size={14} aria-hidden="true" />} onClick={resetDraft}>
                {L('استعادة', 'Reset')}
              </Button>
              <Button size="sm" variant="ghost" disabled={saving} onClick={() => setDraft(null)}>
                {L('إلغاء', 'Cancel')}
              </Button>
              <Button size="sm" variant="primary" icon={<Check size={14} aria-hidden="true" />} disabled={saving} onClick={submit}>
                {saving ? L('جاري الحفظ…', 'Saving…') : L('حفظ الخطة', 'Save')}
              </Button>
            </>
          )}
        </div>
      </header>

      {/* ── Empty State ── */}
      {!draft && !shown.length && (
        <div className="yp-empty">
          <div className="yp-empty__icon" aria-hidden="true">
            <Target size={28} />
          </div>
          <h4>{L(`لا توجد خطة مسجلة لسنة ${year} حتى الآن`, `No annual plan for ${year} yet`)}</h4>
          <p>{L('حدد مستهدفات الصفقات والعمولات والمعاينات ووزّعها موسمياً أو تصاعدياً لتفعيل التنبؤ التلقائي ومؤشرات الإيقاع اليومي وتغطية مسار الصفقات.', 'Set annual deals, commission, and viewing targets to unlock live pacing, forecasts, and pipeline coverage.')}</p>
          {canManage && (
            <Button variant="primary" icon={<Pencil size={15} aria-hidden="true" />} onClick={edit}>
              {L(`ابدأ خطة ${year}`, `Build ${year} plan`)}
            </Button>
          )}
        </div>
      )}

      {/* ── Edit Mode ── */}
      {draft && (
        <>
          <div className="yp-edit-grid">
            {PLAN_KEYS.map((k) => {
              const targetVal = Number(totals[k.id]) || 0;
              const monthsSum = sum(draft[k.id]);
              const diff = monthsSum - targetVal;
              const matched = targetVal === monthsSum;
              const prevYearSum = sum(last[k.id]);
              return (
                <div key={k.id} className={`yp-edit-card yp-edit-card--${k.id}`}>
                  <div className="yp-kpi-card__top">
                    <span className="yp-kpi-card__title-group">
                      <span className="yp-kpi-card__icon">{kpiIcon(k.id)}</span>
                      <span className="yp-kpi-card__label">{isAr ? k.ar : k.en}</span>
                    </span>
                    {prevYearSum > 0 && (
                      <span className="yp-edit-hint">{L(`فعلي ${year - 1}: ${num(prevYearSum)}`, `${year - 1}: ${num(prevYearSum)}`)}</span>
                    )}
                  </div>
                  <label className="yp-edit-card__field">
                    {L('مستهدف السنة بالكامل', 'Annual target')}
                    <input
                      inputMode="numeric"
                      placeholder="0"
                      value={totals[k.id]}
                      onChange={(e) => setTotals((t) => ({ ...t, [k.id]: e.target.value.replace(/\D/g, '') }))}
                    />
                  </label>
                  <div className="yp-actions">
                    <Button size="sm" variant="secondary" onClick={() => spread(k.id, 'equal')}>{L('بالتساوي', 'Equal')}</Button>
                    <Button size="sm" variant="ghost" onClick={() => spread(k.id, 'seasonal')}>{L('موسمي', 'Seasonal')}</Button>
                    <Button size="sm" variant="ghost" onClick={() => spread(k.id, 'ramp')}>{L('تصاعدي', 'Ramp')}</Button>
                    {prevYearSum >= 12 && (
                      <Button size="sm" variant="ghost" onClick={() => spread(k.id, 'last')}>{L(`زي ${year - 1}`, `Like ${year - 1}`)}</Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => scaleTarget(k.id, 1.1)}>+10%</Button>
                    <Button size="sm" variant="ghost" onClick={() => scaleTarget(k.id, 1.2)}>+20%</Button>
                    {year === thisYear && curMonthIdx > 0 && (
                      <Button size="sm" variant="ghost" icon={<RefreshCw size={13} aria-hidden="true" />} onClick={() => applyCatchUpRebalance(k.id)}>
                        {L('توزيع العجز على المتبقي', 'Rebalance')}
                      </Button>
                    )}
                  </div>
                  <div className="yp-reconcile">
                    <span className="ar-small">{L(`مجموع الشهور: ${num(monthsSum)}`, `Months sum: ${num(monthsSum)}`)}</span>
                    {targetVal > 0 && (
                      <span className={`yp-reconcile__diff ${matched ? 'is-ok' : 'is-bad'}`}>
                        {matched
                          ? L('مطابق ✓', 'Matched ✓')
                          : diff > 0
                            ? L(`زيادة ${num(diff)}`, `+${num(diff)} over`)
                            : L(`ناقص ${num(Math.abs(diff))}`, `${num(Math.abs(diff))} short`)}
                      </span>
                    )}
                  </div>
                  {!matched && monthsSum > 0 && (
                    <Button size="xs" variant="ghost" onClick={() => syncTotalToMonths(k.id)}>
                      {L(`اضبط السنوي إلى ${num(monthsSum)}`, `Set year to ${num(monthsSum)}`)}
                    </Button>
                  )}
                </div>
              );
            })}
          </div>

          {(funnel.neededLeads > 0 || funnel.warnings.length > 0) && (
            <div className="yp-funnel" role="region" aria-label={L('فحص منطق الخطة', 'Funnel math check')}>
              <div className="yp-funnel__row">
                <Sparkles size={16} aria-hidden="true" />
                <span>
                  {L(
                    `قمع التحويل التقديري: تحتاج ~${num(funnel.neededLeads)} عميل جديد في السنة (~${num(funnel.neededLeadsPerMonth)}/شهر) لتحقيق ${num(totals.viewings || funnel.recommendedViewings)} معاينة.`,
                    `Estimated funnel: ~${num(funnel.neededLeads)} new leads/year (~${num(funnel.neededLeadsPerMonth)}/mo).`
                  )}
                </span>
                {funnel.impliedAvgCommission > 0 && (
                  <Badge tone="info">{L(`متوسط عمولة الصفقة: ${num(funnel.impliedAvgCommission)} ج.م`, `Avg comm/deal: ${num(funnel.impliedAvgCommission)}`)}</Badge>
                )}
              </div>
              {funnel.warnings.map((w) => (
                <p key={w.id} className="yp-funnel__warn">
                  <AlertTriangle size={14} aria-hidden="true" />
                  <span>{isAr ? w.ar : w.en}</span>
                </p>
              ))}
            </div>
          )}
        </>
      )}

      {/* ── View Mode: Next Best Action + 3 Crisp KPI Cards with Sparklines & Radial Rings ── */}
      {!draft && shown.length > 0 && (() => {
        const closingLeads = pipeline.leads.filter((l) => l.status === 'closing');
        const negotiatingLeads = pipeline.leads.filter((l) => l.status === 'negotiating');
        const nba = closingLeads.length > 0
          ? {
            tone: 'success',
            text: L(
              `أقرب طريق للإنجاز الآن: لديك ${num(closingLeads.length)} صفقات في مرحلة الإغلاق بعمولة مرجّحة في المسار ${num(pipeline.weightedCommission)} ج.م — تابعها فوراً.`,
              `Fastest win right now: ${num(closingLeads.length)} deals in Closing stage (${num(pipeline.weightedCommission)} EGP weighted pipeline).`
            ),
            cta: L(`متابعة الإغلاق (${closingLeads.length})`, `Open closing (${closingLeads.length})`),
            onClick: () => openDrill(L('صفقات في مرحلة الإغلاق (80%)', 'Closing-stage deals'), closingLeads)
          }
          : negotiatingLeads.length > 0
            ? {
              tone: 'info',
              text: L(
                `فرصة تسريع الإنجاز: لديك ${num(negotiatingLeads.length)} صفقات في مرحلة التفاوض — تحويل نصفها يقرّبك مباشرة من مستهدف الشهر.`,
                `Momentum opportunity: ${num(negotiatingLeads.length)} deals in Negotiation stage ready to push forward.`
              ),
              cta: L(`عرض التفاوض (${negotiatingLeads.length})`, `Open negotiating (${negotiatingLeads.length})`),
              onClick: () => openDrill(L('صفقات في مرحلة التفاوض (50%)', 'Negotiating deals'), negotiatingLeads)
            }
            : funnel.neededLeadsPerMonth > 0
              ? {
                tone: 'accent',
                text: L(
                  `خارطة انطلاق ${year}: لتحقيق ${num(sum(plan.commission) || sum(plan.closed))} تحتاج ~${num(funnel.neededLeadsPerMonth)} عميل جديد/شهر و${num(Math.ceil((sum(plan.closed) || 0) / 12))} صفقة/شهر.`,
                  `${year} Launchpad: hit targets with ~${num(funnel.neededLeadsPerMonth)} new leads/mo and ${num(Math.ceil((sum(plan.closed) || 0) / 12))} deals/mo.`
                ),
                cta: null,
                onClick: null
              }
              : null;

        return (
        <>
          {nba && (
            <div className={`yp-nba yp-nba--${nba.tone}`} role="region" aria-label={L('أولوية الإنجاز الآن', 'Next best action')}>
              <span className="yp-nba__body">
                <Zap size={16} aria-hidden="true" />
                <span>{nba.text}</span>
              </span>
              {nba.cta && (
                <Button size="xs" variant="secondary" onClick={nba.onClick}>
                  {nba.cta}
                </Button>
              )}
            </div>
          )}

          <div className="yp-kpi-grid">
            {shown.map((k) => {
              const fc = forecasts[k.id];
              const yoy = yoyMap[k.id];
              const p = planProgress(plan[k.id], actual[k.id], year, now);
              const meta = statusMeta(fc.status, L);
              const expectedPct = fc.target > 0 ? Math.round((fc.expectedYtd / fc.target) * 100) : 0;
              const curPace = year === thisYear && curMonthIdx >= 0 && curMonthIdx < 12
                ? monthPace(plan[k.id][curMonthIdx], actual[k.id][curMonthIdx], year, curMonthIdx, now)
                : null;
              const selected = effectiveFocusKey === k.id;
              const weeklyTarget = fc.target > 0 ? Math.max(1, Math.round(fc.target / 52)) : 0;
              const perAdvisor = fc.target > 0 && activeAdvisors > 1 ? Math.ceil(fc.target / activeAdvisors) : 0;
              const convRate = k.id === 'viewings' && sum(plan.closed) > 0 && fc.target > 0
                ? Math.round((sum(plan.closed) / fc.target) * 100)
                : 0;
              const sparkValues = isFutureYear ? (plan[k.id] || []) : (sum(actual[k.id]) > 0 ? actual[k.id] : plan[k.id]);

              return (
                <div
                  key={k.id}
                  role="button"
                  tabIndex={0}
                  className={`yp-kpi-card yp-kpi-card--${k.id} ${selected ? 'is-selected' : ''}`}
                  aria-pressed={selected}
                  onClick={() => setFocusKey(k.id)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setFocusKey(k.id); } }}
                >
                  <div className="yp-kpi-card__top">
                    <span className="yp-kpi-card__title-group">
                      <span className="yp-kpi-card__icon">{kpiIcon(k.id)}</span>
                      <span className="yp-kpi-card__label">{isAr ? k.ar : k.en}</span>
                    </span>
                    <span className="yp-kpi-card__top-end">
                      {selected && (
                        <span className="yp-active-cue">
                          <i className="yp-active-cue__dot" aria-hidden="true" />
                          {L('معروض', 'Active')}
                        </span>
                      )}
                      {!isFutureYear && <Badge tone={meta.tone}>{meta.label}</Badge>}
                    </span>
                  </div>

                  {isFutureYear ? (
                    <>
                      <div className="yp-kpi-card__hero-row">
                        <span className="yp-kpi-card__hero-num">
                          <RollingText className="yp-num" text={num(fc.target)} />
                        </span>
                        <MiniSparkline values={sparkValues} />
                      </div>
                      <div className="yp-kpi-pills">
                        <span className="yp-kpi-pill yp-kpi-pill--tone">
                          <span className="yp-num">{num(p.perMonth)}</span>/{L('شهر', 'mo')}
                        </span>
                        {k.id === 'closed' && (
                          <span className="yp-kpi-pill yp-kpi-pill--tone">
                            {L('المطلوب أسبوعياً:', 'Weekly:')} <span className="yp-num">{num(weeklyTarget)}</span>
                          </span>
                        )}
                        {k.id === 'commission' && perAdvisor > 0 && (
                          <span className="yp-kpi-pill yp-kpi-pill--tone">
                            {L('حصة المستشار:', 'Per advisor:')} <span className="yp-num">{compactNum(perAdvisor)}</span>
                          </span>
                        )}
                        {k.id === 'viewings' && convRate > 0 && (
                          <span className="yp-kpi-pill yp-kpi-pill--tone">
                            {L('تحويل:', 'Conv:')} <span className="yp-num">{convRate}%</span>
                          </span>
                        )}
                        {yoy.planVsPrevPct !== null && (
                          <span className={`yp-kpi-trend ${yoy.planVsPrevPct >= 0 ? 'is-good' : 'is-bad'}`}>
                            <TrendingUp size={13} aria-hidden="true" />
                            <span className="yp-num">{yoy.planVsPrevPct >= 0 ? `+${yoy.planVsPrevPct}%` : `${yoy.planVsPrevPct}%`}</span>
                          </span>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="yp-kpi-card__figures">
                        <div>
                          <button
                            type="button"
                            className="yp-drill-btn yp-kpi-card__done"
                            title={L('عرض العملاء المساهمين في هذا الرقم', 'View underlying clients')}
                            onClick={(e) => { e.stopPropagation(); openKpiDrill(k, null); }}
                          >
                            <RollingText className="yp-num" text={num(fc.done)} />
                          </button>
                          <span className="yp-kpi-card__target"> / <span className="yp-num">{num(fc.target)}</span></span>
                        </div>
                        <RadialRing pct={fc.pct} cls={meta.cls} />
                      </div>

                      <GaugeBar pct={fc.pct} expectedPct={expectedPct} cls={meta.cls} showTick={year === thisYear} />

                      <div className="yp-kpi-pills">
                        <span className="yp-kpi-pill yp-kpi-pill--tone">
                          {L('المتوقع:', 'Forecast:')} <b className="yp-num">{compactNum(fc.projectedTotal)} ({fc.projectedPct}%)</b>
                        </span>
                        <span className="yp-kpi-pill">
                          {p.monthsLeft > 0 ? <><b className="yp-num">{num(p.perMonth)}</b>/{L('شهر', 'mo')}</> : L('مكتمل', 'Done')}
                        </span>
                        {curPace && curPace.dailyNeeded > 0 && (
                          <span className="yp-kpi-pill">
                            <b className="yp-num">{num(curPace.dailyNeeded)}</b>/{L('يوم', 'day')}
                          </span>
                        )}
                        {yoy.yoyPct !== null && (
                          <span className={`yp-kpi-trend ${yoy.yoyPct >= 0 ? 'is-good' : 'is-bad'}`}>
                            <TrendingUp size={13} aria-hidden="true" />
                            <span className="yp-num">{yoy.yoyPct >= 0 ? `+${yoy.yoyPct}%` : `${yoy.yoyPct}%`}</span>
                          </span>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>

          {/* ── SUB-VIEW 1: ANALYTICS & FORECAST (Balanced 2-Column Above-the-Fold) ── */}
          {subView === 'overview' && (
            <>
              <div className="yp-analytics-grid">
                {/* RIGHT COLUMN (RTL First): Quarterly Scorecard + Docked Month Inspector for Equal Height */}
                <div className="yp-panel yp-panel--stretch">
                  <div className="yp-q-header">
                    <h4 className="yp-panel__title">{L('بطاقة الأرباع (Q1–Q4)', 'Quarterly Scorecard')}</h4>
                    <p className="yp-q-sub">{L(`توزيع ${activeFocusMeta.ar} ربع السنوي`, `${activeFocusMeta.en} quarterly distribution`)}</p>
                  </div>
                  <div className="yp-q-list">
                    {focusQuarters.map((q) => {
                      const qMeta = quarterStatusMeta(q.status, L);
                      const isCurQ = year === thisYear && Math.floor(curMonthIdx / 3) === q.q;
                      const isFiltered = quarterFilter === q.q;
                      const displayVal = isFutureYear ? `${num(q.target)}${unitSuffix}` : `${num(q.actual)} / ${num(q.target)}`;
                      const displayPct = isFutureYear ? q.shareOfYear : q.pct;
                      return (
                        <button
                          key={q.code}
                          type="button"
                          className={`yp-q-card ${isCurQ ? 'is-current' : ''} ${isFiltered ? 'is-filtered' : ''}`}
                          aria-pressed={isFiltered}
                          onClick={() => { toggleQuarterFilter(q.q); setSubView('matrix'); }}
                          title={L('اضغط لعرض شهور هذا الربع في الجدول', 'Click to filter table to this quarter')}
                        >
                          <div className="yp-q-card__head">
                            <div className="yp-q-card__info">
                              <span className="yp-q-card__code">{isAr ? QUARTERS_AR[q.q] : QUARTERS_EN[q.q]}</span>
                              <strong className="yp-q-card__amount yp-num">{displayVal}</strong>
                            </div>
                            <span className="yp-q-card__pct yp-num">{displayPct}%</span>
                          </div>
                          <GaugeBar pct={displayPct} cls={isFutureYear ? 'is-navy' : qMeta.cls} />
                        </button>
                      );
                    })}
                  </div>

                  {/* Docked Month Inspector balances column height cleanly */}
                  <div className="yp-inspector yp-inspector--docked">
                    <span className="yp-inspector__title">
                      {isAr ? MONTHS_AR[selectedMonth] : MONTHS_EN[selectedMonth]} {year}
                      {year === thisYear && selectedMonth === curMonthIdx && <Badge tone="accent">{L('الحالي', 'Now')}</Badge>}
                    </span>
                    <div className="yp-inspector__stats">
                      <span>{L('هدف:', 'Tgt:')} <b className="yp-num">{num(inspectedTarget)}</b></span>
                      {isFutureYear ? (
                        <span>
                          {L('محاكي:', 'Sim:')} <b className="yp-num yp-sim-val">{num(chartForecastSeries[selectedMonth])}</b>
                        </span>
                      ) : (
                        <span>
                          {L('فعلي:', 'Act:')}{' '}
                          <button type="button" className="yp-drill-btn" onClick={() => openKpiDrill(activeFocusMeta, selectedMonth)}>
                            <span className="yp-num">{num(inspectedActual)}</span>
                          </button>
                        </span>
                      )}
                      {inspectedPrev > 0 && <span>{year - 1}: <b className="yp-num">{num(inspectedPrev)}</b></span>}
                    </div>
                  </div>
                </div>

                {/* LEFT COLUMN (RTL Second): Smooth Curve + Bars Chart + Horizontal What-If Simulator */}
                <div className="yp-panel yp-panel--stretch">
                  <div className="yp-panel__head">
                    <h4 className="yp-panel__title">
                      {L(`تحليل ${activeFocusMeta.ar} الشهري`, `${activeFocusMeta.en} Monthly Analytics`)}
                    </h4>

                    <div className="yp-legend">
                      <span className="yp-legend__item"><i className="yp-dot-swatch yp-dot-swatch--actual" /> {isFutureYear ? L(`أداء ${year - 1}`, `${year - 1}`) : L('الفعلي', 'Actual')}</span>
                      <span className="yp-legend__item"><i className="yp-dot-swatch yp-dot-swatch--target" /> {L('المستهدف', 'Target')}</span>
                      <span className="yp-legend__item"><i className="yp-dot-swatch yp-dot-swatch--forecast" /> {L('محاكي التوقعات', 'Simulated')}</span>
                    </div>

                    <div className="yp-seg" role="group" aria-label={L('نوع الرسم', 'Chart mode')}>
                      <button
                        type="button"
                        className={`yp-seg__btn ${chartMode === 'monthly' ? 'is-active' : ''}`}
                        onClick={() => setChartMode('monthly')}
                      >
                        {L('شهري', 'Monthly')}
                      </button>
                      <button
                        type="button"
                        className={`yp-seg__btn ${chartMode === 'cumulative' ? 'is-active' : ''}`}
                        onClick={() => setChartMode('cumulative')}
                      >
                        {L('تراكمي', 'Cumulative')}
                      </button>
                    </div>
                  </div>

                  <PlanChart
                    focusKey={effectiveFocusKey}
                    mode={chartMode}
                    monthsTarget={focusMonthsTarget}
                    monthsActual={chartBlueSeries}
                    monthsForecast={chartForecastSeries}
                    year={year}
                    thisYear={thisYear}
                    curMonthIdx={curMonthIdx}
                    selectedMonth={selectedMonth}
                    onSelectMonth={setSelectedMonth}
                    isAr={isAr}
                  />

                  {/* Sleek Horizontal What-If Simulator */}
                  <div className="yp-sim" role="region" aria-label={L('محاكي الإنجاز السريع', 'What-If Simulator')}>
                    <div className="yp-sim__copy">
                      <span className="yp-sim__title">
                        <Zap size={14} aria-hidden="true" />
                        {L('محاكي الإنجاز (What-If)', 'What-If Simulator')}
                      </span>
                      <span className="yp-sim__result">
                        {simExtraDeals === 0
                          ? L('حرّك المؤشر لتجربة أثر زيادة الصفقات شهرياً', 'Slide to simulate extra monthly deals')
                          : (
                            <>
                              <b className="yp-num">+{simExtraDeals}</b> {L('صفقة/شهر =', 'deal/mo =')}{' '}
                              <b className="yp-num yp-sim-val">+{num(extraAnnualComm)}</b> {L('ج.م عمولة إضافية', 'EGP extra')}
                              {simBoostPct > 0 && <> (<b className="yp-num yp-sim-val">+{simBoostPct}%</b>)</>}
                            </>
                          )}
                      </span>
                    </div>
                    <div className="yp-sim__controls">
                      <input
                        type="range"
                        className="yp-sim-slider"
                        min="0"
                        max="5"
                        step="1"
                        value={simExtraDeals}
                        aria-label={L('عدد الصفقات الإضافية شهرياً', 'Extra deals per month')}
                        onChange={(e) => setSimExtraDeals(Number(e.target.value))}
                      />
                      {canManage && simExtraDeals > 0 && (
                        <Button size="xs" variant="secondary" onClick={applySimToDraft}>
                          {L('تطبيق على الخطة', 'Apply to plan')}
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* 2-Column Decision Storytelling: What's Working vs What Needs Attention */}
              {(() => {
                const wins = diagnostics.filter((d) => d.severity === 'success');
                const attentions = diagnostics.filter((d) => d.severity === 'danger' || d.severity === 'warning');
                const topAdvisor = teamRows[0];
                const winItems = [
                  ...wins.map((w) => ({ id: w.id, text: isAr ? w.ar : w.en })),
                  ...(pipeline.commissionCoveragePct >= 75 ? [{
                    id: 'win_pipe',
                    text: L(`مسار الصفقات المفتوحة يغطي ${pipeline.commissionCoveragePct}% من الفجوة المتبقية للخطة.`, `Active pipeline covers ${pipeline.commissionCoveragePct}% of the remaining plan gap.`)
                  }] : []),
                  ...(topAdvisor && topAdvisor.commission > 0 ? [{
                    id: 'win_top',
                    text: L(`أعلى مساهم في الخطة: ${topAdvisor.name || 'مستشار'} بعمولة ${num(topAdvisor.commission)} ج.م (${topAdvisor.commissionSharePct}%).`, `Top contributor: ${topAdvisor.name || 'Advisor'} with ${num(topAdvisor.commission)} EGP (${topAdvisor.commissionSharePct}%).`)
                  }] : []),
                  ...(funnel.impliedAvgCommission > 0 && wins.length === 0 ? [{
                    id: 'win_avg',
                    text: L(`متوسط العمولة المخطط للصفقة: ${num(funnel.impliedAvgCommission)} ج.م بتوزيع ربعي متوازن.`, `Planned avg commission/deal: ${num(funnel.impliedAvgCommission)} EGP across balanced quarters.`)
                  }] : [])
                ];

                const attentionItems = [
                  ...attentions.map((a) => ({ id: a.id, severity: a.severity, text: isAr ? a.ar : a.en })),
                  ...(funnel.neededLeadsPerMonth > 0 ? [{
                    id: 'rec_leads',
                    severity: 'info',
                    text: L(`توصية التدفق: حافظ على ~${num(funnel.neededLeadsPerMonth)} عميل جديد شهرياً (~${num(funnel.neededLeads)}/سنة) لتأمين مستهدف المعاينات والصفقات.`, `Lead flow recommendation: maintain ~${num(funnel.neededLeadsPerMonth)} new leads/mo (~${num(funnel.neededLeads)}/yr).`)
                  }] : [])
                ];

                if (!winItems.length && !attentionItems.length) return null;

                return (
                  <div className="yp-decision-grid" role="region" aria-label={L('ملخص القرار التنفيذي', 'Executive decision summary')}>
                    <div className="yp-panel yp-decision-card yp-decision-card--good">
                      <div className="yp-panel__head">
                        <h4 className="yp-panel__title">
                          <CheckCircle2 size={17} aria-hidden="true" />
                          {L('ما ينجح الآن', "What's Working")}
                        </h4>
                        <Badge tone="success"><span className="yp-num">{winItems.length}</span></Badge>
                      </div>
                      <ul className="yp-decision-list">
                        {winItems.length > 0 ? winItems.map((item) => (
                          <li key={item.id} className="yp-decision-item is-good">
                            <CheckCircle2 size={15} aria-hidden="true" />
                            <span>{item.text}</span>
                          </li>
                        )) : (
                          <li className="yp-decision-item is-neutral">
                            <span>{L('ابدأ تسجيل المعاينات والصفقات لإظهار نقاط القوة والزخم تلقائياً.', 'Log viewings and deals to surface momentum highlights automatically.')}</span>
                          </li>
                        )}
                      </ul>
                    </div>

                    <div className="yp-panel yp-decision-card yp-decision-card--warn">
                      <div className="yp-panel__head">
                        <h4 className="yp-panel__title">
                          <AlertTriangle size={17} aria-hidden="true" />
                          {L('ما يحتاج انتباهك وتوصيات', 'Needs Attention & Actions')}
                        </h4>
                        <Badge tone={attentions.length > 0 ? 'warning' : 'info'}>
                          <span className="yp-num">{attentionItems.length}</span>
                        </Badge>
                      </div>
                      <ul className="yp-decision-list">
                        {attentionItems.map((item) => (
                          <li key={item.id} className={`yp-decision-item is-${item.severity}`}>
                            {item.severity === 'info' ? <Sparkles size={15} aria-hidden="true" /> : <AlertTriangle size={15} aria-hidden="true" />}
                            <span>{item.text}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                );
              })()}
            </>
          )}

          {/* ── SUB-VIEW 2: VISUAL PIPELINE FUNNEL + LIVE COVERAGE & TEAM CONTRIBUTION ── */}
          {subView === 'pipeline' && (() => {
            const visitLeads = pipeline.leads.filter((l) => l.status === 'site_visit');
            const negLeads = pipeline.leads.filter((l) => l.status === 'negotiating');
            const closeLeads = pipeline.leads.filter((l) => l.status === 'closing');
            const wonLeads = planLeadsFor(leads, year, 'closed', null, sideFilter);
            const allActiveLeads = leads.filter((l) => {
              if (!l || l.isArchived) return false;
              if (sideFilter === 'buyer') return !isSellerLead(l);
              if (sideFilter === 'seller') return isSellerLead(l);
              return true;
            });
            const stInfo = pipeline.stages || {};
            const commLabel = (w) => (w > 0 ? L(`مرجّح ${compactNum(w)} ج`, `${compactNum(w)} wt.`) : null);
            const funnelStages = [
              { id: 'all', tone: 'info', label: L('كل العملاء', 'All Leads'), count: allActiveLeads.length, leads: allActiveLeads },
              { id: 'visit', tone: 'violet', label: L('معاينة', 'Site Visit'), prob: '30%', sub: commLabel(stInfo.site_visit?.weightedCommission), count: visitLeads.length, leads: visitLeads },
              { id: 'neg', tone: 'accent', label: L('تفاوض', 'Negotiating'), prob: '50%', sub: commLabel(stInfo.negotiating?.weightedCommission), count: negLeads.length, leads: negLeads },
              { id: 'close', tone: 'teal', label: L('إغلاق', 'Closing'), prob: '80%', sub: commLabel(stInfo.closing?.weightedCommission), count: closeLeads.length, leads: closeLeads },
              { id: 'won', tone: 'success', label: L(`مغلق ${year}`, `Closed ${year}`), count: wonLeads.length, leads: wonLeads }
            ];
            const stageNameMap = {
              site_visit: L('معاينة', 'Visit'),
              negotiating: L('تفاوض', 'Negotiating'),
              closing: L('إغلاق', 'Closing')
            };
            const stageToneMap = {
              site_visit: 'violet',
              negotiating: 'accent',
              closing: 'teal'
            };
            const diagnostic = (() => {
              if (negLeads.length > visitLeads.length && negLeads.length >= 3) {
                return {
                  tone: 'warning',
                  text: L(
                    `تنبيه مسار: مرحلة التفاوض (${num(negLeads.length)}) أكبر من المعاينة (${num(visitLeads.length)}) — قد تكون هناك معاينات غير مسجّلة أو صفقات قفزت مباشرة للتفاوض.`,
                    `Funnel note: Negotiating (${num(negLeads.length)}) exceeds Site Visits (${num(visitLeads.length)}) — some viewings may not be logged.`
                  )
                };
              }
              if (closeLeads.length === 0 && pipeline.openCount > 0) {
                return {
                  tone: 'danger',
                  text: L(
                    `لا توجد صفقات في مرحلة الإغلاق الآن — ادفع أقرب صفقات التفاوض (${num(negLeads.length)}) نحو الحجز لتأمين الهدف.`,
                    `Zero deals in Closing stage — advance top negotiating deals (${num(negLeads.length)}) to secure the target.`
                  )
                };
              }
              if (pipeline.commissionGap > 0) {
                return {
                  tone: 'info',
                  text: L(
                    `الفجوة غير المغطاة للخطة: ${num(pipeline.commissionGap)} ج عمولة — أضف صفقات جديدة أو ارفع قيمة التفاوض.`,
                    `Uncovered plan gap: ${num(pipeline.commissionGap)} EGP commission — add open deals to close the shortfall.`
                  )
                };
              }
              return null;
            })();
            const topDeals = (pipeline.topDeals || []).slice(0, 3);
            const covPct = Math.min(100, Math.max(0, pipeline.commissionCoveragePct || 0));
            return (
            <div className="yp-connect-grid">
              <div className="yp-panel">
                <div className="yp-panel__head">
                  <h4 className="yp-panel__title">
                    <Briefcase size={18} aria-hidden="true" />
                    {L('قمع مسار الصفقات وتغطية الخطة', 'Visual Pipeline Funnel & Coverage')}
                  </h4>
                  <Badge tone={pipeline.commissionCoveragePct >= 100 ? 'success' : pipeline.commissionCoveragePct >= 50 ? 'warning' : 'danger'}>
                    <span className="yp-num">{pipeline.commissionCoveragePct}%</span> {L('تغطية', 'covered')}
                  </Badge>
                </div>

                <VisualFunnel
                  stages={funnelStages}
                  isAr={isAr}
                  onPickStage={(st) => openDrill(st.label, st.leads)}
                />

                {diagnostic && (
                  <div className={`yp-funnel-insight is-${diagnostic.tone}`} role="status">
                    <AlertTriangle size={14} aria-hidden="true" />
                    <span>{diagnostic.text}</span>
                  </div>
                )}

                <div className="yp-pipeline-cov">
                  <div className="yp-pipeline-cov__top">
                    <span>{L('تغطية العمولة المتبقية للخطة', 'Coverage of remaining commission')}</span>
                    <b className="yp-num">{covPct}%</b>
                  </div>
                  <GaugeBar pct={covPct} cls={covPct >= 100 ? 'is-ahead' : covPct >= 50 ? 'is-risk' : 'is-critical'} />
                  {pipeline.commissionGap > 0 && (
                    <span className="yp-pipeline-cov__gap">
                      {L('فجوة غير مغطاة:', 'Uncovered gap:')} <b className="yp-num">{num(pipeline.commissionGap)}</b> {L('ج', 'EGP')}
                    </span>
                  )}
                </div>

                <div className="yp-pipeline-stats">
                  <div className="yp-pipeline-box">
                    <span className="yp-pipeline-box__label">{L('عمولة مرجّحة في المسار', 'Weighted pipeline comm.')}</span>
                    <span className={`yp-pipeline-box__val ${pipeline.commissionCoveragePct >= 100 ? 'is-good' : pipeline.commissionCoveragePct >= 50 ? 'is-warn' : 'is-bad'}`}>
                      <span className="yp-num">{num(pipeline.weightedCommission)}</span>
                    </span>
                    <span className="yp-pipeline-box__sub">
                      {L('الإجمالي غير المرجّح:', 'Unweighted:')} <span className="yp-num">{num(pipeline.rawCommission)}</span>
                    </span>
                  </div>
                  <div className="yp-pipeline-box">
                    <span className="yp-pipeline-box__label">{L('صفقات متوقعة من المسار', 'Weighted open deals')}</span>
                    <span className="yp-pipeline-box__val"><span className="yp-num">{pipeline.weightedDeals}</span></span>
                    <span className="yp-pipeline-box__sub">
                      {L('تغطية الصفقات المتبقية:', 'Covers remaining deals:')} <span className="yp-num">{pipeline.dealsCoveragePct}%</span>
                    </span>
                  </div>
                </div>

                {topDeals.length > 0 && (
                  <div className="yp-top-deals">
                    <div className="yp-top-deals__head">
                      <span>{L('أعلى صفقات مفتوحة مرجّحة', 'Top weighted open deals')}</span>
                      <span className="yp-num">{topDeals.length} / {num(pipeline.openCount)}</span>
                    </div>
                    <ul className="yp-top-deals__list">
                      {topDeals.map((d) => (
                        <li key={d.id}>
                          <button
                            type="button"
                            className="yp-top-deal"
                            onClick={() => (onOpenLead ? onOpenLead(d.lead) : openDrill(d.name || L('صفقة مفتوحة', 'Open deal'), [d.lead]))}
                          >
                            <span className="yp-top-deal__main">
                              <span className={`yp-top-deal__dot is-${stageToneMap[d.status] || 'info'}`} aria-hidden="true" />
                              <strong className="yp-top-deal__name">{d.name || L('عميل بدون اسم', 'Unnamed lead')}</strong>
                              <span className={`yp-top-deal__stage is-${stageToneMap[d.status] || 'info'}`}>
                                {stageNameMap[d.status] || d.status}
                              </span>
                            </span>
                            <span className="yp-top-deal__val">
                              <b className="yp-num">{num(d.weighted)}</b>
                              <small>{L('مرجّح', 'wt.')}</small>
                              <ArrowUpRight size={13} aria-hidden="true" />
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {pipeline.openCount > 0 && (
                  <Button size="sm" variant="secondary" onClick={() => openDrill(L('الصفقات المفتوحة في مسار الإغلاق', 'Active pipeline deals'), pipeline.leads)}>
                    {L(`عرض الصفقات المفتوحة (${num(pipeline.openCount)})`, `Inspect ${num(pipeline.openCount)} open deals`)}
                  </Button>
                )}
              </div>

              <div className="yp-panel">
                <div className="yp-panel__head">
                  <h4 className="yp-panel__title">
                    <Users size={18} aria-hidden="true" />
                    {L(`مساهمة الفريق في خطة ${year}`, `${year} Team Contribution`)}
                  </h4>
                  <div className="yp-actions">
                    <Badge tone="neutral"><span className="yp-num">{teamRows.length}</span> {L('عضو نشط', 'active')}</Badge>
                    {canManage && quotaPreview.length > 0 && (
                      <Button size="xs" variant="secondary" icon={<Users size={13} aria-hidden="true" />} onClick={() => setCascadeOpen(true)}>
                        {L('توزيع حصص الفريق', 'Cascade quotas')}
                      </Button>
                    )}
                  </div>
                </div>
                {teamRows.length === 0 ? (
                  <p className="ar-small">{L('لا توجد مساهمات مسجلة لأعضاء الفريق في هذه السنة حتى الآن.', 'No team contributions logged for this year yet.')}</p>
                ) : (
                  <ul className="yp-team-list">
                    {teamRows.slice(0, 8).map((row, idx) => {
                      const share = effectiveFocusKey === 'closed'
                        ? row.closedSharePct
                        : effectiveFocusKey === 'viewings'
                          ? row.viewingsSharePct
                          : row.commissionSharePct;
                      return (
                        <li key={row.uid} className="yp-team-row">
                          <div className="yp-team-row__top">
                            <span className="yp-team-person">
                              <span className={`yp-team-rank ${idx === 0 ? 'is-top' : ''}`}>{idx + 1}</span>
                              <span className="yp-team-name">{row.name || L('بدون مسؤول', 'Unassigned')}</span>
                            </span>
                            <Badge tone={share >= 20 ? 'success' : 'info'}>
                              <span className="yp-num">{share}%</span> {L('من الخطة', 'of plan')}
                            </Badge>
                          </div>
                          <GaugeBar pct={share} cls={idx === 0 ? 'is-ahead' : ''} />
                          <div className="yp-team-nums">
                            <span>
                              {L('صفقات:', 'Deals:')}{' '}
                              {row.leads.length > 0 ? (
                                <button type="button" className="yp-drill-btn" onClick={() => openDrill(`${row.name || L('مستشار', 'Advisor')} — ${year}`, row.leads)}>
                                  <span className="yp-num">{num(row.closed)}</span>
                                </button>
                              ) : <b className="yp-num">{num(row.closed)}</b>}
                            </span>
                            <span>{L('عمولة:', 'Comm:')} <b className="yp-num">{num(row.commission)}</b></span>
                            <span>{L('معاينات:', 'Viewings:')} <b className="yp-num">{num(row.viewings)}</b></span>
                            {row.openWeighted > 0 && <span>{L('مرجّح مفتوح:', 'Open wt:')} <b className="yp-num">{num(row.openWeighted)}</b></span>}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
            );
          })()}
        </>
        );
      })()}

      {/* ── SUB-VIEW 3 (or Edit Mode): Precision Monthly & Quarterly Matrix ── */}
      {(draft || (shown.length > 0 && subView === 'matrix')) && (
        <div className="yp-panel">
          <div className="yp-matrix-head">
            <h4 className="yp-panel__title">{L('الجدول التفصيلي الشهري والربعي', 'Monthly & Quarterly Matrix')}</h4>
            {!draft && (
              <div className="yp-seg" role="group" aria-label={L('تصفية الربع', 'Quarter filter')}>
                {['all', 0, 1, 2, 3].map((q) => (
                  <button
                    key={String(q)}
                    type="button"
                    className={`yp-seg__btn ${quarterFilter === q ? 'is-active' : ''}`}
                    onClick={() => setQuarterFilter(q)}
                  >
                    {q === 'all' ? L('الكل', 'All') : `Q${q + 1}`}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="yp-scroll">
            <table className="yp-matrix-table">
              <thead>
                <tr>
                  <th scope="col">{L('الشهر', 'Month')}</th>
                  {activeCols.map((k) => <th key={k.id} scope="col">{isAr ? k.ar : k.en}</th>)}
                </tr>
              </thead>
              <tbody>
                {(draft ? [0, 1, 2, 3] : visibleQuarters).map((q) => {
                  const start = q * 3;
                  const qIndices = [start, start + 1, start + 2];
                  return (
                    <Fragment key={q}>
                      {qIndices.map((i) => {
                        const name = MONTHS_AR[i];
                        const current = year === thisYear && i === curMonthIdx;
                        const past = year < thisYear || (year === thisYear && i < curMonthIdx);
                        const isInspected = !draft && selectedMonth === i;
                        return (
                          <tr
                            key={name}
                            className={`${!draft ? 'yp-row-clickable' : ''} ${current ? 'is-now' : ''} ${isInspected ? 'is-inspected' : ''}`}
                            onClick={!draft ? () => setSelectedMonth(i) : undefined}
                          >
                            <th scope="row">
                              <span className="yp-month-tag">
                                {isAr ? name : MONTHS_EN[i]}
                                {current && <Badge tone="accent">{L('الحالي', 'Now')}</Badge>}
                              </span>
                            </th>
                            {activeCols.map((k) => {
                              if (draft) {
                                const actHint = Number(actual[k.id]?.[i]) || 0;
                                const prevHint = Number(last[k.id]?.[i]) || 0;
                                return (
                                  <td key={k.id}>
                                    <div className="yp-cell-stack">
                                      <input
                                        inputMode="numeric"
                                        aria-label={`${k.ar} ${name}`}
                                        value={draft[k.id][i] || ''}
                                        placeholder="0"
                                        onChange={(e) => setDraft((d) => ({
                                          ...d,
                                          [k.id]: d[k.id].map((v, j) => (j === i ? Number(e.target.value.replace(/\D/g, '')) : v))
                                        }))}
                                      />
                                      {(actHint > 0 || prevHint > 0) && (
                                        <span className="yp-edit-hint">
                                          {actHint > 0 ? L(`فعلي: ${num(actHint)}`, `Act: ${num(actHint)}`) : L(`${year - 1}: ${num(prevHint)}`, `${year - 1}: ${num(prevHint)}`)}
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                );
                              }
                              const target = plan[k.id][i] || 0;
                              const act = actual[k.id][i] || 0;
                              const pace = monthPace(target, act, year, i, now);
                              const cls = past || current
                                ? (pace.status === 'met' ? 'is-met' : pace.status === 'behind' ? 'is-behind' : 'is-pace')
                                : '';
                              const barCls = pace.status === 'met' ? 'is-ahead' : pace.status === 'behind' ? 'is-critical' : '';
                              return (
                                <td key={k.id}>
                                  <div className="yp-cell-stack">
                                    <span className={`yp-cell-main ${cls}`}>
                                      {past || current ? (
                                        <>
                                          <button
                                            type="button"
                                            className="yp-drill-btn"
                                            onClick={(e) => { e.stopPropagation(); openKpiDrill(k, i); }}
                                          >
                                            <span className="yp-num">{num(act)}</span>
                                          </button>
                                          {' / '}
                                          <span className="yp-num">{num(target)}</span>
                                        </>
                                      ) : (
                                        <span className="yp-num">{num(target)}</span>
                                      )}
                                    </span>
                                    {(past || current) && target > 0 && (
                                      <>
                                        <MiniBar pct={pace.pct} cls={barCls} />
                                        <span className={`yp-cell-pill ${cls}`}>
                                          <span className="yp-num">
                                            {pace.pct}% ({pace.variance >= 0 ? `+${num(pace.variance)}` : num(pace.variance)})
                                          </span>
                                        </span>
                                      </>
                                    )}
                                  </div>
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                      <tr className="is-quarter">
                        <th scope="row">{isAr ? QUARTERS_AR[q] : QUARTERS_EN[q]}</th>
                        {activeCols.map((k) => {
                          const qTarget = quarterlyTotals(draft ? draft[k.id] : plan[k.id])[q];
                          const qActual = quarterlyTotals(actual[k.id])[q];
                          const qPct = qTarget > 0 ? Math.round((qActual / qTarget) * 100) : 0;
                          return (
                            <td key={k.id}>
                              <span className="yp-num">
                                {draft ? num(qTarget) : `${num(qActual)} / ${num(qTarget)} (${qPct}%)`}
                              </span>
                            </td>
                          );
                        })}
                      </tr>
                    </Fragment>
                  );
                })}
                <tr className="is-grand">
                  <th scope="row">{L(`الإجمالي السنوي (${year})`, `${year} Annual Total`)}</th>
                  {activeCols.map((k) => {
                    const yTarget = sum(draft ? draft[k.id] : plan[k.id]);
                    const yActual = sum(actual[k.id]);
                    const yPct = yTarget > 0 ? Math.round((yActual / yTarget) * 100) : 0;
                    return (
                      <td key={k.id}>
                        <span className="yp-num">
                          {draft ? num(yTarget) : `${num(yActual)} / ${num(yTarget)} (${yPct}%)`}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>

          {draft && (
            <div className="yp-footer-actions">
              <Button icon={<Check size={16} aria-hidden="true" />} disabled={saving} onClick={submit}>
                {saving ? L('جاري الحفظ…', 'Saving…') : L('حفظ الخطة', 'Save plan')}
              </Button>
              <Button variant="ghost" disabled={saving} onClick={() => setDraft(null)}>
                {L('إلغاء', 'Cancel')}
              </Button>
            </div>
          )}
        </div>
      )}

      <ReportListDrawer
        list={drawerGroup}
        leads={leads}
        onClose={() => setDrawerGroup(null)}
        onOpenLead={onOpenLead}
        isAr={isAr}
      />

      {/* ── Advisor Quota Cascade Modal (Feature 1) ── */}
      <Modal
        open={cascadeOpen}
        onClose={() => setCascadeOpen(false)}
        title={L(
          `توزيع حصص الفريق — ${year === thisYear ? MONTHS_AR[cascadeMonthIdx] : `متوسط شهري ${year}`}`,
          `Cascade Team Quotas — ${year === thisYear ? MONTHS_EN[cascadeMonthIdx] : `${year} Monthly Avg`}`
        )}
        size="md"
        closeLabel={L('إغلاق', 'Close')}
      >
        <div className="yp-cascade">
          <div className="yp-cascade__bar">
            <span className="ar-small">
              {L('طريقة التوزيع على المستشارين:', 'Distribution method:')}
            </span>
            <div className="yp-seg" role="group" aria-label={L('طريقة التوزيع', 'Cascade mode')}>
              <button
                type="button"
                className={`yp-seg__btn ${cascadeMode === 'equal' ? 'is-active' : ''}`}
                onClick={() => setCascadeMode('equal')}
              >
                {L('بالتساوي', 'Equal')}
              </button>
              <button
                type="button"
                className={`yp-seg__btn ${cascadeMode === 'performance' ? 'is-active' : ''}`}
                onClick={() => setCascadeMode('performance')}
              >
                {L('حسب الأداء التاريخي', 'By performance')}
              </button>
            </div>
          </div>

          <div className="yp-scroll">
            <table className="yp-matrix-table">
              <thead>
                <tr>
                  <th scope="col">{L('المستشار', 'Advisor')}</th>
                  <th scope="col">{L('الحصة', 'Share')}</th>
                  <th scope="col">{L('صفقات', 'Deals')}</th>
                  <th scope="col">{L('عمولة (ج)', 'Comm.')}</th>
                  <th scope="col">{L('معاينات', 'Viewings')}</th>
                </tr>
              </thead>
              <tbody>
                {quotaPreview.map((r) => (
                  <tr key={r.uid}>
                    <th scope="row">{r.name || r.uid}</th>
                    <td><Badge tone="info"><span className="yp-num">{r.sharePct}%</span></Badge></td>
                    <td><span className="yp-num">{num(r.closed)}</span></td>
                    <td><span className="yp-num">{num(r.commission)}</span></td>
                    <td><span className="yp-num">{num(r.viewings)}</span></td>
                  </tr>
                ))}
                <tr className="is-grand">
                  <th scope="row">{L('الإجمالي الشهري', 'Monthly Total')}</th>
                  <td><span className="yp-num">100%</span></td>
                  <td><span className="yp-num">{num(cascadeMonthTargets.closed)}</span></td>
                  <td><span className="yp-num">{num(cascadeMonthTargets.commission)}</span></td>
                  <td><span className="yp-num">{num(cascadeMonthTargets.viewings)}</span></td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="yp-footer-actions">
            <Button
              variant="primary"
              icon={<Check size={15} aria-hidden="true" />}
              disabled={cascading || !quotaPreview.length}
              onClick={applyQuotaCascade}
            >
              {cascading ? L('جاري الحفظ…', 'Saving…') : L('اعتماد وحفظ في أهداف الفريق', 'Apply to team goals')}
            </Button>
            <Button variant="ghost" disabled={cascading} onClick={() => setCascadeOpen(false)}>
              {L('إلغاء', 'Cancel')}
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
