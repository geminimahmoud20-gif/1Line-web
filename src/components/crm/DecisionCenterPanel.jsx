import { useEffect, useMemo, useState } from 'react';
import { Compass, Building, Users, Megaphone, Banknote, TrendingUp, ChevronLeft, ChevronRight, Activity } from 'lucide-react';
import { getActiveAccessConfig } from '../../services/accessConfig';
import { useGoals } from '../../hooks/useGoals';
import { loadMonthlySpend } from '../../firebaseLazy';
import { buildDecisionInsights } from '../../utils/decisionInsights';
import { getAreas } from '../../utils/areasData';
import { EmptyState, IconBadge } from '../ui';
import DecisionSectionMap from './DecisionSectionMap';
import GrowthSimulatorPanel from './GrowthSimulatorPanel';
import './report-dash.css';

const CATEGORY_ICON = { marketing: Megaphone, sales: TrendingUp, ops: Building, finance: Banknote, hr: Users };
const SEVERITY_TONE = { critical: 'danger', warning: 'warning', info: 'info' };

/**
 * «مركز القرار»: cross-references every report already in the hub into one ranked list of
 * decisions worth making right now, filed under the company's five departments (marketing, sales,
 * operations, finance, HR) - not another metric, just what today's numbers across all of them mean
 * together. Founder-only.
 */
export default function DecisionCenterPanel({ leads = [], properties = [], demands = [], members = [], lang = 'ar', onJumpTab }) {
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

  const insights = useMemo(() => buildDecisionInsights({
    leads,
    properties,
    demands,
    members,
    access: getActiveAccessConfig() || {},
    capacity: goals,
    spend,
    areas: getAreas(),
  }), [leads, properties, demands, members, goals, spend]);

  return (
    <div className="rd">
      <p className="rd-note">
        {L(
          'كل بند هنا جايّ من تقرير موجود بالفعل في المركز ده - الأرقام نفسها، بس مربوطة ببعضها عشان توضح القرار. الخريطة بتوضح إزاي الأقسام متصلة ببعض، ولونها بيعبّر عن حالتها دلوقتي.',
          'Every item here comes from a report already in this hub — same numbers, cross-linked to make the decision clear. The map shows how the sections connect, coloured by each one\'s current state.'
        )}
      </p>
      {onJumpTab && (
        <div className="rd-alert ui-tone-info">
          <IconBadge icon={<Activity size={20} />} tone="info" />
          <div className="rd-alert__body">
            <strong>{L('محاكي النمو التفاعلي وحل الاختناقات', 'Interactive Growth & Bottleneck Simulator')}</strong>
            <p>{L('عايز تعرف لو زوّدنا الميزانية أو الفريق أو حسّنا التحويل، الاختناق هيروح فين والنتيجة هتبقى إيه؟ جرّب المحاكي على بيانات النظام الحقيقية.', 'Test how changing budget, team capacity, or conversion shifts bottlenecks and 90-day revenue.')}</p>
          </div>
          <button type="button" className="rd-alert__go" onClick={() => onJumpTab('simulator')}>
            {L('افتح المحاكي', 'Open Simulator')}
            <Go size={14} aria-hidden="true" />
          </button>
        </div>
      )}
      <DecisionSectionMap insights={insights} lang={lang} onJumpTab={onJumpTab} />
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

      {/* Integrated Interactive Growth & Bottleneck Simulator */}
      <GrowthSimulatorPanel
        leads={leads}
        properties={properties}
        demands={demands}
        members={members}
        lang={lang}
        onJumpTab={onJumpTab}
      />
    </div>
  );
}
