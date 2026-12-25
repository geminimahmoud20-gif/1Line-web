import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  Users, Building, Target, ShieldAlert, Megaphone, Trophy, Calculator,
  ChevronLeft, ChevronRight, Banknote, LayoutDashboard, Plus, X, Bookmark,
  Printer, Hourglass, Network, Gauge, Compass, RefreshCw, Link2, AlertTriangle, Check
} from 'lucide-react';
import { resolveRange, comparisonRange, isRolling, rangeText } from '../../utils/reportPeriods';
import { loadViews, saveView, removeView } from '../../utils/reportViews';
import { collectReport, row } from '../../utils/reportExport';
import { getAreas } from '../../utils/areasData';
import PerformanceReportPanel from './PerformanceReportPanel';
import ExecutiveSummaryPanel from './ExecutiveSummaryPanel';
import TeamReportPanel from './TeamReportPanel';
import SellerReportPanel from './SellerReportPanel';
import OrgCapacityPanel from './OrgCapacityPanel';
import KpiScorecardPanel from './KpiScorecardPanel';
import MarketingReportPanel from './MarketingReportPanel';
import MarketingMonthlyPanel from './MarketingMonthlyPanel';
import CampaignReportPanel from './CampaignReportPanel';
import OperationsReportsPanel from './OperationsReportsPanel';
import GoalsPanel from './GoalsPanel';
import LostReportPanel from './LostReportPanel';
import PropertyDeepReportsPanel from './PropertyDeepReportsPanel';
import SupplyGapOpportunityPanel from './SupplyGapOpportunityPanel';
import DecisionCenterPanel from './DecisionCenterPanel';
import MoneyReportPanel from './MoneyReportPanel';
import FlowReportPanel from './FlowReportPanel';
import ReportControls from './ReportControls';
import SectionBoundary from '../common/SectionBoundary';
import ExportMenu from './ExportMenu';
import { PageHeader, Button, Badge } from '../ui';
import './performance-report.css';
import './executive-summary.css';

// Ordered from executive overview -> decisions -> revenue & team -> marketing & stock -> ops & targets
const BASE_TABS = [
  { id: 'summary', icon: LayoutDashboard, ar: 'الملخص', en: 'Summary', q_ar: 'الشغل ماشي إزاي؟', q_en: 'How is the business doing?' },
  { id: 'sales', icon: Banknote, ar: 'المبيعات والفلوس', en: 'Sales & money', q_ar: 'بنبيع قد إيه وبنكسب كام؟', q_en: 'How much are we selling and earning?' },
  { id: 'team', icon: Users, ar: 'الفريق والبياعين', en: 'Team & sellers', q_ar: 'مين محتاج دعم ومين متأخر؟', q_en: 'Who needs support or is replying late?' },
  { id: 'marketing', icon: Megaphone, ar: 'التسويق والحملات', en: 'Marketing & ads', q_ar: 'أنهي مصدر وحملة تستاهل فلوسها؟', q_en: 'Which channel and campaign pays off?' },
  { id: 'stock', icon: Building, ar: 'العقارات والطلب', en: 'Stock & demand', q_ar: 'عندنا اللي العملاء عايزينه؟', q_en: 'Do we have what buyers want?' },
  { id: 'flow', icon: Hourglass, ar: 'تدفق الشغل', en: 'Workflow', q_ar: 'فين الشغل واقف؟', q_en: 'Where is work getting stuck?' },
  { id: 'org', icon: Network, ar: 'الهيكل والسعة', en: 'Structure & capacity', q_ar: 'مين شايل إيه؟', q_en: 'Who owns what and at what load?' },
  { id: 'kpi', icon: Gauge, ar: 'المؤشرات', en: 'KPIs', q_ar: 'إحنا قريبين من معايير الأداء؟', q_en: 'Are we hitting our benchmarks?' },
  { id: 'goals', icon: Target, ar: 'الأهداف', en: 'Goals', q_ar: 'هنوصل لهدف الشهر؟', q_en: 'Will we hit this month\'s target?' },
  { id: 'risk', icon: ShieldAlert, ar: 'الخسارة والمخاطر', en: 'Losses & risk', q_ar: 'بنخسر عملاء ليه؟', q_en: 'Why are we losing leads?' }
];

// Founder-only: placed right after Summary as the executive command center
const DECISIONS_TAB = {
  id: 'decisions',
  icon: Compass,
  ar: 'مركز القرار',
  en: 'Decisions',
  q_ar: 'إيه أهم قرار محتاج آخده دلوقتي؟',
  q_en: 'What is the most important decision right now?'
};

const LEGACY = { money: 'sales', portfolio: 'stock', demand: 'stock', calls: 'team', lost: 'risk' };
const NO_RANGE = new Set(['goals', 'flow', 'org', 'kpi', 'decisions']);

const LINKS = [
  { tab: 'agents', icon: Trophy, ar: 'فريق المبيعات والعمولات', en: 'Sales team & commissions', sub_ar: 'ترتيب البياعين وأهدافهم', sub_en: 'Salesperson rankings and targets' },
  { tab: 'financials', icon: Calculator, ar: 'المالية والأقساط', en: 'Financials & installments', sub_ar: 'التحصيل والالتزامات', sub_en: 'Collections and obligations' }
];

function readInitialParams(allowedIds) {
  try {
    const sp = new URLSearchParams(window.location.search);
    const rawTab = sp.get('rtab');
    const mapped = LEGACY[rawTab] || rawTab;
    const tab = allowedIds.has(mapped) ? mapped : 'summary';
    const preset = sp.get('rpreset') || '30';
    const mode = sp.get('rmode') || 'previous';
    const custom = { from: sp.get('rfrom') || '', to: sp.get('rto') || '' };
    return { tab, preset, mode, custom };
  } catch {
    return { tab: 'summary', preset: '30', mode: 'previous', custom: { from: '', to: '' } };
  }
}

/** «مركز التقارير»: one place and one date range / comparison for every report (managers) */
export default function ReportsHub({
  leads = [],
  coverage = null,
  properties = [],
  demands = [],
  intake = [],
  members = [],
  me,
  canManage = false,
  canExport = false,
  seesPhones = false,
  areaNames = {},
  lang = 'ar',
  isFounder = false,
  canSeeMoney = false,
  onOpenTab,
  onOpenLead,
  onConvertToProperty = null,
  triggerToast
}) {
  const isAr = lang !== 'en';
  const L = (ar, en) => (isAr ? ar : en);
  const TABS = useMemo(() => (
    isFounder ? [BASE_TABS[0], DECISIONS_TAB, ...BASE_TABS.slice(1)] : BASE_TABS
  ), [isFounder]);
  const allowedIds = useMemo(() => new Set(TABS.map((t) => t.id)), [TABS]);
  const areas = useMemo(() => getAreas(), []);

  const [initial] = useState(() => readInitialParams(new Set([DECISIONS_TAB.id, ...BASE_TABS.map((t) => t.id)])));
  const [now, setNow] = useState(() => Date.now());
  const [tab, setTab] = useState(() => (allowedIds.has(initial.tab) ? initial.tab : 'summary'));
  const [preset, setPreset] = useState(initial.preset);
  const [custom, setCustom] = useState(initial.custom);
  const [mode, setMode] = useState(initial.mode);

  const range = useMemo(() => resolveRange(preset, now, custom), [preset, now, custom]);
  const prevRange = useMemo(() => comparisonRange(range, mode, { now, rolling: isRolling(preset) }), [range, mode, now, preset]);
  const ctl = { preset, setPreset, custom, setCustom, mode, setMode };
  const current = TABS.find((t) => t.id === tab) || TABS[0];
  const Go = isAr ? ChevronLeft : ChevronRight;
  const bodyRef = useRef(null);

  // Keep `now` fresh when the user returns to the tab after > 60s
  useEffect(() => {
    const refreshIfStale = () => {
      if (document.visibilityState === 'visible') {
        setNow((prev) => (Date.now() - prev > 60_000 ? Date.now() : prev));
      }
    };
    document.addEventListener('visibilitychange', refreshIfStale);
    window.addEventListener('focus', refreshIfStale);
    return () => {
      document.removeEventListener('visibilitychange', refreshIfStale);
      window.removeEventListener('focus', refreshIfStale);
    };
  }, []);

  // Sync active tab and date range with URL search params for refresh & sharing
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('rtab', tab);
      if (!NO_RANGE.has(tab)) {
        url.searchParams.set('rpreset', preset);
        url.searchParams.set('rmode', mode);
        if (preset === 'custom' && custom.from) url.searchParams.set('rfrom', custom.from);
        else url.searchParams.delete('rfrom');
        if (preset === 'custom' && custom.to) url.searchParams.set('rto', custom.to);
        else url.searchParams.delete('rto');
      } else {
        url.searchParams.delete('rpreset');
        url.searchParams.delete('rmode');
        url.searchParams.delete('rfrom');
        url.searchParams.delete('rto');
      }
      window.history.replaceState(null, '', url.toString());
    } catch { /* ignore in non-browser environments */ }
  }, [tab, preset, mode, custom]);

  const isPartialCoverage = Boolean(coverage && (!coverage.complete || coverage.failed));

  const exportRowsNow = () => {
    const rows = [
      row(
        'التقرير',
        isAr ? current.ar : current.en,
        NO_RANGE.has(tab) ? '' : rangeText(range),
        prevRange && !NO_RANGE.has(tab) ? `مقابل ${rangeText(prevRange)}${prevRange.until ? ' (لحد نفس الساعة)' : ''}` : ''
      )
    ];
    if (isPartialCoverage) {
      rows.push(row(
        'تنبيه تغطية البيانات',
        'بيانات جزئية',
        `${coverage.count.toLocaleString('en-US')} عميل فقط`,
        'الأرقام محسوبة على جزء من العملاء وقد تكون أقل من الحقيقة'
      ));
    }
    rows.push(...collectReport(bodyRef.current, isAr ? current.ar : current.en));
    return rows;
  };

  const withTransition = (update) => {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced || !document.startViewTransition) { update(); return; }
    document.startViewTransition(() => flushSync(update));
  };
  const changeTab = (id) => { if (id !== tab) withTransition(() => setTab(id)); };

  // Saved views (stored locally on this device)
  const [views, setViews] = useState(() => loadViews());
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [confirmRemoveId, setConfirmRemoveId] = useState(null);

  const applyView = (v) => {
    withTransition(() => {
      const next = LEGACY[v.tab] || v.tab;
      setTab(allowedIds.has(next) ? next : 'summary');
      setPreset(v.preset || '30');
      setCustom(v.custom?.from ? v.custom : { from: '', to: '' });
      setMode(v.mode || 'previous');
    });
  };

  const addView = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    setViews(saveView({ name, tab, preset, custom, mode }));
    setName('');
    setNaming(false);
    triggerToast?.(L('اتحفظ العرض على هذا الجهاز', 'View saved on this device'), 'success');
  };

  const copyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      triggerToast?.(L('اتنسخ رابط التقرير', 'Report link copied'), 'success');
    } catch {
      triggerToast?.(L('معرفناش ننسخ الرابط', 'Could not copy link'), 'error');
    }
  };

  const updatedTime = new Date(now).toLocaleTimeString(isAr ? 'ar-EG-u-nu-latn' : 'en-US', {
    hour: '2-digit',
    minute: '2-digit'
  });

  const scrollToSection = (id) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <section className="pr-panel pr-hub" dir={isAr ? 'rtl' : 'ltr'}>
      <PageHeader
        title={L('مركز التقارير', 'Reports Center')}
        description={L(
          `${current.q_ar} — اضغط على أي رقم تشوف العملاء اللي وراه.`,
          `${current.q_en} — Tap any number to inspect the underlying clients.`
        )}
        actions={(
          <div className="pr-hub__actions">
            <Button
              variant="secondary"
              size="sm"
              icon={<RefreshCw size={15} aria-hidden="true" />}
              onClick={() => {
                setNow(Date.now());
                triggerToast?.(L('تم تحديث التوقيت', 'Timestamp refreshed'), 'info');
              }}
              title={L('تحديث التوقيت والبيانات', 'Refresh timestamp')}
            >
              {L('تحديث', 'Refresh')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              icon={<Link2 size={15} aria-hidden="true" />}
              onClick={copyShareLink}
              title={L('نسخ رابط هذا التقرير', 'Copy link to this report')}
            >
              {L('نسخ الرابط', 'Copy link')}
            </Button>
            {canExport && (
              <>
                <ExportMenu
                  getRows={exportRowsNow}
                  baseName={`1Line_Report_${tab}`}
                  sheetName="Report"
                  label={L('تصدير', 'Export')}
                  onDone={(f, ok) => triggerToast?.(ok ? L('اتصدّر التقرير', 'Exported') : L('التصدير ما نجحش', 'Export failed'), ok ? 'success' : 'error')}
                />
                <Button variant="secondary" size="sm" icon={<Printer size={15} aria-hidden="true" />} onClick={() => window.print()}>
                  {L('طباعة / PDF', 'Print / PDF')}
                </Button>
              </>
            )}
          </div>
        )}
      />

      <div className="pr-tabs-wrap">
        <div className="pr-tabs" role="tablist" aria-label={L('أقسام التقارير', 'Report sections')}>
          {TABS.map((t) => {
            const Icon = t.icon;
            const isDecisions = t.id === 'decisions';
            return (
              <button
                key={t.id}
                id={`pr-tab-${t.id}`}
                aria-controls={`pr-panel-${t.id}`}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                className={`${tab === t.id ? 'is-on' : ''} ${isDecisions ? 'pr-tabs__featured' : ''}`.trim()}
                onClick={() => changeTab(t.id)}
              >
                <Icon size={16} aria-hidden="true" />
                <span>{isAr ? t.ar : t.en}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="pr-status-bar">
        {coverage && (
          isPartialCoverage ? (
            <div className="pr-coverage-alert ui-tone-warning" role="status">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>
                {coverage.loading
                  ? L('جاري تحميل كل العملاء… الأرقام الحالية مبدئية.', 'Loading all leads… numbers are preliminary.')
                  : L(
                    `تنبيه: التقرير محسوب من ${coverage.count.toLocaleString('en-US')} عميل فقط وليس كل قاعدة البيانات، قد تكون الأرقام أقل من الحقيقة.`,
                    `Partial data: computed from ${coverage.count.toLocaleString('en-US')} leads only; figures may be lower than actual.`
                  )}
              </span>
            </div>
          ) : (
            <p className="pr-coverage" role="status">
              {L(`مغطّي كل العملاء (${coverage.count.toLocaleString('en-US')})`, `Covers all ${coverage.count.toLocaleString('en-US')} leads`)}
            </p>
          )
        )}
        <span className="pr-updated">
          {L(`آخر تحديث: ${updatedTime}`, `Updated: ${updatedTime}`)}
        </span>
      </div>

      {!NO_RANGE.has(tab) && <ReportControls ctl={ctl} range={range} prevRange={prevRange} now={now} isAr={isAr} />}

      {(views.length > 0 || naming) ? (
        <div className="rv" role="group" aria-label={L('العروض المحفوظة', 'Saved views')}>
          <span className="rv__label" title={L('محفوظة على هذا الجهاز فقط', 'Saved on this device only')}>
            <Bookmark size={14} aria-hidden="true" /> {L('عروضي:', 'My views:')}
          </span>
          {views.map((v) => (
            <span key={v.id} className="rv__chip">
              <button type="button" onClick={() => applyView(v)}>{v.name}</button>
              {confirmRemoveId === v.id ? (
                <button
                  type="button"
                  className="rv__confirm"
                  aria-label={L(`تأكيد مسح «${v.name}»`, `Confirm remove ${v.name}`)}
                  onClick={() => { setViews(removeView(v.id)); setConfirmRemoveId(null); }}
                >
                  <Check size={12} aria-hidden="true" /> {L('تأكيد؟', 'Sure?')}
                </button>
              ) : (
                <button
                  type="button"
                  aria-label={L(`امسح «${v.name}»`, `Remove ${v.name}`)}
                  onClick={() => setConfirmRemoveId(v.id)}
                >
                  <X size={12} aria-hidden="true" />
                </button>
              )}
            </span>
          ))}
          {naming ? (
            <form className="rv__form" onSubmit={addView}>
              <input
                autoFocus
                value={name}
                maxLength={40}
                onChange={(e) => setName(e.target.value)}
                placeholder={L('اسم العرض: أداء الشهر', 'View name')}
                aria-label={L('اسم العرض', 'View name')}
              />
              <button type="submit" className="rv__add">{L('احفظ', 'Save')}</button>
              <button type="button" className="rv__add" onClick={() => { setNaming(false); setName(''); }}>{L('إلغاء', 'Cancel')}</button>
            </form>
          ) : (
            <button type="button" className="rv__add" onClick={() => setNaming(true)}>
              <Plus size={14} aria-hidden="true" /> {L('احفظ العرض ده', 'Save this view')}
            </button>
          )}
        </div>
      ) : (
        <div className="rv rv--compact">
          <button type="button" className="rv__add" onClick={() => setNaming(true)} title={L('احفظ التاب والفترة على هذا الجهاز', 'Save tab & dates on this device')}>
            <Bookmark size={14} aria-hidden="true" /> {L('احفظ العرض ده', 'Save this view')}
          </button>
        </div>
      )}

      <div ref={bodyRef} id={`pr-panel-${tab}`} role="tabpanel" aria-labelledby={`pr-tab-${tab}`} className="pr-hub__body">
        <SectionBoundary name={`report:${tab}`} resetKey={tab} isAr={isAr}>
          {tab === 'decisions' && (
            <DecisionCenterPanel
              leads={leads}
              properties={properties}
              demands={demands}
              members={members}
              me={me}
              lang={lang}
              onJumpTab={changeTab}
              canManage={canManage}
              triggerToast={triggerToast}
            />
          )}
          {tab === 'summary' && (
            <ExecutiveSummaryPanel
              leads={leads}
              properties={properties}
              range={range}
              prevRange={prevRange}
              now={now}
              lang={lang}
              onOpenLead={onOpenLead}
              triggerToast={triggerToast}
            />
          )}
          {tab === 'sales' && (
            <>
              <PerformanceReportPanel leads={leads} lang={lang} range={range} prevRange={prevRange} now={now} canExport={canExport} hide={['team', 'sources']} />
              <section className="xs-card" aria-labelledby="hub-money">
                <div className="pr-sec-head">
                  <h2 id="hub-money" className="xs-h">{L('الفلوس: الإعلانات والعمولات والمتوقع', 'Money: ads, commission and forecast')}</h2>
                  <Badge tone="info">{L('كل الوقت (تراكمي)', 'All time')}</Badge>
                </div>
                <MoneyReportPanel canSeeMoney={canSeeMoney} leads={leads} lang={lang} onOpenTab={onOpenTab} now={now} />
              </section>
            </>
          )}
          {tab === 'team' && (
            <>
              <TeamReportPanel leads={leads} range={range} prevRange={prevRange} now={now} lang={lang} />
              <section className="xs-card" aria-label={L('أداء البياعين التفصيلي', 'Seller performance details')}>
                <SellerReportPanel leads={leads} lang={lang} externalRange={range} />
              </section>
            </>
          )}
          {tab === 'marketing' && (
            <>
              <section className="xs-card" aria-labelledby="hub-mk-monthly">
                <div className="pr-sec-head">
                  <h2 id="hub-mk-monthly" className="xs-h">{L('الأداء الشهري والتكلفة', 'Monthly performance & spend')}</h2>
                  <Badge tone="info">{L('آخر ٦ شهور', 'Last 6 months')}</Badge>
                </div>
                <MarketingMonthlyPanel leads={leads} lang={lang} canManage={canManage} triggerToast={triggerToast} />
              </section>
              <MarketingReportPanel leads={leads} range={range} now={now} lang={lang} onOpenTab={onOpenTab} />
              <details className="xs-card pr-collapse">
                <summary className="pr-collapse__sum">
                  <span>{L('تقرير الحملات التفصيلي (UTM و Meta Ads)', 'Detailed campaign report (UTM & Meta Ads)')}</span>
                  <Badge tone="accent">{L('حسب الفترة المختارة', 'Follows selected period')}</Badge>
                </summary>
                <div className="pr-collapse__body">
                  <CampaignReportPanel
                    leads={leads}
                    properties={properties}
                    lang={lang}
                    seesPhones={seesPhones}
                    triggerToast={triggerToast}
                    externalRange={range}
                  />
                </div>
              </details>
            </>
          )}
          {tab === 'stock' && (
            <>
              <nav className="pr-jump-bar" aria-label={L('فهرس القسم', 'Section index')}>
                <button type="button" onClick={() => scrollToSection('stock-gaps')}>{L('فرص وسد العجز', 'Supply gaps')}</button>
                <button type="button" onClick={() => scrollToSection('stock-deep')}>{L('التقادم والأسعار', 'Aging & CMA')}</button>
                <button type="button" onClick={() => scrollToSection('stock-portfolio')}>{L('حركة المخزون', 'Portfolio')}</button>
                <button type="button" onClick={() => scrollToSection('stock-demand')}>{L('الطلبات', 'Demands')}</button>
              </nav>
              <div id="stock-gaps" className="pr-stock-sec">
                <div className="pr-sec-head">
                  <Badge tone="neutral">{L('الوضع الحالي (لحظي)', 'Live snapshot')}</Badge>
                </div>
                <SupplyGapOpportunityPanel
                  properties={properties}
                  leads={leads}
                  demands={demands}
                  areas={areas}
                  lang={lang}
                  seesPhones={seesPhones}
                  onConvertToProperty={onConvertToProperty}
                  onOpenLead={onOpenLead}
                  triggerToast={triggerToast}
                />
              </div>
              <div id="stock-deep" className="pr-stock-sec">
                <div className="pr-sec-head">
                  <Badge tone="neutral">{L('الوضع الحالي (لحظي)', 'Live snapshot')}</Badge>
                </div>
                <PropertyDeepReportsPanel properties={properties} leads={leads} lang={lang} seesPhones={seesPhones} triggerToast={triggerToast} />
              </div>
              <div id="stock-portfolio" className="pr-stock-sec">
                <div className="pr-sec-head">
                  <Badge tone="primary">{L('حسب الفترة المختارة', 'Selected period')}</Badge>
                </div>
                <OperationsReportsPanel part="portfolio" properties={properties} areaNames={areaNames} range={range} prevRange={prevRange} now={now} lang={lang} />
              </div>
              <div id="stock-demand" className="pr-stock-sec">
                <div className="pr-sec-head">
                  <Badge tone="primary">{L('حسب الفترة المختارة', 'Selected period')}</Badge>
                </div>
                <OperationsReportsPanel part="demand" demands={demands} intake={intake} areaNames={areaNames} range={range} prevRange={prevRange} now={now} lang={lang} />
              </div>
            </>
          )}
          {tab === 'flow' && <FlowReportPanel leads={leads} lang={lang} onOpenLead={onOpenLead} />}
          {tab === 'org' && <OrgCapacityPanel leads={leads} members={members} me={me} lang={lang} canManage={canManage} triggerToast={triggerToast} />}
          {tab === 'kpi' && <KpiScorecardPanel leads={leads} members={members} me={me} canManage={canManage} lang={lang} triggerToast={triggerToast} />}
          {tab === 'goals' && <GoalsPanel leads={leads} members={members} me={me} canManage={canManage} lang={lang} triggerToast={triggerToast} />}
          {tab === 'risk' && <LostReportPanel leads={leads} range={range} prevRange={prevRange} lang={lang} onOpenLead={onOpenLead} />}
        </SectionBoundary>
      </div>

      {onOpenTab && (
        <div className="pr-block">
          <h3>{L('تقارير تانية', 'More reports')}</h3>
          <ul className="pr-links">
            {LINKS.map((l) => {
              const Icon = l.icon;
              return (
                <li key={l.tab}>
                  <button type="button" onClick={() => onOpenTab(l.tab)}>
                    <Icon size={18} aria-hidden="true" />
                    <span><b>{L(l.ar, l.en)}</b><small>{L(l.sub_ar, l.sub_en)}</small></span>
                    <Go size={16} aria-hidden="true" className="pr-links__go" />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
