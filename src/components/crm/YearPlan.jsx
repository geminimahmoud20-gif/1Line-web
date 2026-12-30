import { Fragment, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BarChart3,
  Briefcase,
  CalendarRange,
  Check,
  CheckCircle2,
  Coins,
  Copy,
  Download,
  Eye,
  Link2,
  Pencil,
  RefreshCw,
  RotateCcw,
  Sparkles,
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
  buildPlanCsv,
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
import { Badge, Button } from '../ui';
import ReportListDrawer from './ReportListDrawer';
import './activity-report.css';
import './year-plan.css';

const num = (n) => Number(n || 0).toLocaleString('en-US');
const compactNum = (n) => {
  const v = Number(n) || 0;
  if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (Math.abs(v) >= 1_000) return `${Math.round(v / 1_000)}K`;
  return String(v);
};

const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_SHORT_AR = ['ينا', 'فبر', 'مار', 'أبر', 'ماي', 'يون', 'يول', 'أغس', 'سبت', 'أكت', 'نوف', 'ديس'];
const QUARTERS_AR = ['إجمالي الربع الأول (Q1)', 'إجمالي الربع الثاني (Q2)', 'إجمالي الربع الثالث (Q3)', 'إجمالي الربع الرابع (Q4)'];
const QUARTERS_EN = ['Q1 Subtotal', 'Q2 Subtotal', 'Q3 Subtotal', 'Q4 Subtotal'];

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
  return { label: L('مستقبلي', 'Upcoming'), tone: 'neutral', cls: '' };
};

const quarterStatusMeta = (status, L) => {
  if (status === 'met') return { label: L('مُحقق ✓', 'Met ✓'), tone: 'success', cls: 'is-ahead' };
  if (status === 'on_pace') return { label: L('على الإيقاع', 'On pace'), tone: 'info', cls: '' };
  if (status === 'behind') return { label: L('متأخر', 'Behind'), tone: 'danger', cls: 'is-critical' };
  return { label: L('قادم', 'Future'), tone: 'neutral', cls: '' };
};

/** SVG horizontal gauge with actual fill + exact YTD expected pace tick (zero inline styles) */
function GaugeBar({ pct = 0, expectedPct = 0, cls = '', showTick = false }) {
  const fillW = Math.max(0, Math.min(100, Number(pct) || 0)) * 2;
  const tickX = Math.max(2, Math.min(198, (Number(expectedPct) || 0) * 2));
  return (
    <svg className="yp-gauge-svg" viewBox="0 0 200 16" preserveAspectRatio="none" dir="ltr" aria-hidden="true">
      <rect className="yp-gauge-track" x="0" y="4" width="200" height="8" rx="4" />
      <rect className={`yp-gauge-fill ${cls}`} x="0" y="4" width={fillW} height="8" rx="4" />
      {showTick && expectedPct > 0 && expectedPct < 100 && (
        <line className="yp-gauge-tick" x1={tickX} y1="1" x2={tickX} y2="15" />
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

/** Executive Dual-Mode SVG Chart: Monthly Grouped Bars OR Cumulative Area + Forecast */
function PlanChart({
  focusKey,
  mode,
  monthsTarget,
  monthsActual,
  monthsPrev,
  year,
  thisYear,
  curMonthIdx,
  selectedMonth,
  onSelectMonth,
  forecast,
  isAr,
  now
}) {
  const W = 700;
  const H = 236;
  const padL = 46;
  const padR = 16;
  const padT = 24;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const step = plotW / 12;

  const cumTarget = [];
  const cumActual = [];
  let ct = 0;
  let ca = 0;
  for (let i = 0; i < 12; i += 1) {
    ct += Number(monthsTarget[i]) || 0;
    ca += Number(monthsActual[i]) || 0;
    cumTarget.push(ct);
    cumActual.push(ca);
  }

  const lastActualIdx = year < thisYear ? 11 : year === thisYear ? curMonthIdx : -1;
  const maxMonthly = Math.max(1, ...monthsTarget, ...monthsActual, ...monthsPrev);
  const maxCum = Math.max(1, cumTarget[11] || 0, cumActual[11] || 0, forecast.projectedTotal || 0);
  const maxVal = mode === 'cumulative' ? maxCum : maxMonthly;

  const yOf = (v) => padT + plotH - (Math.max(0, Number(v) || 0) / maxVal) * plotH;
  const xCenter = (i) => padL + i * step + step / 2;
  const baselineY = padT + plotH;

  const gridTicks = [0, 0.25, 0.5, 0.75, 1];

  const targetPoly = cumTarget.map((v, i) => `${xCenter(i)},${yOf(v)}`).join(' ');
  const actualPoints = lastActualIdx >= 0
    ? cumActual.slice(0, lastActualIdx + 1).map((v, i) => `${xCenter(i)},${yOf(v)}`)
    : [];
  const actualPoly = actualPoints.join(' ');
  const actualArea = lastActualIdx >= 0
    ? `${xCenter(0)},${baselineY} ${actualPoly} ${xCenter(lastActualIdx)},${baselineY}`
    : '';
  const forecastLine = year === thisYear && lastActualIdx >= 0 && lastActualIdx < 11 && forecast.projectedTotal > 0
    ? `${xCenter(lastActualIdx)},${yOf(cumActual[lastActualIdx])} ${xCenter(11)},${yOf(forecast.projectedTotal)}`
    : '';

  return (
    <div className="yp-chart-wrap">
      <svg
        className={`yp-chart-svg yp-chart-svg--${focusKey}`}
        viewBox={`0 0 ${W} ${H}`}
        dir="ltr"
        role="img"
        aria-label={isAr ? 'مخطط أداء الخطة السنوية' : 'Annual plan chart'}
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

        {mode === 'monthly' && monthsTarget.map((tVal, i) => {
          const aVal = Number(monthsActual[i]) || 0;
          const pVal = Number(monthsPrev[i]) || 0;
          const pace = monthPace(tVal, aVal, year, i, now);
          const cls = pace.status === 'met' ? 'is-met' : pace.status === 'behind' ? 'is-behind' : pace.status === 'future' ? 'is-future' : '';
          const barW = Math.max(9, step * 0.3);
          const cx = xCenter(i);
          const tH = Math.max(0, baselineY - yOf(tVal));
          const aH = Math.max(0, baselineY - yOf(aVal));
          const isSel = selectedMonth === i;
          return (
            <g key={i} onClick={() => onSelectMonth(i)}>
              <rect
                className={`yp-bar-hit ${isSel ? 'is-selected' : ''}`}
                x={padL + i * step + 2}
                y={padT}
                width={step - 4}
                height={plotH}
                rx="6"
              />
              <rect className="yp-bar-target" x={cx - barW - 1} y={yOf(tVal)} width={barW} height={tH} rx="4" />
              <rect className={`yp-bar-actual ${cls}`} x={cx + 1} y={yOf(aVal)} width={barW} height={aH} rx="4" />
              {pVal > 0 && <circle className="yp-dot-prev" cx={cx} cy={yOf(pVal)} r="3.5" />}
              {isSel && (aVal > 0 || tVal > 0) && (
                <text className="yp-chart-val-label" x={cx} y={Math.max(12, Math.min(yOf(aVal), yOf(tVal)) - 6)} textAnchor="middle">
                  {compactNum(aVal || tVal)}
                </text>
              )}
            </g>
          );
        })}

        {mode === 'cumulative' && (
          <g>
            {monthsTarget.map((_, i) => (
              <rect
                key={i}
                className={`yp-bar-hit ${selectedMonth === i ? 'is-selected' : ''}`}
                x={padL + i * step + 2}
                y={padT}
                width={step - 4}
                height={plotH}
                rx="6"
                onClick={() => onSelectMonth(i)}
              />
            ))}
            {actualArea && <polygon className="yp-area-actual" points={actualArea} />}
            <polyline className="yp-line-target" points={targetPoly} />
            {forecastLine && <polyline className="yp-line-forecast" points={forecastLine} />}
            {actualPoly && <polyline className="yp-line-actual" points={actualPoly} />}
            {lastActualIdx >= 0 && cumActual.slice(0, lastActualIdx + 1).map((v, i) => {
              const cls = v >= cumTarget[i] ? 'is-met' : 'is-behind';
              const isSel = selectedMonth === i;
              return (
                <g key={i} onClick={() => onSelectMonth(i)}>
                  <circle className={`yp-dot-actual ${cls}`} cx={xCenter(i)} cy={yOf(v)} r={isSel ? '6' : '4'} />
                  {isSel && (
                    <text className="yp-chart-val-label" x={xCenter(i)} y={Math.max(12, yOf(v) - 10)} textAnchor="middle">
                      {compactNum(v)}
                    </text>
                  )}
                </g>
              );
            })}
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
            {isAr ? MONTHS_SHORT_AR[i] : mEn}
          </text>
        ))}
      </svg>
    </div>
  );
}

/** Executive Annual Plan & Live Forecast Suite — fully integrated with Pipeline, Team & Monthly Goals */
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
  const [focusKey, setFocusKey] = useState('commission');
  const [chartMode, setChartMode] = useState('monthly'); // 'monthly' | 'cumulative'
  const [selectedMonth, setSelectedMonth] = useState(curMonthIdx);
  const [quarterFilter, setQuarterFilter] = useState('all'); // 'all' | 0 | 1 | 2 | 3
  const [sideFilter, setSideFilter] = useState('all'); // 'all' | 'buyer' | 'seller'
  const [drawerGroup, setDrawerGroup] = useState(null);
  const [simExtraDeals, setSimExtraDeals] = useState(1);

  const actual = useMemo(() => yearActuals(leads, year, sideFilter), [leads, year, sideFilter]);
  const last = useMemo(() => yearActuals(leads, year - 1, sideFilter), [leads, year, sideFilter]);
  const plan = goals.team?.plan?.[year] || {};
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

  const focusForecast = forecasts[effectiveFocusKey];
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

  const openDrill = (title, list) => {
    setDrawerGroup({ title, leads: list || [] });
  };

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

  /** Push current month's annual-plan targets into the live Monthly Goals (GoalsPanel + Dashboard TeamGoals) */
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
    const next = normalizeGoals({ ...goals, team: { ...goals.team, plan: { ...(goals.team?.plan || {}), [year]: months } } });
    const ok = await save(next, me?.uid);
    setSaving(false);
    triggerToast?.(
      ok ? L(`تم حفظ خطة ${year} بنجاح`, `${year} plan saved`) : L('تعذّر حفظ الخطة. حدّث الصفحة وجرّب مرة أخرى.', 'Not saved'),
      ok ? 'success' : 'error'
    );
    if (ok) setDraft(null);
  };

  const overallStatus = (() => {
    if (!shown.length) return null;
    const statuses = shown.map((k) => forecasts[k.id].status);
    if (statuses.includes('critical')) return statusMeta('critical', L);
    if (statuses.includes('at_risk')) return statusMeta('at_risk', L);
    if (statuses.every((s) => s === 'ahead')) return statusMeta('ahead', L);
    if (statuses.every((s) => s === 'future')) return statusMeta('future', L);
    return statusMeta('on_track', L);
  })();

  const yearElapsedPct = year < thisYear ? 100 : year > thisYear ? 0 : Math.round((focusForecast.elapsedMonths / 12) * 100);
  const inspectedTarget = Number(plan[effectiveFocusKey]?.[selectedMonth]) || 0;
  const inspectedActual = Number(actual[effectiveFocusKey]?.[selectedMonth]) || 0;
  const inspectedPrev = Number(last[effectiveFocusKey]?.[selectedMonth]) || 0;
  const inspectedPace = monthPace(inspectedTarget, inspectedActual, year, selectedMonth, now);

  const visibleQuarters = quarterFilter === 'all' ? [0, 1, 2, 3] : [Number(quarterFilter)];

  return (
    <section className="yp-shell" aria-label={L('خطة السنة', 'Year plan')}>
      {/* ── Slim Single-Row Plan Command Toolbar ── */}
      <header className="yp-hero">
        <div className="yp-hero__left">
          <div className="yp-hero__icon" aria-hidden="true">
            <CalendarRange size={19} />
          </div>
          <div className="yp-hero__title-row">
            <h3>{L(`خطة سنة ${year}`, `${year} Plan`)}</h3>
            {draft && <Badge tone="warning">{L('تعديلات غير محفوظة', 'Unsaved')}</Badge>}
            {!draft && overallStatus && <Badge tone={overallStatus.tone}>{overallStatus.label}</Badge>}
            {year === thisYear && (
              <span className="yp-year-clock">
                {L(`مضى ${yearElapsedPct}% · متبقي ${Math.ceil(focusForecast.remainingMonths)} شهر`, `${yearElapsedPct}% · ${Math.ceil(focusForecast.remainingMonths)} mo left`)}
              </span>
            )}
          </div>
        </div>

        <div className="yp-hero__controls">
          <div className="yp-seg" role="group" aria-label={L('السنة', 'Year')}>
            {[thisYear - 1, thisYear, thisYear + 1].map((y) => (
              <button
                key={y}
                type="button"
                className={`yp-seg__btn ${year === y ? 'is-active' : ''}`}
                aria-pressed={year === y}
                onClick={() => switchYear(y)}
              >
                {y}
              </button>
            ))}
          </div>

          {!draft && (
            <div className="yp-seg" role="group" aria-label={L('القطاع', 'Side')}>
              {[
                { id: 'all', ar: 'الكل', en: 'All' },
                { id: 'buyer', ar: 'المشترين', en: 'Buyers' },
                { id: 'seller', ar: 'الملاك', en: 'Sellers' }
              ].map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={`yp-seg__btn ${sideFilter === s.id ? 'is-active' : ''}`}
                  aria-pressed={sideFilter === s.id}
                  onClick={() => setSideFilter(s.id)}
                >
                  {isAr ? s.ar : s.en}
                </button>
              ))}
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
            <Button size="sm" variant="ghost" icon={<Download size={14} aria-hidden="true" />} onClick={exportCsv}>
              {L('CSV', 'CSV')}
            </Button>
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
              <Button size="sm" variant="ghost" icon={<RotateCcw size={14} aria-hidden="true" />} onClick={resetDraft}>
                {L('استعادة', 'Reset')}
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

      {/* ── Edit Mode: Smart Target Builder & Reconciler ── */}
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
                        {L('توزيع العجز على المتبقي', 'Rebalance remaining')}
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

      {/* ── View Mode: Executive KPI Telemetry Cards ── */}
      {!draft && shown.length > 0 && (() => {
        const isFutureYear = year > thisYear;
        const activeAdvisors = Math.max(1, (members || []).filter((m) => m && !m.disabled).length);
        const avgDealComm = funnel.impliedAvgCommission || 50000;
        const extraAnnualDeals = simExtraDeals * 12;
        const extraAnnualComm = extraAnnualDeals * avgDealComm;
        const baseAnnualComm = sum(plan.commission);
        const simBoostPct = baseAnnualComm > 0 ? Math.round((extraAnnualComm / baseAnnualComm) * 100) : 0;

        return (
        <>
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
                    {!isFutureYear && <Badge tone={meta.tone}>{meta.label}</Badge>}
                    {isFutureYear && (
                      <span className="yp-kpi-card__pct-pill">
                        <span className="yp-num">{num(p.perMonth)}</span>/{L('شهر', 'mo')}
                      </span>
                    )}
                  </div>

                  {isFutureYear ? (
                    <>
                      <div className="yp-kpi-card__figures">
                        <span className="yp-kpi-card__done"><span className="yp-num">{num(fc.target)}</span></span>
                        <span className="yp-kpi-card__target">{L(`مستهدف ${year}`, `${year} target`)}</span>
                      </div>
                      <div className="yp-blueprint-pills">
                        <span className="yp-bp-pill">
                          {L('المطلوب أسبوعياً:', 'Weekly:')} <b className="yp-num">{num(weeklyTarget)}</b>
                        </span>
                        {perAdvisor > 0 && (
                          <span className="yp-bp-pill">
                            {L('حصة المستشار:', 'Per advisor:')} <b className="yp-num">{num(perAdvisor)}</b>
                          </span>
                        )}
                        {yoy.planVsPrevPct !== null && (
                          <span className={`yp-bp-pill ${yoy.planVsPrevPct >= 0 ? 'is-good' : 'is-warn'}`}>
                            {L(`عن ${year - 1}:`, `vs ${year - 1}:`)}{' '}
                            <b className="yp-num">{yoy.planVsPrevPct >= 0 ? `+${yoy.planVsPrevPct}%` : `${yoy.planVsPrevPct}%`}</b>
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
                            <span className="yp-num">{num(fc.done)}</span>
                          </button>
                          <span className="yp-kpi-card__target"> / <span className="yp-num">{num(fc.target)}</span></span>
                        </div>
                        <span className={`yp-kpi-card__pct-pill ${meta.cls}`}>
                          <span className="yp-num">{fc.pct}%</span>
                        </span>
                      </div>

                      <div className="yp-gauge-wrap">
                        <GaugeBar pct={fc.pct} expectedPct={expectedPct} cls={meta.cls} showTick={year === thisYear} />
                        {year === thisYear && (
                          <div className="yp-gauge-caption">
                            <span>{L('المتوقع حتى اليوم:', 'Expected YTD:')} <b className="yp-num">{num(fc.expectedYtd)}</b></span>
                            <span>{L('إيقاع اليوم:', 'YTD pace:')} <b className="yp-num">{fc.ytdPct}%</b></span>
                          </div>
                        )}
                      </div>

                      <div className="yp-kpi-metrics">
                        <div className="yp-kpi-metric">
                          <span className="yp-kpi-metric__k">{L('التوقع بنهاية السنة', 'Year-end forecast')}</span>
                          <span className={`yp-kpi-metric__v ${fc.projectedPct >= 100 ? 'is-good' : fc.projectedPct >= 85 ? 'is-warn' : 'is-bad'}`}>
                            <span className="yp-num">{num(fc.projectedTotal)} ({fc.projectedPct}%)</span>
                          </span>
                        </div>

                        <div className="yp-kpi-metric">
                          <span className="yp-kpi-metric__k">{L('المطلوب للمتبقي', 'Needed / month')}</span>
                          <span className="yp-kpi-metric__v">
                            {p.monthsLeft > 0 ? (
                              <>
                                <span className="yp-num">{num(p.perMonth)}</span>/{L('شهر', 'mo')}
                                {fc.accelerationPct > 0 && year === thisYear && (
                                  <> (<span className="yp-num">+{fc.accelerationPct}%</span>)</>
                                )}
                              </>
                            ) : L('مكتمل', 'Done')}
                          </span>
                        </div>

                        {curPace && (
                          <div className="yp-kpi-metric">
                            <span className="yp-kpi-metric__k">{L('معدل اليوم المطلوب', 'Daily target (now)')}</span>
                            <span className={`yp-kpi-metric__v ${curPace.status === 'behind' ? 'is-bad' : 'is-good'}`}>
                              {curPace.dailyNeeded > 0
                                ? <><span className="yp-num">{num(curPace.dailyNeeded)}</span>/{L('يوم', 'day')}</>
                                : L('مُحقق ✓', 'Hit ✓')}
                            </span>
                          </div>
                        )}

                        {yoy.yoyPct !== null && (
                          <div className="yp-kpi-metric">
                            <span className="yp-kpi-metric__k">{L(`مقارنة بـ ${year - 1}`, `vs ${year - 1} YTD`)}</span>
                            <span className={`yp-kpi-metric__v ${yoy.yoyPct >= 0 ? 'is-good' : 'is-bad'}`}>
                              <span className="yp-num">{yoy.yoyPct >= 0 ? `+${yoy.yoyPct}%` : `${yoy.yoyPct}%`}</span>
                            </span>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>

          {/* ── ABOVE-THE-FOLD: Interactive Analytics Chart + What-If Simulator + Quarterly Scorecard ── */}
          <div className="yp-analytics-grid">
            <div className="yp-panel">
              <div className="yp-panel__head">
                <h4 className="yp-panel__title">
                  {chartMode === 'monthly' ? <BarChart3 size={18} aria-hidden="true" /> : <TrendingUp size={18} aria-hidden="true" />}
                  {L(`تحليل ${activeFocusMeta.ar}`, `${activeFocusMeta.en} Analytics`)}
                </h4>
                <div className="yp-chart-controls">
                  {shown.length > 1 && (
                    <div className="yp-seg" role="group" aria-label={L('المؤشر', 'Metric')}>
                      {shown.map((k) => (
                        <button
                          key={k.id}
                          type="button"
                          className={`yp-seg__btn ${effectiveFocusKey === k.id ? 'is-active' : ''}`}
                          onClick={() => setFocusKey(k.id)}
                        >
                          {isAr ? k.ar : k.en}
                        </button>
                      ))}
                    </div>
                  )}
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
              </div>

              <div className="yp-legend">
                <span className="yp-legend__item"><i className="yp-swatch yp-swatch--target" /> {L('المستهدف', 'Target')}</span>
                <span className="yp-legend__item"><i className="yp-swatch yp-swatch--met" /> {L('مُحقق', 'Met')}</span>
                <span className="yp-legend__item"><i className="yp-swatch yp-swatch--actual" /> {L('على المسار', 'On pace')}</span>
                <span className="yp-legend__item"><i className="yp-swatch yp-swatch--behind" /> {L('متأخر', 'Behind')}</span>
                <span className="yp-legend__item"><i className="yp-swatch yp-swatch--forecast" /> {chartMode === 'cumulative' ? L('التوقع السنوي', 'Forecast') : L(`أداء ${year - 1}`, `${year - 1} actual`)}</span>
              </div>

              <PlanChart
                focusKey={effectiveFocusKey}
                mode={chartMode}
                monthsTarget={plan[effectiveFocusKey] || Array(12).fill(0)}
                monthsActual={actual[effectiveFocusKey] || Array(12).fill(0)}
                monthsPrev={last[effectiveFocusKey] || Array(12).fill(0)}
                year={year}
                thisYear={thisYear}
                curMonthIdx={curMonthIdx}
                selectedMonth={selectedMonth}
                onSelectMonth={setSelectedMonth}
                forecast={focusForecast}
                isAr={isAr}
                now={now}
              />

              <div className="yp-inspector">
                <span className="yp-inspector__title">
                  {isAr ? MONTHS_AR[selectedMonth] : MONTHS_EN[selectedMonth]} {year}
                  {year === thisYear && selectedMonth === curMonthIdx && <Badge tone="accent">{L('الحالي', 'Now')}</Badge>}
                </span>
                <div className="yp-inspector__stats">
                  <span>{L('المستهدف:', 'Target:')} <b className="yp-num">{num(inspectedTarget)}</b></span>
                  <span>
                    {L('الفعلي:', 'Actual:')}{' '}
                    <button
                      type="button"
                      className="yp-drill-btn"
                      onClick={() => openKpiDrill(activeFocusMeta, selectedMonth)}
                    >
                      <span className="yp-num">{num(inspectedActual)}</span>
                    </button>
                  </span>
                  <span>{L('التحقيق:', 'Attainment:')} <b className="yp-num">{inspectedPace.pct}%</b></span>
                  <span>
                    {L('الفارق:', 'Variance:')}{' '}
                    <b className={`yp-num ${inspectedPace.variance >= 0 ? 'yp-met' : 'yp-short'}`}>
                      {inspectedPace.variance >= 0 ? `+${num(inspectedPace.variance)}` : num(inspectedPace.variance)}
                    </b>
                  </span>
                  {inspectedPrev > 0 && <span>{L(`${year - 1}:`, `${year - 1}:`)} <b className="yp-num">{num(inspectedPrev)}</b></span>}
                </div>
              </div>

              {/* Interactive What-If Simulator */}
              <div className="yp-sim" role="region" aria-label={L('محاكي الإنجاز السريع', 'What-If Simulator')}>
                <div className="yp-sim__head">
                  <span className="yp-sim__title">
                    <Zap size={15} aria-hidden="true" />
                    {L('محاكي الإنجاز (ماذا لو؟)', 'What-If Simulator')}
                  </span>
                  <span className="yp-sim__result">
                    {simExtraDeals === 0
                      ? L('حرّك المؤشر لرؤية أثر الصفقات الإضافية على عمولة السنة', 'Slide to simulate extra monthly deals impact')
                      : (
                        <>
                          <b className="yp-num">+{simExtraDeals}</b> {L('صفقة/شهر =', 'deal/mo =')}{' '}
                          <b className="yp-num yp-met">+{num(extraAnnualComm)}</b> {L('ج.م إضافية', 'EGP extra')}
                          {simBoostPct > 0 && <> (<b className="yp-num yp-met">+{simBoostPct}%</b>)</>}
                        </>
                      )}
                  </span>
                </div>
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
              </div>
            </div>

            {/* Interactive Quarterly Scorecard */}
            <div className="yp-panel">
              <div className="yp-panel__head">
                <h4 className="yp-panel__title">{L('بطاقة الأرباع (Q1–Q4)', 'Quarterly Scorecard')}</h4>
                <Badge tone="neutral">{isAr ? activeFocusMeta.ar : activeFocusMeta.en}</Badge>
              </div>
              <div className="yp-q-list">
                {focusQuarters.map((q) => {
                  const qMeta = quarterStatusMeta(q.status, L);
                  const isCurQ = year === thisYear && Math.floor(curMonthIdx / 3) === q.q;
                  const isFiltered = quarterFilter === q.q;
                  return (
                    <button
                      key={q.code}
                      type="button"
                      className={`yp-q-card ${isCurQ ? 'is-current' : ''} ${isFiltered ? 'is-filtered' : ''}`}
                      aria-pressed={isFiltered}
                      onClick={() => toggleQuarterFilter(q.q)}
                    >
                      <div className="yp-q-card__head">
                        <span className="yp-q-card__code">{q.code} <span className="yp-q-card__share">(<span className="yp-num">{q.shareOfYear}%</span> {L('من السنة', 'of yr')})</span></span>
                        {!isFutureYear && <Badge tone={qMeta.tone}>{qMeta.label}</Badge>}
                      </div>
                      <div className="yp-q-card__vals">
                        <strong className="yp-num">{isFutureYear ? num(q.target) : `${num(q.actual)} / ${num(q.target)}`}</strong>
                        <span className="yp-num">{isFutureYear ? `${q.shareOfYear}%` : `${q.pct}%`}</span>
                      </div>
                      <GaugeBar pct={isFutureYear ? q.shareOfYear : q.pct} cls={qMeta.cls} />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* ── System-Connected Deck: Live Pipeline Coverage + Team Contribution ── */}
          <div className="yp-connect-grid">
            {/* Live Pipeline Coverage */}
            <div className="yp-panel">
              <div className="yp-panel__head">
                <h4 className="yp-panel__title">
                  <Briefcase size={18} aria-hidden="true" />
                  {L('تغطية مسار الصفقات المفتوحة للخطة', 'Live Pipeline Plan Coverage')}
                </h4>
                <Badge tone={pipeline.commissionCoveragePct >= 100 ? 'success' : pipeline.commissionCoveragePct >= 50 ? 'warning' : 'danger'}>
                  <span className="yp-num">{pipeline.commissionCoveragePct}%</span> {L('تغطية', 'covered')}
                </Badge>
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
                  <span className="yp-pipeline-box__val">
                    <span className="yp-num">{pipeline.weightedDeals}</span>
                  </span>
                  <span className="yp-pipeline-box__sub">
                    {L('تغطية الصفقات المتبقية:', 'Covers remaining deals:')} <span className="yp-num">{pipeline.dealsCoveragePct}%</span>
                  </span>
                </div>
              </div>

              <div className="yp-stage-pills">
                <span className="yp-stage-pill yp-stage-pill--closing">
                  {L('إغلاق (80%):', 'Closing (80%):')} <span className="yp-num">{pipeline.closingCount}</span>
                </span>
                <span className="yp-stage-pill yp-stage-pill--negotiating">
                  {L('تفاوض (50%):', 'Negotiating (50%):')} <span className="yp-num">{pipeline.negotiatingCount}</span>
                </span>
                <span className="yp-stage-pill yp-stage-pill--visit">
                  {L('معاينة (30%):', 'Site visit (30%):')} <span className="yp-num">{pipeline.visitCount}</span>
                </span>
              </div>

              {pipeline.openCount > 0 && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => openDrill(L('الصفقات المفتوحة في مسار الإغلاق', 'Active pipeline deals'), pipeline.leads)}
                >
                  {L(`عرض الصفقات المفتوحة (${num(pipeline.openCount)})`, `Inspect ${num(pipeline.openCount)} open deals`)}
                </Button>
              )}
            </div>

            {/* Team Plan Contribution Leaderboard */}
            <div className="yp-panel">
              <div className="yp-panel__head">
                <h4 className="yp-panel__title">
                  <Users size={18} aria-hidden="true" />
                  {L(`مساهمة الفريق في خطة ${year}`, `${year} Team Contribution`)}
                </h4>
                <Badge tone="neutral"><span className="yp-num">{teamRows.length}</span> {L('عضو نشط', 'active')}</Badge>
              </div>

              {teamRows.length === 0 ? (
                <p className="ar-small">{L('لا توجد مساهمات مسجلة لأعضاء الفريق في هذه السنة حتى الآن.', 'No team contributions logged for this year yet.')}</p>
              ) : (
                <ul className="yp-team-list">
                  {teamRows.slice(0, 6).map((row, idx) => {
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
                              <button
                                type="button"
                                className="yp-drill-btn"
                                onClick={() => openDrill(`${row.name || L('مستشار', 'Advisor')} — ${year}`, row.leads)}
                              >
                                <span className="yp-num">{num(row.closed)}</span>
                              </button>
                            ) : <b className="yp-num">{num(row.closed)}</b>}
                          </span>
                          <span>{L('عمولة:', 'Comm:')} <b className="yp-num">{num(row.commission)}</b></span>
                          <span>{L('معاينات:', 'Viewings:')} <b className="yp-num">{num(row.viewings)}</b></span>
                          {row.openWeighted > 0 && (
                            <span>{L('مرجّح مفتوح:', 'Open wt:')} <b className="yp-num">{num(row.openWeighted)}</b></span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          {/* ── Smart Diagnostics & Funnel Intelligence ── */}
          {(diagnostics.length > 0 || funnel.neededLeads > 0) && (
            <div className="yp-panel" role="region" aria-label={L('تشخيص الخطة والإنذارات المبكرة', 'Plan diagnostics')}>
              <div className="yp-panel__head">
                <h4 className="yp-panel__title">
                  <Sparkles size={17} aria-hidden="true" />
                  {L('الرادار التنفيذي وتشخيص الخطة', 'Executive Radar & Diagnostics')}
                </h4>
                {funnel.impliedAvgCommission > 0 && (
                  <Badge tone="info">{L(`متوسط العمولة المستهدف/صفقة: ${num(funnel.impliedAvgCommission)} ج.م`, `Implied avg comm/deal: ${num(funnel.impliedAvgCommission)}`)}</Badge>
                )}
              </div>

              <div className="yp-diag-list">
                {diagnostics.map((d) => (
                  <div key={d.id} className={`yp-diag-item is-${d.severity}`}>
                    {d.severity === 'success' ? <CheckCircle2 size={16} aria-hidden="true" /> : <AlertTriangle size={16} aria-hidden="true" />}
                    <span>{isAr ? d.ar : d.en}</span>
                  </div>
                ))}
                {funnel.neededLeads > 0 && (
                  <div className="yp-diag-item is-info">
                    <Sparkles size={16} aria-hidden="true" />
                    <span>
                      {L(
                        `معادلة القمع السنوية: لتحقيق الخطة تحتاج تدفق ~${num(funnel.neededLeads)} عميل جديد سنوياً (~${num(funnel.neededLeadsPerMonth)} عميل/شهر).`,
                        `Funnel requirement: ~${num(funnel.neededLeads)} new leads/year (~${num(funnel.neededLeadsPerMonth)}/month) to hit targets.`
                      )}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
        );
      })()}

      {/* ── Precision Monthly Matrix ── */}
      {(draft || shown.length > 0) && (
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

      {/* ── Live Drill-Down Drawer (opens exact clients in CRM) ── */}
      <ReportListDrawer
        group={drawerGroup}
        leads={leads}
        onClose={() => setDrawerGroup(null)}
        onOpenLead={onOpenLead}
        lang={lang}
      />
    </section>
  );
}
