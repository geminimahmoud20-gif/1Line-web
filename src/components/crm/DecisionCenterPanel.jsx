import { useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Building, Users, Megaphone, Banknote, TrendingUp, ChevronLeft, ChevronRight } from 'lucide-react';
import { getActiveAccessConfig } from '../../services/accessConfig';
import { useGoals } from '../../hooks/useGoals';
import { useDepartmentOps } from '../../hooks/useDepartmentOps';
import { useDecisionSnapshots } from '../../hooks/useDecisionSnapshots';
import { loadMonthlySpend } from '../../firebaseLazy';
import { buildDecisionInsights } from '../../utils/decisionInsights';
import { departmentGaps, totalHeadcountShortfall, budgetVsSpend } from '../../utils/departmentOps';
import { snapshotOf, dateKeyOf } from '../../utils/decisionTrend';
import { getAreas } from '../../utils/areasData';
import { EmptyState, IconBadge } from '../ui';
import DecisionPipelineMap from './DecisionPipelineMap';
import DepartmentOpsEditor from './DepartmentOpsEditor';
import DecisionTrendBar from './DecisionTrendBar';
import './report-dash.css';

const CATEGORY_ICON = { marketing: Megaphone, sales: TrendingUp, ops: Building, finance: Banknote, hr: Users };
const SEVERITY_TONE = { critical: 'danger', warning: 'warning', info: 'info' };

/**
 * «مركز القرار»: cross-references every report already in the hub into one ranked list of
 * decisions worth making right now, filed under the company's five departments (marketing, sales,
 * operations, finance, HR) - not another metric, just what today's numbers across all of them mean
 * together. Founder-only.
 */
export default function DecisionCenterPanel({ leads = [], properties = [], demands = [], members = [], me = null, lang = 'ar', onJumpTab, canManage = false, triggerToast }) {
  const isAr = lang !== 'en';
  const L = (ar, en) => (isAr ? ar : en);
  const Go = isAr ? ChevronLeft : ChevronRight;
  const { goals } = useGoals();
  const { ops, ready: opsReady, save: saveOps } = useDepartmentOps();
  const { snapshots, save: saveSnapshot } = useDecisionSnapshots();
  const [spend, setSpend] = useState({});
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

  // Today's own reading, for the trend line: only once ops/properties are actually loaded (an
  // empty-everything first render would otherwise overwrite a real earlier reading with zeros).
  const snapshotData = useMemo(() => {
    const configured = deptRows.filter((r) => r.configured);
    return snapshotOf({ deptRows: configured, shortfall: totalHeadcountShortfall(configured), budget: budgetVsSpend(deptRows, spend) });
  }, [deptRows, spend]);
  const lastWrittenRef = useRef(null);
  useEffect(() => {
    if (!opsReady) return; // still loading: don't write a zeroed-out snapshot over a real one
    const key = JSON.stringify(snapshotData);
    if (lastWrittenRef.current === key) return;
    lastWrittenRef.current = key;
    saveSnapshot(dateKeyOf(), snapshotData, me?.uid || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshotData, opsReady]);

  return (
    <div className="rd">
      <p className="rd-note">
        {L(
          'خط إنتاج الشركة من تحت لفوق: المخزون وكل تقسيمات التسويق تحت، المالية والموارد البشرية بتغذيهم في النص، والمبيعات هي النتيجة فوق. كل رقم هنا حقيقي من تقارير المركز ده، مربوط بمعادلة واضحة.',
          'The company\'s pipeline, bottom to top: inventory and every marketing function at the bottom, finance and HR funding them in the middle, sales as the result on top. Every number here is real, tied to a clear equation.'
        )}
      </p>
      <DecisionPipelineMap insights={insights} deptRows={deptRows} lang={lang} onJumpTab={onJumpTab} />
      <DecisionTrendBar snapshots={snapshots} lang={lang} />
      {canManage && opsReady && (
        <DepartmentOpsEditor
          ops={ops}
          lang={lang}
          triggerToast={triggerToast}
          onSave={(departments) => saveOps(departments, me?.uid || '')}
        />
      )}
      {insights.length === 0 ? (
        <EmptyState title={L('مفيش قرارات عاجلة دلوقتي', 'Nothing urgent right now')} description={L('كل الأقسام في وضع طبيعي حسب آخر بيانات.', 'Every section looks healthy on the latest data.')} />
      ) : (
        <ul className="rd-list rd-list--insights">
          {insights.map((ins) => {
            const Icon = CATEGORY_ICON[ins.category] || Compass;
            const tone = SEVERITY_TONE[ins.severity];
            return (
              <li key={ins.id} className={`rd-alert rd-alert--insight ui-tone-${tone}`}>
                <IconBadge icon={<Icon size={20} />} tone={tone} />
                <div className="rd-alert__body">
                  <strong>{ins.title_ar}</strong>
                  <p>{ins.detail_ar}</p>
                  <p><b>{L('الإجراء المقترح:', 'Suggested action:')}</b> {ins.action_ar}</p>
                </div>
                {onJumpTab && (
                  <button type="button" className="rd-alert__go" onClick={() => onJumpTab(ins.tab)}>
                    {L('افتح', 'Open')}
                    <Go size={14} aria-hidden="true" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
