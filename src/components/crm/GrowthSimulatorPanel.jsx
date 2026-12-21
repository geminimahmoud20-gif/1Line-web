import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Banknote,
  Building,
  CheckCircle2,
  Eye,
  Layers,
  Megaphone,
  RotateCcw,
  Sliders,
  Sparkles,
  TrendingUp,
  Users,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { getActiveAccessConfig } from '../../services/accessConfig';
import { useGoals } from '../../hooks/useGoals';
import { loadMonthlySpend } from '../../firebaseLazy';
import { getAreas } from '../../utils/areasData';
import {
  extractBaselineFromReports,
  runGrowthSimulation,
  generateBottleneckSolutions,
} from '../../utils/growthSimulator';
import { Button, IconBadge } from '../ui';
import IsometricGrowthMap from './IsometricGrowthMap';
import './growth-simulator.css';
import './report-dash.css';

const STATUS_TONE = { critical: 'danger', warning: 'warning', ok: 'success' };
const STATUS_LABEL_AR = { critical: 'نقطة اختناق حرجة', warning: 'ضغط / تنبيه', ok: 'متوازن' };
const STATUS_LABEL_EN = { critical: 'Critical Bottleneck', warning: 'Pressure', ok: 'Balanced' };

const money = (n) => Number(Math.round(n || 0)).toLocaleString('en-US');

/**
 * «محاكي النمو وكشف الاختناقات» (Interactive Growth & Bottleneck Simulator).
 * Driven by live CRM data: extracts the real baseline, highlights which stage is currently
 * bottlenecking growth, lets the manager/founder tweak internal system variables in real time
 * to see bottleneck shifts, and provides 1-click solution blueprints.
 */
export default function GrowthSimulatorPanel({
  leads = [],
  properties = [],
  demands = [],
  members = [],
  lang = 'ar',
  onJumpTab,
}) {
  const isAr = lang !== 'en';
  const L = (ar, en) => (isAr ? ar : en);
  const Go = isAr ? ChevronLeft : ChevronRight;

  const { goals } = useGoals();
  const [spend, setSpend] = useState({});
  useEffect(() => {
    let alive = true;
    loadMonthlySpend().then((m) => { if (alive && m) setSpend(m); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const baseline = useMemo(() => extractBaselineFromReports({
    leads,
    properties,
    demands,
    members,
    access: getActiveAccessConfig() || {},
    capacity: goals,
    spend,
    areas: getAreas(),
  }), [leads, properties, demands, members, goals, spend]);

  const [levers, setLevers] = useState(null);
  const [selectedStage, setSelectedStage] = useState(null);
  const [mapMode, setMapMode] = useState('iso'); // 'iso' (2.5D) | 'cards' (2D)
  const activeLevers = levers || baseline.defaultLevers;

  const baselineSim = useMemo(
    () => runGrowthSimulation(baseline, baseline.defaultLevers),
    [baseline]
  );
  const sim = useMemo(
    () => runGrowthSimulation(baseline, activeLevers),
    [baseline, activeLevers]
  );
  const solutions = useMemo(
    () => generateBottleneckSolutions(baseline, sim),
    [baseline, sim]
  );

  const isModified = useMemo(
    () => JSON.stringify(activeLevers) !== JSON.stringify(baseline.defaultLevers),
    [activeLevers, baseline.defaultLevers]
  );

  const setLever = (key, val) => {
    setLevers((prev) => ({ ...(prev || baseline.defaultLevers), [key]: Number(val) }));
  };

  const resetToActuals = () => {
    setLevers(null);
    setSelectedStage(null);
  };

  const dealsDelta = Math.round((sim.metrics.expectedDeals - baselineSim.metrics.expectedDeals) * 100) / 100;
  const netDelta = sim.metrics.netProfit - baselineSim.metrics.netProfit;
  const riskDelta = Math.round((sim.metrics.zeroDealRiskPct - baselineSim.metrics.zeroDealRiskPct) * 10) / 10;
  const loadDelta = sim.metrics.utilizationPct - baselineSim.metrics.utilizationPct;

  const highlightedGroup = selectedStage
    ? (sim.stages.find((s) => s.id === selectedStage)?.controlGroup || null)
    : sim.primaryBottleneck?.controlGroup;

  return (
    <div className="gs" dir={isAr ? 'rtl' : 'ltr'}>
      {/* 1. Executive Header */}
      <div className="gs-hero">
        <div className="gs-hero__info">
          <h2 className="gs-hero__title">
            <Activity size={20} aria-hidden="true" />
            <span>{L('محاكي النمو وكشف الاختناقات التفاعلي', 'Interactive Growth & Bottleneck Simulator')}</span>
          </h2>
          <p className="gs-hero__sub">
            {L(
              `محسوب لحظياً من تقارير النظام الحقيقية (${baseline.counts.leads} عميل · ${baseline.counts.activeProperties} وحدة نشطة · ${baseline.counts.salesHeadcount} مستشار مبيعات · نسبة تأخير ${baseline.counts.latePct}%). غيّر المتغيرات لاكتشاف الحلول.`,
              `Computed live from CRM data (${baseline.counts.leads} leads · ${baseline.counts.activeProperties} active units · ${baseline.counts.salesHeadcount} agents). Adjust variables to solve bottlenecks.`
            )}
          </p>
        </div>
        <div className="gs-hero__actions">
          {isModified && (
            <Button
              variant="secondary"
              icon={<RotateCcw size={15} aria-hidden="true" />}
              onClick={resetToActuals}
            >
              {L('إعادة ضبط للوضع الفعلي', 'Reset to Actuals')}
            </Button>
          )}
        </div>
      </div>

      {/* 2. Live KPI Delta Strip (Actual vs Simulated) */}
      <div className="gs-kpis">
        <div className={`gs-kpi ui-tone-${dealsDelta >= 0 ? 'success' : 'danger'}`}>
          <span className="gs-kpi__label">{L('الصفقات المتوقعة / شهر', 'Expected Deals / mo')}</span>
          <div className="gs-kpi__row">
            <strong className="gs-kpi__val">{sim.metrics.expectedDeals}</strong>
            <span className="gs-kpi__delta">
              {dealsDelta >= 0 ? `+${dealsDelta}` : dealsDelta}
            </span>
          </div>
          <span className="gs-kpi__base">
            {L(`الوضع الفعلي: ${baselineSim.metrics.expectedDeals} (المستهدف ${sim.levers.targetMonthlyDeals})`, `Actual: ${baselineSim.metrics.expectedDeals} (target ${sim.levers.targetMonthlyDeals})`)}
          </span>
        </div>

        <div className={`gs-kpi ui-tone-${netDelta >= 0 ? 'success' : 'danger'}`}>
          <span className="gs-kpi__label">{L('صافي العائد المتوقع / شهر', 'Projected Net Return / mo')}</span>
          <div className="gs-kpi__row">
            <strong className="gs-kpi__val">{money(sim.metrics.netProfit)} {L('ج.م', 'EGP')}</strong>
            <span className="gs-kpi__delta">
              {netDelta >= 0 ? `+${money(netDelta)}` : money(netDelta)}
            </span>
          </div>
          <span className="gs-kpi__base">
            {L(`العمولة: ${money(sim.metrics.expectedCommission)} ج.م · ROI ${sim.metrics.roiPct}%`, `Gross: ${money(sim.metrics.expectedCommission)} · ROI ${sim.metrics.roiPct}%`)}
          </span>
        </div>

        <div className={`gs-kpi ui-tone-${sim.metrics.zeroDealRiskPct <= 15 ? 'success' : sim.metrics.zeroDealRiskPct <= 30 ? 'warning' : 'danger'}`}>
          <span className="gs-kpi__label">{L('مخاطر الشهر الصفري (بواسون)', 'Zero-Deal Month Risk')}</span>
          <div className="gs-kpi__row">
            <strong className="gs-kpi__val">{sim.metrics.zeroDealRiskPct}%</strong>
            <span className="gs-kpi__delta">
              {riskDelta <= 0 ? `${riskDelta}%` : `+${riskDelta}%`}
            </span>
          </div>
          <span className="gs-kpi__base">
            {L(`الفعلي: ${baselineSim.metrics.zeroDealRiskPct}% (احتمال إغلاق 0 صفقة)`, `Actual: ${baselineSim.metrics.zeroDealRiskPct}%`)}
          </span>
        </div>

        <div className={`gs-kpi ui-tone-${sim.metrics.utilizationPct > 100 ? 'danger' : sim.metrics.utilizationPct >= 85 ? 'warning' : 'success'}`}>
          <span className="gs-kpi__label">{L('ضغط سعة الفريق البشري', 'Team Capacity Load')}</span>
          <div className="gs-kpi__row">
            <strong className="gs-kpi__val">{sim.metrics.utilizationPct}%</strong>
            <span className="gs-kpi__delta">
              {loadDelta >= 0 ? `+${loadDelta}%` : `${loadDelta}%`}
            </span>
          </div>
          <span className="gs-kpi__base">
            {L(`${sim.metrics.projectedOpenLoad} عميل ÷ ${sim.metrics.totalTeamCap} سعة`, `${sim.metrics.projectedOpenLoad} open / ${sim.metrics.totalTeamCap} cap`)}
          </span>
        </div>
      </div>

      {/* 3. Interactive Pipeline Bottleneck Map (2.5D Isometric or 2D Cards) */}
      <div className="gs-flow-card">
        <div className="gs-flow-head">
          <h3>{L('خريطة مراحل الأداء والاختناقات (اضغط على أي مرحلة لتحديد متغيراتها)', 'Pipeline Stages & Bottleneck Map (Click any stage)')}</h3>
          <div className="gs-flow-actions">
            <Button
              variant="secondary"
              icon={mapMode === 'iso' ? <Eye size={14} aria-hidden="true" /> : <Layers size={14} aria-hidden="true" />}
              onClick={() => setMapMode((m) => (m === 'iso' ? 'cards' : 'iso'))}
            >
              {mapMode === 'iso' ? L('عرض كروت 2D', '2D Cards View') : L('المخطط الأيزومتري 2.5D', '2.5D Isometric Map')}
            </Button>
            {onJumpTab && sim.primaryBottleneck && (
              <button
                type="button"
                className="rd-alert__go"
                onClick={() => onJumpTab(sim.primaryBottleneck.tab)}
              >
                <span>{L('افتح تقرير الاختناق التفصيلي', 'Open Detailed Report')}</span>
                <Go size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {mapMode === 'iso' ? (
          <IsometricGrowthMap
            stages={sim.stages}
            primaryBottleneckId={sim.primaryBottleneck?.id}
            selectedStage={selectedStage}
            onSelectStage={setSelectedStage}
            projectedLeads={sim.metrics.projectedLeads}
            isAr={isAr}
          />
        ) : (
          <div className="gs-flow-grid">
            {sim.stages.map((st, idx) => {
              const tone = STATUS_TONE[st.status];
              const isPrimary = sim.primaryBottleneck?.id === st.id && st.status !== 'ok';
              const isSel = selectedStage === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  className={`gs-stage ui-tone-${tone} ${isSel ? 'is-selected' : ''}`}
                  onClick={() => setSelectedStage(isSel ? null : st.id)}
                >
                  <div className="gs-stage__top">
                    <span className="gs-stage__badge">
                      {isPrimary
                        ? L('الاختناق #1', 'Bottleneck #1')
                        : (isAr ? STATUS_LABEL_AR[st.status] : STATUS_LABEL_EN[st.status])}
                    </span>
                    <span>{idx + 1}</span>
                  </div>
                  <div className="gs-stage__name">{isAr ? st.label_ar : st.label_en}</div>
                  <div className="gs-stage__metric">{isAr ? st.metricValue : st.metricEn}</div>
                  <div className="gs-stage__sub">{isAr ? st.sub_ar : st.sub_en}</div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 4. Main Workspace: Left = Internal Levers, Right = Bottleneck Diagnosis & Auto-Solutions */}
      <div className="gs-workspace">
        {/* Controls Column */}
        <div className="gs-card">
          <h3 className="gs-card__title">
            <Sliders size={18} aria-hidden="true" />
            <span>{L('متغيرات النظام الداخلية (تعديل حي للسيناريو)', 'Internal System Variables (Live What-If)')}</span>
          </h3>

          {/* Group 1: Marketing */}
          <div className={`gs-group ${highlightedGroup === 'marketing' ? 'is-highlighted' : ''}`}>
            <div className="gs-group__head">
              <Megaphone size={15} aria-hidden="true" />
              <span>{L('1. التسويق وتدفق العملاء', '1. Marketing & Lead Inflow')}</span>
            </div>
            <div className="gs-slider-row">
              <div className="gs-slider-top">
                <label htmlFor="gs-spend">{L('ميزانية الإعلانات الشهرية', 'Monthly Ad Spend')}</label>
                <span className="gs-slider-val">{money(activeLevers.monthlySpendEgp)} {L('ج.م', 'EGP')} ({sim.metrics.projectedLeads} {L('عميل', 'leads')})</span>
              </div>
              <input
                id="gs-spend"
                className="gs-range"
                type="range"
                min={2000}
                max={150000}
                step={1000}
                value={activeLevers.monthlySpendEgp}
                onChange={(e) => setLever('monthlySpendEgp', e.target.value)}
              />
            </div>
            <div className="gs-slider-row">
              <div className="gs-slider-top">
                <label htmlFor="gs-cpl">{L('تكلفة العميل (CPL)', 'Cost Per Lead (CPL)')}</label>
                <span className="gs-slider-val">{money(activeLevers.cplEgp)} {L('ج.م', 'EGP')}</span>
              </div>
              <input
                id="gs-cpl"
                className="gs-range"
                type="range"
                min={50}
                max={800}
                step={10}
                value={activeLevers.cplEgp}
                onChange={(e) => setLever('cplEgp', e.target.value)}
              />
            </div>
          </div>

          {/* Group 2: Conversion & Qualification */}
          <div className={`gs-group ${highlightedGroup === 'conversion' ? 'is-highlighted' : ''}`}>
            <div className="gs-group__head">
              <TrendingUp size={15} aria-hidden="true" />
              <span>{L('2. كفاءة التأهيل والمعاينة والإغلاق', '2. Conversion & Closing Efficiency')}</span>
            </div>
            <div className="gs-slider-row">
              <div className="gs-slider-top">
                <label htmlFor="gs-qualify">{L('نسبة التحويل لمعاينة', 'Lead → Viewing Rate')}</label>
                <span className="gs-slider-val">{activeLevers.qualifyRatePct}% ({L(`فعلياً ${sim.metrics.effectiveQualifyPct}%`, `eff ${sim.metrics.effectiveQualifyPct}%`)})</span>
              </div>
              <input
                id="gs-qualify"
                className="gs-range"
                type="range"
                min={5}
                max={75}
                step={1}
                value={activeLevers.qualifyRatePct}
                onChange={(e) => setLever('qualifyRatePct', e.target.value)}
              />
            </div>
            <div className="gs-slider-row">
              <div className="gs-slider-top">
                <label htmlFor="gs-close">{L('نسبة إغلاق المعاينات', 'Viewing → Deal Rate')}</label>
                <span className="gs-slider-val">{activeLevers.closingRatePct}%</span>
              </div>
              <input
                id="gs-close"
                className="gs-range"
                type="range"
                min={4}
                max={60}
                step={1}
                value={activeLevers.closingRatePct}
                onChange={(e) => setLever('closingRatePct', e.target.value)}
              />
            </div>
          </div>

          {/* Group 3: Team Capacity */}
          <div className={`gs-group ${highlightedGroup === 'capacity' ? 'is-highlighted' : ''}`}>
            <div className="gs-group__head">
              <Users size={15} aria-hidden="true" />
              <span>{L('3. طاقة الفريق البشري', '3. Team Capacity')}</span>
            </div>
            <div className="gs-slider-row">
              <div className="gs-slider-top">
                <label htmlFor="gs-agents">{L('عدد مستشاري المبيعات', 'Active Sales Agents')}</label>
                <span className="gs-slider-val">{activeLevers.salesHeadcount} {L('مستشار', 'agents')}</span>
              </div>
              <input
                id="gs-agents"
                className="gs-range"
                type="range"
                min={1}
                max={20}
                step={1}
                value={activeLevers.salesHeadcount}
                onChange={(e) => setLever('salesHeadcount', e.target.value)}
              />
            </div>
            <div className="gs-slider-row">
              <div className="gs-slider-top">
                <label htmlFor="gs-cap">{L('سعة الاستيعاب للمستشار الواحد', 'Capacity per Agent')}</label>
                <span className="gs-slider-val">{activeLevers.capacityPerAgent} {L('عميل مفتوح', 'open leads')}</span>
              </div>
              <input
                id="gs-cap"
                className="gs-range"
                type="range"
                min={10}
                max={80}
                step={5}
                value={activeLevers.capacityPerAgent}
                onChange={(e) => setLever('capacityPerAgent', e.target.value)}
              />
            </div>
          </div>

          {/* Group 4: Inventory & Financials */}
          <div className={`gs-group ${highlightedGroup === 'inventory' || highlightedGroup === 'finance' ? 'is-highlighted' : ''}`}>
            <div className="gs-group__head">
              <Building size={15} aria-hidden="true" />
              <span>{L('4. المخزون والمستهدف المالي', '4. Inventory & Financial Targets')}</span>
            </div>
            <div className="gs-slider-row">
              <div className="gs-slider-top">
                <label htmlFor="gs-units">{L('وحدات جديدة مضافة شهرياً لتغطية العجز', 'New Units Added / mo')}</label>
                <span className="gs-slider-val">+{activeLevers.newUnitsPerMonth} {L('وحدة', 'units')}</span>
              </div>
              <input
                id="gs-units"
                className="gs-range"
                type="range"
                min={0}
                max={30}
                step={1}
                value={activeLevers.newUnitsPerMonth}
                onChange={(e) => setLever('newUnitsPerMonth', e.target.value)}
              />
            </div>
            <div className="gs-slider-row">
              <div className="gs-slider-top">
                <label htmlFor="gs-target">{L('مستهدف الصفقات الشهري', 'Monthly Target Deals')}</label>
                <span className="gs-slider-val">{activeLevers.targetMonthlyDeals} {L('صفقة', 'deals')}</span>
              </div>
              <input
                id="gs-target"
                className="gs-range"
                type="range"
                min={1}
                max={20}
                step={1}
                value={activeLevers.targetMonthlyDeals}
                onChange={(e) => setLever('targetMonthlyDeals', e.target.value)}
              />
            </div>
            <div className="gs-slider-row">
              <div className="gs-slider-top">
                <label htmlFor="gs-dealval">{L('متوسط قيمة الوحدة / الصفقة', 'Avg Deal Value')}</label>
                <span className="gs-slider-val">{(activeLevers.avgDealValueEgp / 1000000).toFixed(1)} {L('مليون ج.م', 'M EGP')}</span>
              </div>
              <input
                id="gs-dealval"
                className="gs-range"
                type="range"
                min={500000}
                max={15000000}
                step={250000}
                value={activeLevers.avgDealValueEgp}
                onChange={(e) => setLever('avgDealValueEgp', e.target.value)}
              />
            </div>
          </div>
        </div>

        {/* Diagnosis, Solutions & 90-Day Projection Column */}
        <div className="gs-card">
          {/* Primary Bottleneck Alert */}
          <div className={`rd-alert ui-tone-${STATUS_TONE[sim.primaryBottleneck.status]}`}>
            <IconBadge
              icon={sim.primaryBottleneck.status === 'ok' ? <CheckCircle2 size={20} /> : <AlertTriangle size={20} />}
              tone={STATUS_TONE[sim.primaryBottleneck.status]}
            />
            <div className="rd-alert__body">
              <strong>
                {sim.primaryBottleneck.status === 'ok'
                  ? L('النظام متوازن: لا توجد اختناقات حرجة حالياً', 'System Balanced: No Critical Bottlenecks')
                  : L(`منطقة الاختناق الحالية: ${sim.primaryBottleneck.label_ar}`, `Current Bottleneck: ${sim.primaryBottleneck.label_en}`)}
              </strong>
              <p>{isAr ? sim.primaryBottleneck.sub_ar : sim.primaryBottleneck.sub_en}</p>
              {sim.metrics.overloadPenaltyPct > 0 && (
                <p>
                  {L(
                    `تنبيه: ضغط الفريق (${sim.metrics.utilizationPct}%) يسبب تراجعاً غير خطي في التأهيل بنسبة ${sim.metrics.overloadPenaltyPct}%.`,
                    `Warning: Team overload (${sim.metrics.utilizationPct}%) reduces effective qualification by ${sim.metrics.overloadPenaltyPct}%.`
                  )}
                </p>
              )}
            </div>
          </div>

          {/* 3 Auto-Generated Solutions */}
          <h3 className="gs-card__title">
            <Sparkles size={18} aria-hidden="true" />
            <span>{L('حلول مقترحة لفك الاختناق (اضغط للتجربة)', 'Bottleneck Solutions (1-Click Apply)')}</span>
          </h3>
          <div className="gs-solutions">
            {solutions.map((sol) => (
              <div key={sol.id} className="gs-sol">
                <div className="gs-sol__head">
                  <span className="gs-sol__title">{isAr ? sol.title_ar : sol.title_en}</span>
                  <Button
                    variant="secondary"
                    onClick={() => setLevers(sol.levers)}
                  >
                    {L('جرّب الحل', 'Simulate')}
                  </Button>
                </div>
                <p className="gs-sol__desc">{isAr ? sol.desc_ar : sol.desc_en}</p>
                <div className="gs-sol__meta">
                  <div className="gs-sol__stats">
                    <span>{L(`الصفقات: ${sol.projectedDeals}/شهر`, `Deals: ${sol.projectedDeals}/mo`)}</span>
                    <span>·</span>
                    <span>{L(`الصافي: ${money(sol.projectedNet)} ج.م`, `Net: ${money(sol.projectedNet)} EGP`)}</span>
                    <span>·</span>
                    <span>{L(`مخاطر صفري: ${sol.zeroRiskPct}%`, `0-Deal Risk: ${sol.zeroRiskPct}%`)}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* 90-Day Cumulative Forecast */}
          <h3 className="gs-card__title">
            <Banknote size={18} aria-hidden="true" />
            <span>{L('توقعات التدفق التراكمي لـ 90 يوماً', '90-Day Cumulative Projection')}</span>
          </h3>
          <div className="rd-table-wrap">
          <table className="gs-proj-table">
            <thead>
              <tr>
                <th>{L('الفترة', 'Horizon')}</th>
                <th>{L('الصفقات (الفعلي ← المحاكي)', 'Deals (Actual → Sim)')}</th>
                <th>{L('العمولات المتوقعة', 'Gross Commission')}</th>
                <th>{L('صافي العائد', 'Net Return')}</th>
              </tr>
            </thead>
            <tbody>
              {sim.projection90d.map((row, i) => {
                const baseRow = baselineSim.projection90d[i];
                return (
                  <tr key={row.month}>
                    <td>{L(`نهاية الشهر ${row.month} (${row.month * 30} يوم)`, `Month ${row.month} (${row.month * 30}d)`)}</td>
                    <td>{baseRow.deals} ← <strong>{row.deals}</strong></td>
                    <td>{money(row.commission)} {L('ج.م', 'EGP')}</td>
                    <td><strong>{money(row.net)} {L('ج.م', 'EGP')}</strong></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        </div>
      </div>
    </div>
  );
}
