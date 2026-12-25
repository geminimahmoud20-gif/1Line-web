import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass, Building, Users, Megaphone, Banknote, TrendingUp,
  ChevronLeft, ChevronRight, AlertOctagon, AlertTriangle, CheckCircle2, Layers
} from 'lucide-react';
import { getActiveAccessConfig } from '../../services/accessConfig';
import { useGoals } from '../../hooks/useGoals';
import { useDepartmentOps } from '../../hooks/useDepartmentOps';
import { useDecisionSnapshots } from '../../hooks/useDecisionSnapshots';
import { loadMonthlySpend } from '../../firebaseLazy';
import { buildDecisionInsights } from '../../utils/decisionInsights';
import { departmentGaps, totalHeadcountShortfall, budgetVsSpend } from '../../utils/departmentOps';
import { snapshotOf, dateKeyOf } from '../../utils/decisionTrend';
import { useReportList } from '../../hooks/useReportList';
import { propertyRows, deptRowsOf } from '../../utils/listRows';
import { countText } from '../../utils/sideReport';
import { areaNameOf } from '../../utils/areaLookup';
import ReportListDrawer from './ReportListDrawer';
import { getAreas } from '../../utils/areasData';
import { Button, EmptyState, IconBadge, Badge, KpiRow, KpiTile } from '../ui';
import DecisionPipelineMap from './DecisionPipelineMap';
import DepartmentOpsEditor from './DepartmentOpsEditor';
import DecisionTrendBar from './DecisionTrendBar';
import './report-dash.css';

const CATEGORY_ICON = { marketing: Megaphone, sales: TrendingUp, ops: Building, finance: Banknote, hr: Users };
const CATEGORY_LABEL_AR = { marketing: 'التسويق', sales: 'المبيعات', ops: 'المخزون', finance: 'المالية', hr: 'الموارد البشرية' };
const CATEGORY_LABEL_EN = { marketing: 'Marketing', sales: 'Sales', ops: 'Inventory', finance: 'Finance', hr: 'HR' };
const SEVERITY_TONE = { critical: 'danger', warning: 'warning', info: 'info' };
const SEVERITY_LABEL_AR = { critical: 'عاجل', warning: 'تنبيه', info: 'ملحوظة' };
const SEVERITY_LABEL_EN = { critical: 'Critical', warning: 'Warning', info: 'Note' };

const money = (n) => Number(n || 0).toLocaleString('en-US');

/**
 * «مركز القرار»: executive command center that cross-references every report into:
 * 1) Executive summary KPIs + headcount trend
 * 2) Prioritized, filterable action queue (urgent decisions first)
 * 3) Clean 2D company pipeline map & department capacity editor
 */
export default function DecisionCenterPanel({ leads = [], properties = [], demands = [], members = [], me = null, lang = 'ar', onJumpTab, onOpenLead, canManage = false, triggerToast }) {
  const isAr = lang !== 'en';
  const L = (ar, en) => (isAr ? ar : en);
  const Go = isAr ? ChevronLeft : ChevronRight;
  const drawer = useReportList();
  const queueRef = useRef(null);
  const { goals } = useGoals();
  const { ops, ready: opsReady, save: saveOps } = useDepartmentOps();
  const { snapshots, save: saveSnapshot } = useDecisionSnapshots();
  const [spend, setSpend] = useState({});
  const [severityFilter, setSeverityFilter] = useState('all');

  useEffect(() => {
    let alive = true;
    loadMonthlySpend().then((m) => { if (alive && m) setSpend(m); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const insights = useMemo(() => buildDecisionInsights({
    leads,
    properties,
    demands,
    members,
    access: getActiveAccessConfig() || {},
    capacity: goals,
    spend,
    areas: getAreas(),
    ops: ops || {},
  }), [leads, properties, demands, members, goals, spend, ops]);

  const deptRows = useMemo(() => departmentGaps(ops?.departments || {}, properties), [ops, properties]);
  const shortfall = useMemo(() => totalHeadcountShortfall(deptRows.filter((r) => r.configured)), [deptRows]);
  const budget = useMemo(() => budgetVsSpend(deptRows, spend), [deptRows, spend]);

  const counts = useMemo(() => {
    let critical = 0;
    let warning = 0;
    let info = 0;
    for (const ins of insights) {
      if (ins.severity === 'critical') critical += 1;
      else if (ins.severity === 'warning') warning += 1;
      else info += 1;
    }
    return { critical, warning, info, total: insights.length };
  }, [insights]);

  const coveredDepts = useMemo(() => deptRows.filter((d) => d.configured && d.gap <= 0).length, [deptRows]);
  const configuredDepts = useMemo(() => deptRows.filter((d) => d.configured).length, [deptRows]);

  const filteredInsights = useMemo(() => (
    severityFilter === 'all' ? insights : insights.filter((i) => i.severity === severityFilter)
  ), [insights, severityFilter]);

  // Record today's snapshot once ops are ready
  const snapshotData = useMemo(() => {
    const configured = deptRows.filter((r) => r.configured);
    return snapshotOf({ deptRows: configured, shortfall: totalHeadcountShortfall(configured), budget });
  }, [deptRows, budget]);
  const lastWrittenRef = useRef(null);
  useEffect(() => {
    if (!opsReady) return;
    const key = JSON.stringify(snapshotData);
    if (lastWrittenRef.current === key) return;
    lastWrittenRef.current = key;
    saveSnapshot(dateKeyOf(), snapshotData, me?.uid || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshotData, opsReady]);

  // A tile that counts decisions shows them: the list below is filtered and brought into view
  const showQueue = (severity) => {
    setSeverityFilter(severity);
    queueRef.current?.scrollIntoView({ block: 'start' });
  };
  const configured = deptRows.filter((d) => d.configured);
  const openDepts = () => drawer.showRows(L('جاهزية الأقسام', 'Department coverage'), deptRowsOf(configured, { isAr }), 'dept');
  const openInsight = (ins) => {
    if (ins.leads?.length) { drawer.show(ins.title_ar, ins.leads); return; }
    const areas = getAreas();
    const areaNames = Object.fromEntries(ins.properties.map((p) => [p.areaKey, areaNameOf(p.areaKey, areas, isAr) || '']));
    drawer.showRows(ins.title_ar, propertyRows(ins.properties, { isAr, areaNames }));
  };

  return (
    <div className="rd dc-root">
      {/* 1. Executive Summary KPIs */}
      <KpiRow>
        <KpiTile
          label={L('قرارات عاجلة', 'Urgent decisions')}
          value={counts.critical}
          icon={counts.critical > 0 ? <AlertOctagon size={18} /> : <CheckCircle2 size={18} />}
          tone={counts.critical > 0 ? 'danger' : 'success'}
          hint={counts.critical > 0 ? L('تحتاج تدخّل فوري', 'Needs immediate action') : L('لا توجد حالات حرجة', 'No critical issues')}
          onClick={() => showQueue('critical')}
        />
        <KpiTile
          label={L('تنبيهات متابعة', 'Warnings')}
          value={counts.warning}
          icon={<AlertTriangle size={18} />}
          tone={counts.warning > 0 ? 'warning' : 'neutral'}
          hint={L(`${counts.info} ملحوظة إضافية`, `${counts.info} additional notes`)}
          onClick={() => showQueue('warning')}
        />
        <KpiTile
          label={L('جاهزية الأقسام', 'Department coverage')}
          value={configuredDepts ? coveredDepts : null}
          unit={L(`من ${configuredDepts}`, `of ${configuredDepts}`)}
          emptyText={L('لسه متحددتش', 'Not set up yet')}
          onClick={configuredDepts ? openDepts : undefined}
          icon={<Layers size={18} />}
          tone={configuredDepts > 0 && coveredDepts === configuredDepts ? 'success' : shortfall > 0 ? 'warning' : 'info'}
          hint={!configuredDepts ? L('حدّد فريق كل قسم من تحت', 'Pick each department’s staff below') : shortfall > 0 ? L(`عجز ${shortfall} موظف`, `${shortfall} staff shortfall`) : L('طاقة الفريق مغطّية الحمل', 'Team covers current load')}
        />
        <KpiTile
          label={L('صرف الإعلانات vs الميزانية', 'Ad spend vs budget')}
          value={budget.planned > 0 ? Math.round((budget.actual / budget.planned) * 100) : budget.actual || null}
          unit={budget.planned > 0 ? '%' : L('ج', 'EGP')}
          emptyText={L('مش متسجّل', 'Not entered')}
          onClick={onJumpTab ? () => onJumpTab('marketing') : undefined}
          icon={<Banknote size={18} />}
          tone={budget.over ? 'danger' : 'primary'}
          hint={budget.planned > 0 ? L(`${money(budget.actual)} من ${money(budget.planned)} ج`, `${money(budget.actual)} of ${money(budget.planned)} EGP`) : L('حدّد ميزانية من الأقسام تحت', 'Set budget in dept editor below')}
        />
      </KpiRow>

      <DecisionTrendBar snapshots={snapshots} lang={lang} />

      {/* 2. Prioritized Action Queue */}
      <section ref={queueRef} className="rd-card dc-queue" aria-labelledby="dc-queue-title">
        <div className="rd-card__head">
          <div>
            <h2 id="dc-queue-title" className="rd-card__title">
              <Compass size={18} aria-hidden="true" />
              {L('أهم القرارات المطلوبة دلوقتي', 'Priority decisions right now')}
            </h2>
            <p className="rd-card__sub">
              {L('مرتّبة من الأشد خطورة للأقل، وكل قرار مربوط بالتقرير بتاعه.', 'Ranked by urgency, each linked directly to its underlying report.')}
            </p>
          </div>
          {insights.length > 0 && (
            <div className="dc-filters" role="group" aria-label={L('تصفية حسب الخطورة', 'Filter by severity')}>
              {[
                { id: 'all', label: L(`الكل (${counts.total})`, `All (${counts.total})`) },
                { id: 'critical', label: L(`عاجل (${counts.critical})`, `Critical (${counts.critical})`) },
                { id: 'warning', label: L(`تنبيه (${counts.warning})`, `Warning (${counts.warning})`) },
                { id: 'info', label: L(`ملحوظة (${counts.info})`, `Note (${counts.info})`) },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`dc-filter ${severityFilter === f.id ? 'is-on' : ''}`}
                  onClick={() => setSeverityFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {filteredInsights.length === 0 ? (
          <EmptyState
            title={insights.length === 0 ? L('مفيش قرارات عاجلة دلوقتي', 'Nothing urgent right now') : L('مفيش قرارات في التصنيف ده', 'No decisions in this filter')}
            description={insights.length === 0 ? L('كل الأقسام في وضع طبيعي حسب آخر بيانات.', 'Every section looks healthy on the latest data.') : undefined}
          />
        ) : (
          <ul className="rd-list rd-list--insights">
            {filteredInsights.map((ins) => {
              const Icon = CATEGORY_ICON[ins.category] || Compass;
              const tone = SEVERITY_TONE[ins.severity] || 'info';
              const catLabel = isAr ? (CATEGORY_LABEL_AR[ins.category] || ins.category) : (CATEGORY_LABEL_EN[ins.category] || ins.category);
              const sevLabel = isAr ? (SEVERITY_LABEL_AR[ins.severity] || '') : (SEVERITY_LABEL_EN[ins.severity] || '');
              return (
                <li key={ins.id} className={`rd-alert rd-alert--insight dc-insight ui-tone-${tone}`}>
                  <IconBadge icon={<Icon size={20} />} tone={tone} />
                  <div className="rd-alert__body">
                    <div className="dc-insight__meta">
                      <Badge tone={tone}>{sevLabel}</Badge>
                      <Badge tone="neutral">{catLabel}</Badge>
                    </div>
                    <strong className="dc-insight__title">{ins.title_ar}</strong>
                    <p className="dc-insight__detail">{ins.detail_ar}</p>
                    <p className="dc-insight__action">
                      <b>{L('الإجراء المقترح:', 'Suggested action:')}</b> {ins.action_ar}
                    </p>
                    {(ins.leads?.length > 0 || ins.properties?.length > 0) && (
                      <Button size="sm" variant="secondary" className="pr-alert__go" onClick={() => openInsight(ins)}>
                        {L('افتح', 'Open')} {ins.leads?.length ? countText(ins.leads.length, isAr) : countText(ins.properties.length, isAr, 'listing')}
                      </Button>
                    )}
                  </div>
                  {onJumpTab && (
                    <button type="button" className="rd-alert__go dc-insight__btn" onClick={() => onJumpTab(ins.tab)}>
                      {L('افتح التقرير', 'Open report')}
                      <Go size={14} aria-hidden="true" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* 3. Company Pipeline Map & Department Ops */}
      <section className="rd-card dc-pipeline-card" aria-labelledby="dc-map-title">
        <div className="rd-card__head">
          <div>
            <h2 id="dc-map-title" className="rd-card__title">
              {L('خريطة تدفق الشركة', 'Company pipeline map')}
            </h2>
            <p className="rd-card__sub">
              {L(
                'المخزون والتسويق بيغذّوا المالية والموارد البشرية، والنتيجة هي المبيعات. اضغط على أي كارت تفتح تقريره.',
                'Inventory and marketing feed finance and HR, driving sales at the top. Click any card to open its report.'
              )}
            </p>
          </div>
        </div>
        <DecisionPipelineMap insights={insights} deptRows={deptRows} lang={lang} onJumpTab={onJumpTab} />
      </section>

      {canManage && opsReady && (
        <DepartmentOpsEditor
          ops={ops}
          lang={lang}
          triggerToast={triggerToast}
          onSave={(departments) => saveOps(departments, me?.uid || '')}
        />
      )}
      <ReportListDrawer list={drawer.list} leads={leads} onClose={drawer.close} onOpenLead={onOpenLead} isAr={isAr} />
    </div>
  );
}
