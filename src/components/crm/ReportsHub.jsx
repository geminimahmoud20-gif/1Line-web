import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  Users, Building, Target, ShieldAlert, Megaphone,
  Banknote, LayoutDashboard, X, Bookmark, MoreHorizontal, Maximize2, Minimize2,
  Printer, Hourglass, Network, Gauge, Compass, RefreshCw, Link2, AlertTriangle, Check, FileSpreadsheet, FileText
} from 'lucide-react';
import { resolveRange, comparisonRange, isRolling, rangeText } from '../../utils/reportPeriods';
import { loadViews, saveView, removeView } from '../../utils/reportViews';
import { collectReport, row } from '../../utils/reportExport';
import { exportRows } from '../../utils/transfer/exportTable';
import { auditDataExport } from '../../utils/contactAudit';
import { getAreas } from '../../utils/areasData';
import PerformanceReportPanel from './PerformanceReportPanel';
import ExecutiveSummaryPanel from './ExecutiveSummaryPanel';
import TeamReportPanel from './TeamReportPanel';
import ActivityReport from './ActivityReport';
import YearPlan from './YearPlan';
import YearSales from './YearSales';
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
import ReportTabs from './ReportTabs';
import ReportFold from './ReportFold';
import SectionBoundary from '../common/SectionBoundary';
import { Button, IconButton, Input, Modal, Badge, KpiRow, Skeleton } from '../ui';
import './performance-report.css';
import './executive-summary.css';
import { useReportMotion } from '../../hooks/useReportMotion';
import './report-motion.css';

// Ordered from executive overview -> decisions -> revenue & team -> marketing & stock -> ops & targets
const BASE_TABS = [
  { id: 'summary', icon: LayoutDashboard, ar: 'الملخص', en: 'Summary', q_ar: 'الشغل ماشي إزاي؟', q_en: 'How is the business doing?' },
  { id: 'sales', icon: Banknote, short_ar: 'المبيعات', short_en: 'Sales', ar: 'المبيعات والفلوس', en: 'Sales & money', q_ar: 'بنبيع قد إيه وبنكسب كام؟', q_en: 'How much are we selling and earning?' },
  { id: 'team', icon: Users, short_ar: 'الفريق', short_en: 'Team', ar: 'الفريق والبياعين', en: 'Team & sellers', q_ar: 'مين محتاج دعم ومين متأخر؟', q_en: 'Who needs support or is replying late?' },
  { id: 'marketing', icon: Megaphone, short_ar: 'التسويق', short_en: 'Marketing', ar: 'التسويق والحملات', en: 'Marketing & ads', q_ar: 'أنهي مصدر وحملة تستاهل فلوسها؟', q_en: 'Which channel and campaign pays off?' },
  { id: 'stock', icon: Building, short_ar: 'العقارات', short_en: 'Stock', ar: 'العقارات والطلب', en: 'Stock & demand', q_ar: 'عندنا اللي العملاء عايزينه؟', q_en: 'Do we have what buyers want?' },
  { id: 'flow', icon: Hourglass, short_ar: 'التدفق', short_en: 'Workflow', ar: 'تدفق الشغل', en: 'Workflow', q_ar: 'فين الشغل واقف؟', q_en: 'Where is work getting stuck?' },
  { id: 'org', icon: Network, short_ar: 'الهيكل', short_en: 'Structure', ar: 'الهيكل والسعة', en: 'Structure & capacity', q_ar: 'مين شايل إيه؟', q_en: 'Who owns what and at what load?' },
  { id: 'kpi', icon: Gauge, ar: 'المؤشرات', en: 'KPIs', q_ar: 'إحنا قريبين من معايير الأداء؟', q_en: 'Are we hitting our benchmarks?' },
  { id: 'goals', icon: Target, ar: 'الأهداف', en: 'Goals', q_ar: 'هنوصل لهدف الشهر؟', q_en: 'Will we hit this month\'s target?' },
  { id: 'risk', icon: ShieldAlert, short_ar: 'الخسارة', short_en: 'Losses', ar: 'الخسارة والمخاطر', en: 'Losses & risk', q_ar: 'بنخسر عملاء ليه؟', q_en: 'Why are we losing leads?' }
];

// Founder-only: placed right after Summary as the executive command center
const DECISIONS_TAB = {
  id: 'decisions',
  icon: Compass,
  short_ar: 'القرار',
  short_en: 'Decide',
  ar: 'مركز القرار',
  en: 'Decisions',
  q_ar: 'إيه أهم قرار محتاج آخده دلوقتي؟',
  q_en: 'What is the most important decision right now?'
};

const LEGACY = { money: 'sales', portfolio: 'stock', demand: 'stock', calls: 'team', lost: 'risk' };
const NO_RANGE = new Set(['goals', 'flow', 'org', 'kpi', 'decisions']);

function readInitialParams(allowedIds) {
  try {
    const sp = new URLSearchParams(window.location.search);
    const rawTab = sp.get('rtab');
    const mapped = LEGACY[rawTab] || rawTab;
    const tab = allowedIds.has(mapped) ? mapped : 'summary';
    const preset = sp.get('rpreset') || '30';
    const mode = sp.get('rmode') || 'previous';
    const custom = { from: sp.get('rfrom') || '', to: sp.get('rto') || '' };
    const side = sp.get('rside') === 'seller' ? 'seller' : 'buyer';
    return { tab, preset, mode, custom, side };
  } catch {
    return { tab: 'summary', preset: '30', mode: 'previous', custom: { from: '', to: '' }, side: 'buyer' };
  }
}

/** The shape of a report while the first clients arrive: same tiles, same places, so nothing jumps */
function ReportSkeleton({ label }) {
  return (
    <div className="xs" role="status" aria-label={label}>
      <KpiRow>{[1, 2, 3, 4].map((i) => <div key={i} className="ui-kpi pr-skeleton"><Skeleton width="55%" height={14} /><Skeleton width="40%" height={28} /><Skeleton width="65%" height={12} /></div>)}</KpiRow>
      <div className="xs-card pr-skeleton"><Skeleton width="40%" height={20} /><Skeleton lines={5} height={16} /></div>
    </div>
  );
}

/** «مركز التقارير»: one place and one date range / comparison for every report (managers) */
export default function ReportsHub({
  leads = [],
  coverage = null,
  onRefresh = null,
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
  const [side, setSide] = useState(initial.side); // buyers or owners, kept from tab to tab

  const range = useMemo(() => resolveRange(preset, now, custom), [preset, now, custom]);
  const prevRange = useMemo(() => comparisonRange(range, mode, { now, rolling: isRolling(preset) }), [range, mode, now, preset]);
  const ctl = { preset, setPreset, custom, setCustom, mode, setMode };
  const current = TABS.find((t) => t.id === tab) || TABS[0];
  const bodyRef = useRef(null);

  // Keep `now` fresh: every minute while the page is open, and at once when the user returns to it
  useEffect(() => {
    const refreshIfStale = () => {
      if (document.visibilityState === 'visible') {
        setNow((prev) => (Date.now() - prev > 60_000 ? Date.now() : prev));
      }
    };
    document.addEventListener('visibilitychange', refreshIfStale);
    window.addEventListener('focus', refreshIfStale);
    const clock = setInterval(refreshIfStale, 61_000);
    return () => {
      clearInterval(clock);
      document.removeEventListener('visibilitychange', refreshIfStale);
      window.removeEventListener('focus', refreshIfStale);
    };
  }, []);

  // Sync active tab and date range with URL search params for refresh & sharing
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('rtab', tab);
      if (side === 'seller') url.searchParams.set('rside', side);
      else url.searchParams.delete('rside');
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
  }, [tab, preset, mode, custom, side]);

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

  // Clients arrive by themselves when the live list holds everyone; otherwise «تحديث» reads what changed and says how it went
  const [refreshing, setRefreshing] = useState(false);
  const firstLoad = Boolean(coverage?.loading) && leads.length === 0; // zeros would read as real numbers
  const busy = refreshing || Boolean(coverage?.loading);
  useReportMotion(bodyRef, `${tab}:${side}:${firstLoad}`);
  const refresh = async () => {
    setRefreshing(true);
    const res = await onRefresh();
    setRefreshing(false);
    setNow(Date.now());
    triggerToast?.(res?.ok ? L('البيانات اتحدّثت', 'Data is up to date') : L('التحديث ما نجحش، والأرقام من آخر مرة', 'Refresh failed; numbers are from the last read'), res?.ok ? 'success' : 'error');
  };
  const updatedTime = new Date(coverage?.at || now).toLocaleTimeString(isAr ? 'ar-EG-u-nu-latn' : 'en-US', { hour: '2-digit', minute: '2-digit' });
  const status = busy ? L('بيحمّل البيانات…', 'Loading data…') : onRefresh ? L(`آخر تحديث ${updatedTime}`, `Updated ${updatedTime}`) : L(`بيتحدّث لوحده · ${updatedTime}`, `Updates by itself · ${updatedTime}`);

  const [menu, setMenu] = useState(false);
  const fromMenu = (action) => { setMenu(false); action(); };
  const exportAs = async (format) => {
    try {
      const rows = exportRowsNow();
      await exportRows(rows, { format, baseName: `1Line_Report_${tab}`, sheetName: 'Report' });
      auditDataExport(`1Line_Report_${tab}`, format, rows.length);
      triggerToast?.(L('اتصدّر التقرير', 'Exported'), 'success');
    } catch (e) {
      console.error('Export failed', e);
      triggerToast?.(L('التصدير ما نجحش', 'Export failed'), 'error');
    }
  };
  // Printed as a whole: the closed parts open for the print and close again after it
  useEffect(() => {
    let opened = [];
    const before = () => { opened = [...(bodyRef.current?.querySelectorAll('details:not([open])') || [])]; opened.forEach((d) => { d.open = true; }); };
    const after = () => { opened.forEach((d) => { d.open = false; }); opened = []; };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => { window.removeEventListener('beforeprint', before); window.removeEventListener('afterprint', after); };
  }, []);

  const scrollToSection = (id) => {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    document.getElementById(id)?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  };

  const [focusMode, setFocusMode] = useState(false);
  const statusTooltip = `${status}${coverage?.complete && !coverage.failed ? L(` · كل العملاء (${coverage.count.toLocaleString('en-US')})`, ` · all ${coverage.count.toLocaleString('en-US')} clients`) : ''}`;

  return (
    <section className={`pr-panel pr-hub ${focusMode ? 'is-focus' : ''}`} dir={isAr ? 'rtl' : 'ltr'}>
      <header className="pr-topbar" aria-label={L('شريط التقارير', 'Reports navigation')}>
        <div className="pr-topbar__tabs">
          <ReportTabs tabs={TABS} value={tab} onChange={changeTab} isAr={isAr} />
        </div>
        <div className="pr-topbar__actions">
          <span className="pr-topbar__meta" role="status" title={statusTooltip}>
            {coverage?.complete && !coverage.failed ? L(`${coverage.count.toLocaleString('en-US')} عميل`, `${coverage.count.toLocaleString('en-US')} leads`) : status}
          </span>
          {onRefresh && (
            <IconButton
              variant="ghost"
              size="sm"
              label={L(`تحديث (${statusTooltip})`, `Refresh (${statusTooltip})`)}
              icon={<RefreshCw size={16} className={busy ? 'pr-spin' : ''} />}
              onClick={refresh}
              disabled={busy}
            />
          )}
          <IconButton
            variant={focusMode ? 'primary' : 'ghost'}
            size="sm"
            label={focusMode ? L('إنهاء وضع التركيز', 'Exit focus mode') : L('وضع التركيز (ملء الشاشة)', 'Focus mode')}
            icon={focusMode ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            onClick={() => setFocusMode((v) => !v)}
          />
          <IconButton
            variant="ghost"
            size="sm"
            label={L('خيارات التقرير', 'Report options')}
            icon={<MoreHorizontal size={18} />}
            aria-haspopup="dialog"
            onClick={() => setMenu(true)}
          />
        </div>
      </header>

      {isPartialCoverage && (
        <div className="pr-coverage-alert ui-tone-warning" role="status">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>
            {coverage.loading
              ? L('جاري تحميل كل العملاء… الأرقام الحالية مبدئية.', 'Loading all clients… numbers are preliminary.')
              : L(
                `الأرقام دي من ${coverage.count.toLocaleString('en-US')} عميل بس، مش كل العملاء، فممكن تكون أقل من الحقيقة.`,
                `Partial data: computed from ${coverage.count.toLocaleString('en-US')} clients only; figures may be lower than actual.`
              )}
          </span>
          {!coverage.loading && onRefresh && <Button size="sm" variant="secondary" loading={busy} onClick={refresh}>{L('حاول تاني', 'Try again')}</Button>}
        </div>
      )}

      {tab !== 'goals' && (() => {
        const TabIcon = current.icon;
        return (
          <div className="pr-exec-head" aria-label={L('رأس التقرير', 'Report header')}>
            <div className="pr-exec-head__start">
              <span className="pr-exec-head__icon" aria-hidden="true"><TabIcon size={20} /></span>
              <div className="pr-exec-head__titles">
                <h2 className="pr-exec-head__title">{L(current.ar, current.en)}</h2>
                <p className="pr-exec-head__sub">
                  {L(current.q_ar, current.q_en)}
                  {!NO_RANGE.has(tab) && (
                    <span className="pr-exec-head__range">
                      {' · '}<b>{rangeText(range, isAr)}</b>
                      {prevRange && <span className="pr-range__vs"> · {L('مقابل', 'vs')} {rangeText(prevRange, isAr)}</span>}
                    </span>
                  )}
                </p>
              </div>
            </div>
            <div className="pr-exec-head__end">
              {!NO_RANGE.has(tab) && <ReportControls ctl={ctl} range={range} prevRange={prevRange} now={now} isAr={isAr} inline />}
              {canExport && (
                <div className="pr-exec-head__exports">
                  <button type="button" className="pr-topbar__pdf" onClick={() => exportAs('excel')} title={L('تصدير Excel', 'Export to Excel')}>
                    <FileSpreadsheet size={14} aria-hidden="true" />
                    <span>Excel</span>
                  </button>
                  <button type="button" className="pr-topbar__pdf" onClick={() => window.print()} title={L('طباعة أو حفظ التقرير كـ PDF', 'Print or save report as PDF')}>
                    <Printer size={14} aria-hidden="true" />
                    <span>PDF</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      <Modal open={menu} onClose={() => { setMenu(false); setConfirmRemoveId(null); }} title={L('خيارات التقرير', 'Report options')} size="sm" closeLabel={L('إغلاق', 'Close')}>
        <ul className="pr-menu">
          <li><button type="button" onClick={() => fromMenu(copyShareLink)}><Link2 size={20} aria-hidden="true" /><span><b>{L('نسخ الرابط', 'Copy link')}</b><small>{L('بنفس التقرير والفترة', 'Same report and period')}</small></span></button></li>
          <li><button type="button" onClick={() => fromMenu(() => setNaming(true))}><Bookmark size={20} aria-hidden="true" /><span><b>{L('احفظ العرض ده', 'Save this view')}</b><small>{L('على هذا الجهاز بس', 'On this device only')}</small></span></button></li>
          {canExport && (
            <>
              <li><button type="button" onClick={() => fromMenu(() => exportAs('excel'))}><FileSpreadsheet size={20} aria-hidden="true" /><span><b>{L('تصدير Excel', 'Export to Excel')}</b></span></button></li>
              <li><button type="button" onClick={() => fromMenu(() => exportAs('csv'))}><FileText size={20} aria-hidden="true" /><span><b>{L('تصدير CSV', 'Export to CSV')}</b></span></button></li>
              {/* After the sheet has slid away, so it is not on the paper */}
              <li><button type="button" onClick={() => fromMenu(() => setTimeout(() => window.print(), 400))}><Printer size={20} aria-hidden="true" /><span><b>{L('طباعة أو PDF', 'Print or PDF')}</b></span></button></li>
            </>
          )}
        </ul>
        {views.length > 0 && (
          <>
            <h3 className="xs-h">{L('عروضي المحفوظة', 'My saved views')}</h3>
            <ul className="pr-menu pr-menu--views">
              {views.map((v) => (
                <li key={v.id}>
                  <button type="button" onClick={() => fromMenu(() => applyView(v))}><span><b>{v.name}</b></span></button>
                  {confirmRemoveId === v.id
                    ? <Button size="sm" variant="danger" icon={<Check size={16} aria-hidden="true" />} onClick={() => { setViews(removeView(v.id)); setConfirmRemoveId(null); }}>{L('امسح', 'Remove')}</Button>
                    : <IconButton label={L(`امسح «${v.name}»`, `Remove ${v.name}`)} icon={<X size={16} />} onClick={() => setConfirmRemoveId(v.id)} />}
                </li>
              ))}
            </ul>
          </>
        )}
      </Modal>
      <Modal open={naming} onClose={() => { setNaming(false); setName(''); }} title={L('احفظ العرض ده', 'Save this view')} size="sm" closeLabel={L('إغلاق', 'Close')}>
        <form className="pr-dates" onSubmit={addView}>
          <Input data-autofocus label={L('اسم العرض', 'View name')} value={name} maxLength={40} required placeholder={L('أداء الشهر', 'This month')} onChange={(e) => setName(e.target.value)} />
          <Button type="submit" block>{L('احفظ', 'Save')}</Button>
        </form>
      </Modal>

      <div ref={bodyRef} id={`pr-panel-${tab}`} role="tabpanel" aria-labelledby={`pr-tab-${tab}`} className="pr-hub__body">
        {tab !== 'goals' && (
          <div className="pr-print-head" aria-hidden="true">
            <div>
              <strong>{L(`1Line CRM · تقرير ${current.ar}`, `1Line CRM · ${current.en} Report`)}</strong>
              <p>
                {!NO_RANGE.has(tab)
                  ? `${rangeText(range, isAr)}${prevRange ? ` · ${L('مقابل', 'vs')} ${rangeText(prevRange, isAr)}` : ''}`
                  : L(current.q_ar, current.q_en)}
                {coverage?.count ? ` · ${coverage.count.toLocaleString('en-US')} ${L('عميل', 'leads')}` : ''}
              </p>
            </div>
            <span>{new Date(now).toLocaleDateString(isAr ? 'ar-EG-u-nu-latn' : 'en-US', { year: 'numeric', month: 'short', day: 'numeric' })}</span>
          </div>
        )}
        {firstLoad ? <ReportSkeleton label={L('بيحمّل التقرير', 'Loading the report')} /> : <SectionBoundary name={`report:${tab}`} resetKey={tab} isAr={isAr}>
          {tab === 'decisions' && (
            <DecisionCenterPanel
              leads={leads}
              properties={properties}
              demands={demands}
              members={members}
              me={me}
              lang={lang}
              onJumpTab={changeTab}
              onOpenLead={onOpenLead}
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
              side={side}
              onSide={setSide}
              lang={lang}
              onOpenLead={onOpenLead}
              triggerToast={triggerToast}
            />
          )}
          {tab === 'sales' && (
            <>
              <PerformanceReportPanel leads={leads} lang={lang} range={range} prevRange={prevRange} now={now} side={side} onSide={setSide} onOpenLead={onOpenLead} />
              <YearSales leads={leads} now={now} lang={lang} canManage={canManage} onOpenLead={onOpenLead} onOpenGoals={() => setTab('goals')} />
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
              <ActivityReport leads={leads} members={members} me={me} range={range} now={now} lang={lang} onOpenLead={onOpenLead} triggerToast={triggerToast} />
              <TeamReportPanel leads={leads} range={range} prevRange={prevRange} now={now} side={side} onSide={setSide} lang={lang} onOpenLead={onOpenLead} />
              <ReportFold title={L('تفاصيل البياعين (ترتيب ومقارنة)', 'Seller details')}>
                <SellerReportPanel leads={leads} lang={lang} externalRange={range} />
              </ReportFold>
            </>
          )}
          {tab === 'marketing' && (
            <>
              <section className="xs-card" aria-labelledby="hub-mk-monthly">
                <div className="pr-sec-head">
                  <h2 id="hub-mk-monthly" className="xs-h">{L('الأداء الشهري والتكلفة', 'Monthly performance & spend')}</h2>
                  <Badge tone="info">{L('آخر 6 شهور', 'Last 6 months')}</Badge>
                </div>
                <MarketingMonthlyPanel onOpenLead={onOpenLead} leads={leads} lang={lang} canManage={canManage} triggerToast={triggerToast} />
              </section>
              <MarketingReportPanel onOpenLead={onOpenLead} leads={leads} range={range} now={now} lang={lang} onOpenTab={onOpenTab} />
              <ReportFold title={L('تقرير الحملات التفصيلي (UTM و Meta Ads)', 'Detailed campaign report (UTM & Meta Ads)')} badge={<Badge tone="accent">{L('حسب الفترة المختارة', 'Follows selected period')}</Badge>}>
                  <CampaignReportPanel
                    onOpenLead={onOpenLead}
                    leads={leads}
                    properties={properties}
                    lang={lang}
                    seesPhones={seesPhones}
                    triggerToast={triggerToast}
                    externalRange={range}
                  />
              </ReportFold>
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
                <PropertyDeepReportsPanel onOpenLead={onOpenLead} properties={properties} leads={leads} lang={lang} seesPhones={seesPhones} triggerToast={triggerToast} />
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
          {tab === 'flow' && <FlowReportPanel side={side} onSide={setSide} leads={leads} lang={lang} onOpenLead={onOpenLead} />}
          {tab === 'org' && <OrgCapacityPanel onOpenLead={onOpenLead} leads={leads} members={members} me={me} lang={lang} canManage={canManage} triggerToast={triggerToast} />}
          {tab === 'kpi' && <KpiScorecardPanel onOpenLead={onOpenLead} side={side} onSide={setSide} leads={leads} members={members} me={me} canManage={canManage} lang={lang} triggerToast={triggerToast} />}
          {tab === 'goals' && (
            <>
              <YearPlan leads={leads} members={members} onOpenLead={onOpenLead} me={me} canManage={canManage} lang={lang} triggerToast={triggerToast} />
              <ReportFold title={L('أهداف الشهر التفصيلية (المشترين والملاك)', 'Monthly Team & Individual Goals')}>
                <GoalsPanel onOpenLead={onOpenLead} side={side} onSide={setSide} leads={leads} members={members} me={me} canManage={canManage} lang={lang} triggerToast={triggerToast} />
              </ReportFold>
            </>
          )}
          {tab === 'risk' && <LostReportPanel side={side} onSide={setSide} leads={leads} range={range} prevRange={prevRange} lang={lang} onOpenLead={onOpenLead} />}
        </SectionBoundary>}
      </div>
    </section>
  );
}
