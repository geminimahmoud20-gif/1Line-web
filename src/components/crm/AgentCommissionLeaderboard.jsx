import { useState, useEffect, useMemo } from 'react';
import { Trophy, Award, DollarSign, Target } from 'lucide-react';
import { closedMs, leadCommission, dealValue, BUYER_COMMISSION_PCT, SELLER_COMMISSION_PCT, LEGAL_FEE_PER_MILLION } from '../../utils/commission';
import { cairoDay, collectionSummary } from '../../utils/commissionCollected';
import { outcomesOf } from '../../utils/stageGate';
import './lead-profile/lead-commission.css';
import useCommissionPayments from '../../hooks/useCommissionPayments';
import { getLiveLeadDesks, UNASSIGNED_DESK } from '../../utils/rbacRules';
import { getActiveAccessConfig } from '../../services/accessConfig';
import { loadSettings, saveSettings } from '../../firebaseLazy';
import { RollingText } from '../ui';

export default function AgentCommissionLeaderboard({
  leads: allLeads = [],
  canSeeMoney = false,
  lang = 'ar'
}) {
  const isAr = lang === 'ar';
  // A merged duplicate is archived under the client's own file: counting it would count one person twice
  const leads = useMemo(() => allLeads.filter((l) => l && !l.isArchived), [allLeads]);
  const { payments, ready: paidReady } = useCommissionPayments(canSeeMoney);
  const [now] = useState(() => Date.now());
  const paid = useMemo(() => collectionSummary(leads, payments, { now }), [leads, payments, now]);

  // Desks come from the team settings (CRM → إدارة المنظومة → الفرق), not a fixed list.
  // Targets are only known for the original desks; a new team shows no target bar.
  const KNOWN = {
    'Dr. Mahmoud Elbaz': { target: 20000000 },
    'Sales Team A': { target: 15000000 },
    'Sales Team B': { target: 12000000 }
  };
  // Targets the managers set (settings/targets: { desks: { <desk>: egp } }) win over the built-in ones
  const [savedTargets, setSavedTargets] = useState({});
  const [editingTarget, setEditingTarget] = useState(null);
  const [targetDraft, setTargetDraft] = useState('');
  useEffect(() => {
    let alive = true;
    loadSettings('targets').then((t) => { if (alive && t?.desks && typeof t.desks === 'object') setSavedTargets(t.desks); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const saveTarget = async (desk) => {
    const egp = Math.round(Number(String(targetDraft).replace(/[^\d.]/g, '')) * 1_000_000);
    const next = { ...savedTargets };
    if (egp > 0) next[desk] = egp; else delete next[desk];
    setSavedTargets(next);
    setEditingTarget(null);
    try { await saveSettings('targets', { desks: next }); } catch { /* the figure shows for this visit; saving needs an admin */ }
  };
  const deskValues = new Set();
  const agentsList = getLiveLeadDesks(getActiveAccessConfig())
    .filter((d) => d.value !== UNASSIGNED_DESK)
    .map((d) => { deskValues.add(d.value); return d; })
    .map((d) => ({
      id: d.value,
      name: d.value,
      title_ar: d.label_ar,
      title_en: d.label_en,
      // First letter of the team's name instead of an emoji
      avatar: String(d.label_ar || d.value || '').replace(/^(د\.|أ\.|م\/)\s*/, '').trim().charAt(0) || '؟',
      target: savedTargets[d.value] || KNOWN[d.value]?.target || null,
      belongs: (l) => l.assignedTo === d.value
    }));
  // Clients with no team (or one that no longer exists) get a row too, so the totals cover every client
  agentsList.push({ id: '__none', name: '__none', title_ar: 'من غير فريق', title_en: 'No team', avatar: '؟', target: null, belongs: (l) => !deskValues.has(l.assignedTo), noTeam: true });

  // Volumes use the amount actually recorded on the lead. A deal with no amount counts as 0 and is
  // flagged, instead of being assumed to be 3–3.5M (which inflated sales and commissions).
  const amountOf = dealValue; // the agreed value, else the owner's asking price, else the budget (utils/commission)
  const agentStats = agentsList.map((agent) => {
    const assignedLeads = leads.filter((l) => agent.belongs(l));
    const closedLeads = assignedLeads.filter(l => l.status === 'closed');
    // Done, not booked: the result was logged, or the report was filled in
    const doneVisits = assignedLeads.filter((l) => l.siteVisitReport || l.siteVisit?.completed || outcomesOf(l).some((o) => o.id === 'viewing_done'));
    const closedVolume = closedLeads.reduce((acc, l) => acc + amountOf(l), 0);
    const closedWithoutAmount = closedLeads.filter((l) => !amountOf(l)).length;
    const pipelineVolume = assignedLeads
      .filter(l => l.status === 'negotiating' || l.status === 'closing')
      .reduce((acc, l) => acc + amountOf(l), 0);

    // The company's rates (utils/commissionRates.js): owner 2.5%, buyer 1.5%, plus 500 EGP per million legal review
    const earnedCommission = closedLeads.reduce((acc, l) => acc + leadCommission(l).gross, 0);
    // The target is monthly, so it is measured on this month's deals only
    const month = cairoDay(now).slice(0, 7);
    const monthVolume = closedLeads.filter((l) => closedMs(l) && cairoDay(closedMs(l)).slice(0, 7) === month).reduce((acc, l) => acc + amountOf(l), 0);
    const targetPercent = agent.target ? Math.min(100, Math.round((monthVolume / agent.target) * 100)) : null;

    return {
      ...agent,
      totalLeads: assignedLeads.length,
      closedCount: closedLeads.length,
      closedWithoutAmount,
      siteVisitsCount: doneVisits.length,
      closedVolume,
      monthVolume,
      collected: paid.byDesk.get(agent.name) || 0,
      pipelineVolume,
      earnedCommission,
      targetPercent
    };
  }).filter((a) => !a.noTeam || a.totalLeads > 0).sort((a, b) => b.closedVolume - a.closedVolume);

  // Total Company Metrics
  const totalCompanyClosedVolume = agentStats.reduce((a, b) => a + b.closedVolume, 0);
  const totalCompanyCommission = agentStats.reduce((a, b) => a + b.earnedCommission, 0);
  const totalSiteVisits = agentStats.reduce((a, b) => a + b.siteVisitsCount, 0);

  return (
    <div className="agent-leaderboard-card">
      {/* Top Banner */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: '20px',
        flexWrap: 'wrap',
        gap: '12px'
      }}>
        <div>
          <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: 0 }}>
            <Trophy size={22} className="text-gold" />
            {isAr ? 'لوحة شرف مستشاري المبيعات وتتبع التارجت والعمولات' : 'Sales Leaderboard & Commission Tracker'}
          </h3>
          <p className="section-subtitle" style={{ margin: '4px 0 0' }}>
            {isAr ? 'مراقبة أداء مستشاري المبيعات، تحقيق المستهدف الشهري، وحساب العمولات التلقائية' : 'Track agent performance, targets and calculated commissions'}
          </p>
        </div>

        {/* Commission Rate Settings Pill */}
        <div style={{
          background: 'var(--crm-accent-soft)',
          border: '1px solid rgba(179, 138, 69, 0.25)',
          borderRadius: 'var(--radius-pill)',
          padding: '4px 14px',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          fontSize: 'var(--crm-text-sm)'
        }}>
          <span style={{ color: 'var(--crm-accent-text)', fontWeight: 'bold' }}>
            {isAr ? 'نسبة العمولة المعتمدة:' : 'Commission Rate:'}
          </span>
          <span style={{ color: 'var(--crm-ink)', fontWeight: 'bold' }}>
            {isAr ? `مشتري ${BUYER_COMMISSION_PCT}% · مالك ${SELLER_COMMISSION_PCT}% + ${LEGAL_FEE_PER_MILLION} ج لكل مليون مراجعة قانونية` : `Buyer ${BUYER_COMMISSION_PCT}% · Owner ${SELLER_COMMISSION_PCT}% + ${LEGAL_FEE_PER_MILLION} EGP/M legal`}
          </span>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="crm-stats-grid" style={{ marginBottom: '24px' }}>
        <div className="crm-stat-card">
          <div className="crm-stat-icon" style={{ background: 'rgba(78, 122, 104, 0.1)', color: 'var(--crm-positive)' }}>
            <DollarSign size={22} />
          </div>
          <div className="crm-stat-info">
            <span className="crm-stat-num"><RollingText text={(totalCompanyClosedVolume / 1000000).toFixed(1)} /> {isAr ? 'مليون ج.م' : 'M EGP'}</span>
            <span className="crm-stat-lbl">{isAr ? 'إجمالي المبيعات المغلقة' : 'Total Closed Volume (EGP)'}</span>
          </div>
        </div>

        <div className="crm-stat-card">
          <div className="crm-stat-icon" style={{ background: 'var(--crm-accent-soft)', color: 'var(--crm-accent-text)' }}>
            <Award size={22} />
          </div>
          <div className="crm-stat-info">
            <span className="crm-stat-num"><RollingText text={totalCompanyCommission.toLocaleString('en-US')} /></span>
            <span className="crm-stat-lbl">{isAr ? 'عمولة الشركة من الصفقات المقفولة (ج.م)' : "The company's commission on won deals (EGP)"}</span>
          </div>
        </div>

        {paidReady && (
          <div className="crm-stat-card">
            <div className="crm-stat-icon">
              <DollarSign size={22} />
            </div>
            <div className="crm-stat-info">
              <span className="crm-stat-num"><RollingText text={paid.collected.toLocaleString('en-US')} /></span>
              <span className="crm-stat-lbl">
                {isAr ? 'اتحصّل منها فعلًا (ج.م)' : 'Actually collected (EGP)'}
                {paid.unrecorded > 0 && (isAr ? ` · ${paid.unrecorded} صفقة التحصيل بتاعها مش مسجّل` : ` · ${paid.unrecorded} deals with no payment recorded`)}
              </span>
            </div>
          </div>
        )}

        <div className="crm-stat-card">
          <div className="crm-stat-icon" style={{ background: 'rgba(86, 115, 138, 0.1)', color: 'var(--crm-info)' }}>
            <Target size={22} />
          </div>
          <div className="crm-stat-info">
            <span className="crm-stat-num"><RollingText text={totalSiteVisits} /></span>
            <span className="crm-stat-lbl">{isAr ? 'معاينات ميدانية منجزة' : 'Site Visits Conducted'}</span>
          </div>
        </div>
      </div>

      {/* Leaderboard Table / Cards */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {agentStats.map((agent, index) => (
          <div
            key={agent.id}
            className="agent-rank-card animate-fadeIn"
            style={{
              background: 'var(--crm-card)',
              border: index === 0 ? '1px solid rgba(179, 138, 69, 0.35)' : '1px solid var(--crm-line)',
              borderRadius: 'var(--radius-md)',
              padding: '20px',
              boxShadow: index === 0 ? '0 4px 20px rgba(7, 17, 31, 0.06)' : 'var(--shadow-sm)'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '14px', marginBottom: '14px' }}>
              {/* Agent Identity & Rank */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div style={{
                  width: '48px',
                  height: '48px',
                  borderRadius: '50%',
                  background: index === 0 ? 'var(--crm-surface-ink)' : 'var(--crm-subtle)',
                  color: index === 0 ? 'var(--crm-on-dark)' : 'var(--crm-ink)',
                  fontWeight: 700,
                  border: index === 0 ? '1px solid rgba(179, 138, 69, 0.3)' : '1px solid var(--crm-line)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 'var(--crm-text-lg)',
                  boxShadow: 'var(--shadow-sm)',
                  flexShrink: 0
                }}>
                  {agent.avatar}
                </div>

                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <strong style={{ fontSize: 'var(--crm-text-md)', color: 'var(--crm-ink)' }}>{(isAr ? agent.title_ar : agent.title_en) || agent.name}</strong>
                    {index === 0 && agent.closedVolume > 0 && (
                      <span className="badge" style={{ background: 'var(--crm-accent-soft)', color: 'var(--crm-accent-text)', fontWeight: 'bold', border: '1px solid rgba(179, 138, 69, 0.25)' }}>
                        {isAr ? 'متصدر المبيعات' : 'Top Closer'}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Volume & Commission Badges */}
              <div style={{ display: 'flex', gap: '16px', alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ textAlign: isAr ? 'left' : 'right' }}>
                  <span style={{ fontSize: 'var(--crm-text-xs)', color: 'var(--crm-muted)', display: 'block' }}>
                    {isAr ? 'المبيعات المنفذة:' : 'Closed Deals:'}
                  </span>
                  <strong style={{ fontSize: 'var(--crm-text-md)', color: 'var(--crm-positive)' }}>
                    {(agent.closedVolume / 1000000).toFixed(2)} {isAr ? 'مليون ج.م' : 'M EGP'}
                  </strong>
                </div>

                <div style={{
                  background: 'var(--crm-accent-soft)',
                  border: '1px solid rgba(179, 138, 69, 0.25)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '8px 14px',
                  textAlign: isAr ? 'left' : 'right'
                }}>
                  <span style={{ fontSize: 'var(--crm-text-xs)', color: 'var(--crm-accent-text)', display: 'block', fontWeight: 'bold' }}>
                    {isAr ? 'عمولة الشركة من صفقاته:' : "Company commission on these deals:"}
                  </span>
                  <strong style={{ fontSize: 'var(--crm-text-md)', color: 'var(--crm-accent-text)' }}>
                    {agent.earnedCommission.toLocaleString('en-US')} ج.م
                  </strong>
                  {paidReady && <small className="lcb-desk">{isAr ? `اتحصّل: ${agent.collected.toLocaleString('en-US')} ج.م` : `Collected: ${agent.collected.toLocaleString('en-US')} EGP`}</small>}
                </div>
              </div>
            </div>

            {/* Set or change the monthly target (a real team only) */}
            {!agent.noTeam && (editingTarget === agent.name ? (
              <form onSubmit={(e) => { e.preventDefault(); saveTarget(agent.name); }} style={{ display: 'flex', gap: '8px', alignItems: 'center', marginTop: '10px', flexWrap: 'wrap' }}>
                <label style={{ fontSize: 'var(--crm-text-xs)', color: 'var(--crm-muted)' }}>{isAr ? 'المستهدف الشهري (مليون ج.م)' : 'Monthly target (M EGP)'}</label>
                <input type="number" inputMode="decimal" min="0" step="0.5" value={targetDraft} onChange={(e) => setTargetDraft(e.target.value)} autoFocus style={{ width: '90px', padding: '6px 8px' }} />
                <button type="submit" className="ui-btn ui-btn--primary ui-btn--sm">{isAr ? 'حفظ' : 'Save'}</button>
                <button type="button" className="ui-btn ui-btn--ghost ui-btn--sm" onClick={() => setEditingTarget(null)}>{isAr ? 'إلغاء' : 'Cancel'}</button>
              </form>
            ) : (
              <button type="button" className="ui-btn ui-btn--ghost ui-btn--sm" style={{ marginTop: '8px' }} onClick={() => { setEditingTarget(agent.name); setTargetDraft(agent.target ? String(agent.target / 1000000) : ''); }}>
                {agent.target ? (isAr ? 'تعديل المستهدف' : 'Edit target') : (isAr ? 'حدد مستهدف شهري' : 'Set a monthly target')}
              </button>
            ))}

            {/* Target Progress Bar (only for desks with a set target) */}
            {agent.targetPercent !== null && <div style={{ marginTop: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--crm-text-xs)', marginBottom: '6px' }}>
                <span style={{ color: 'var(--crm-muted)' }}>
                  {isAr ? `مبيعات الشهر: ${(agent.monthVolume / 1000000).toFixed(2)} من ${agent.target / 1000000} مليون ج.م` : `This month: ${(agent.monthVolume / 1000000).toFixed(2)} of ${agent.target / 1000000}M`}
                </span>
                <strong style={{ color: agent.targetPercent >= 80 ? 'var(--crm-positive)' : 'var(--crm-accent-text)' }}>
                  {agent.targetPercent}% {isAr ? 'مكتمل' : 'Achieved'}
                </strong>
              </div>

              <div style={{
                height: '8px',
                background: 'rgba(7, 17, 31, 0.08)',
                borderRadius: '4px',
                overflow: 'hidden'
              }}>
                <div style={{
                  height: '100%',
                  width: `${agent.targetPercent}%`,
                  background: agent.targetPercent >= 80 ? 'linear-gradient(90deg, var(--crm-positive) 0%, var(--crm-positive-solid) 100%)' : 'linear-gradient(90deg, var(--crm-accent) 0%, var(--crm-accent-text) 100%)',
                  borderRadius: '4px',
                  transition: 'width 0.6s ease'
                }} />
              </div>
            </div>}

            {/* Micro Stats Strip */}
            <div style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '6px 16px',
              marginTop: '12px',
              paddingTop: '10px',
              borderTop: '1px solid rgba(255,255,255,0.05)',
              fontSize: 'var(--crm-text-xs)',
              color: 'var(--crm-muted)'
            }}>
              <span>{isAr ? 'إجمالي العملاء:' : 'Leads:'} <strong>{agent.totalLeads}</strong></span>
              <span>{isAr ? 'المعاينات المنجزة:' : 'Site Visits:'} <strong>{agent.siteVisitsCount}</strong></span>
              <span>{isAr ? 'صفقات قيد الإغلاق:' : 'In Closing:'} <strong>{(agent.pipelineVolume / 1000000).toFixed(1)} {isAr ? 'مليون ج.م' : 'M EGP'}</strong></span>
              {agent.closedWithoutAmount > 0 && (
                <span style={{ color: 'var(--crm-warn)' }} title={isAr ? 'سجّل قيمة الصفقة في بيانات العميل عشان تتحسب' : 'Record the deal amount on the lead so it counts'}>
                  ⚠ {isAr ? `${agent.closedWithoutAmount} صفقة ناجحة بدون قيمة (محسوبة صفر)` : `${agent.closedWithoutAmount} won deal(s) with no amount (counted as 0)`}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
