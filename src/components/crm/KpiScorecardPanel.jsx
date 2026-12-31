import { useEffect, useMemo, useState } from 'react';
import { Timer, UserCheck, CalendarCheck, Trophy, AlarmClock, Hourglass, Gauge, UserX, Coins, CircleCheck, CircleAlert, TriangleAlert, Users, Building, Pencil, Check } from 'lucide-react';
import { getActiveAccessConfig } from '../../services/accessConfig';
import { useGoals } from '../../hooks/useGoals';
import { useKpiTargets } from '../../hooks/useKpiTargets';
import { loadMonthlySpend } from '../../firebaseLazy';
import { kpiScorecard, KPI_TARGETS, KPI_TARGETS_SELLER } from '../../utils/kpiScorecard';
import { MIN_RATE_SAMPLE } from '../../utils/replyStats';
import { CONVERSION_KEYS, applyKpiOverrides } from '../../utils/kpiTargets';
import { isSellerLead } from '../../utils/crmLeadViews';
import { RingGauge, RollingText, Badge, Button, IconBadge } from '../ui';
import { countText } from '../../utils/sideReport';
import { useReportList } from '../../hooks/useReportList';
import SideReports from './SideReports';
import ReportListDrawer from './ReportListDrawer';
import './report-dash.css';
import './performance-report.css';

const META = {
  replyOnTime: { ar: 'الرد في الوقت', en: 'Reply on time', hint: 'أول رد خلال 15 دقيقة لعميل الإعلان، وساعتين لأي عميل تاني، من مواعيد العمل بس', hint_en: 'First reply within 15 min for ad leads, 2h otherwise, office hours only', icon: Timer },
  qualifiedPct: { ar: 'نسبة التأهيل', en: 'Qualification rate', hint: 'من العملاء الجداد، كام وصل «مؤهل» أو أبعد', hint_en: 'Share of new leads reaching qualified or further', icon: UserCheck },
  visitPct: { ar: 'نسبة المعاينة', en: 'Viewing rate', hint: 'من العملاء الجداد، كام وصل لاجتماع أو معاينة', hint_en: 'Share of new leads reaching a meeting or viewing', icon: CalendarCheck },
  winRate: { ar: 'نسبة الكسب', en: 'Win rate', hint: 'من الصفقات اللي اتحسمت، كام كسبناها', hint_en: 'Share of decided deals won', icon: Trophy },
  latePct: { ar: 'متأخرين في مرحلتهم', en: 'Late in stage', hint: 'عملاء مفتوحين عدّوا الوقت المسموح لمرحلتهم', hint_en: 'Open leads past their stage SLA', icon: AlarmClock },
  idlePct: { ar: 'من غير متابعة', en: 'Untouched (48h)', hint: 'عملاء مفتوحين محدش لمسهم من 48 ساعة', hint_en: 'Open leads with no touch in 48 hours', icon: Hourglass },
  loadPct: { ar: 'حمل فريق المبيعات', en: 'Sales team load', hint: 'كل العملاء المفتوحين ÷ سعة البياعين (على مستوى الشركة)', hint_en: 'All open leads ÷ team capacity (company-wide)', icon: Gauge },
  unassigned: { ar: 'من غير مسؤول', en: 'Unassigned', hint: 'عملاء مفتوحين محدش استلمهم', hint_en: 'Open leads with no owner', icon: UserX },
  costPerQualified: { ar: 'تكلفة العميل المؤهل', en: 'Cost per qualified', hint: 'صرف الشهر ÷ كل المؤهلين من الإعلانات (على مستوى الشركة)', hint_en: 'Monthly ad spend ÷ all ad-qualified leads (company-wide)', icon: Coins },
};
const GROUPS = [
  { id: 'speed', ar: 'السرعة', en: 'Speed' },
  { id: 'conversion', ar: 'التحويل', en: 'Conversion' },
  { id: 'flow', ar: 'تدفق الشغل', en: 'Workflow' },
  { id: 'capacity', ar: 'السعة', en: 'Capacity' },
  { id: 'marketing', ar: 'التسويق', en: 'Marketing' },
];
const TONE = { good: 'success', ok: 'warning', bad: 'danger', none: 'neutral' };
const WORD = {
  good: { ar: 'في الهدف', en: 'On target' },
  ok: { ar: 'قريب', en: 'Close' },
  bad: { ar: 'بعيد عن الهدف', en: 'Off target' },
  none: { ar: 'مفيش هدف', en: 'No target' },
};
const targetText = (k, isAr) => {
  if (!k.target) return isAr ? 'الهدف لسه ما اتحددش' : 'No target set yet';
  const u = k.unit === '%' ? '%' : '';
  return k.target.higher
    ? (isAr ? `الهدف ${k.target.good}${u} أو أكتر` : `Target ${k.target.good}${u} or higher`)
    : (isAr ? `الهدف ${k.target.good}${u} أو أقل` : `Target ${k.target.good}${u} or lower`);
};
const big = (k, isAr) => (k.value === null ? '—' : `${Number(k.value).toLocaleString('en-US')}${k.unit && k.unit !== '%' ? ` ${!isAr && k.unit === 'ج' ? 'EGP' : k.unit}` : ''}`);

// Always two reports — a listing is qualified, viewed and sold at a different pace than a buyer client
// is converted, so «التحويل» (qualifiedPct, visitPct, winRate) needs its own target per side. The rest
// of the scorecard (reply speed, flow, capacity, marketing cost) means the same either way and is just
// computed on the matching subset.
const SIDES = [
  { id: 'buyer', ar: 'عملاء الشراء', en: 'Buyer clients', icon: Users, filter: (l) => !isSellerLead(l), base: KPI_TARGETS },
  { id: 'seller', ar: 'عروض البيع (الملاك)', en: 'Sell offers (owners)', icon: Building, filter: (l) => isSellerLead(l), base: KPI_TARGETS_SELLER }
];

function KpiCard({ k, group, isAr, onOpen }) {
  const m = META[k.id] || { ar: k.id, en: k.id, icon: Gauge };
  const Icon = m.icon;
  const tone = TONE[k.colour];
  const listTitle = k.id === 'replyOnTime' ? (isAr ? 'اتأخر الرد عليهم أو لسه مستنيين' : 'Replied late or still waiting') : (isAr ? m.ar : m.en || m.ar);
  const word = k.sample < MIN_RATE_SAMPLE ? { ar: 'بيانات قليلة', en: 'Few data' } : WORD[k.colour] || WORD.none;
  return (
    <div className={`rd-card rd-kpi ui-tone-${tone}`} title={isAr ? m.hint : (m.hint_en || m.hint)}>
      {k.unit === '%'
        ? <RingGauge value={k.value} tone={tone} size={84} />
        : <IconBadge icon={<Icon size={22} />} tone={tone} size="lg" />}
      <div className="rd-kpi__body">
        <span className="rd-kpi__group">{group}</span>
        <span className="rd-kpi__label">{k.unit === '%' && <Icon size={16} aria-hidden="true" />}{isAr ? m.ar : (m.en || m.ar)}</span>
        {k.unit !== '%' && <span className="rd-kpi__value">{big(k, isAr)}</span>}
        <span><Badge tone={tone} dot>{isAr ? word.ar : word.en}</Badge></span>
        <span className="rd-kpi__line">{targetText(k, isAr)}</span>
        <span className="rd-kpi__line">{k.note}</span>
        {k.leads?.length > 0 && <Button size="sm" variant="secondary" className="pr-alert__go" onClick={() => onOpen(listTitle, k.leads)}>{isAr ? 'افتح' : 'Open'} {countText(k.leads.length, isAr)}{k.id === 'replyOnTime' && (isAr ? ' متأخر' : ' late')}</Button>}
      </div>
    </div>
  );
}

/** The 3 conversion targets (good/ok), for one side, as plain number inputs */
function TargetEditor({ side, draft, setDraft, isAr }) {
  const values = draft[side.id] || {};
  const set = (key, field, v) => setDraft((d) => ({ ...d, [side.id]: { ...(d[side.id] || {}), [key]: { ...(d[side.id]?.[key] || {}), [field]: v } } }));
  return (
    <div className="rd-kpi-edit__side">
      <h5><side.icon size={16} aria-hidden="true" /> {isAr ? side.ar : side.en}</h5>
      {CONVERSION_KEYS.map((key) => {
        const cur = values[key] || side.base[key];
        const label = isAr ? META[key].ar : META[key].en;
        return (
          <div key={key} className="rd-kpi-edit__row">
            <span>{label}</span>
            <input
              type="text"
              inputMode="numeric"
              aria-label={`${label} — ${isAr ? 'الهدف %' : 'Target %'}`}
              value={cur?.good ?? ''}
              onChange={(e) => set(key, 'good', e.target.value)}
              placeholder={isAr ? 'هدف %' : 'Target %'}
            />
            <input
              type="text"
              inputMode="numeric"
              aria-label={`${label} — ${isAr ? 'التحذير %' : 'Warning %'}`}
              value={cur?.ok ?? ''}
              onChange={(e) => set(key, 'ok', e.target.value)}
              placeholder={isAr ? 'تحذير %' : 'Warn %'}
            />
          </div>
        );
      })}
    </div>
  );
}

/** «المؤشرات»: each health number against its target, coloured, grouped by what it measures — always
 *  split into buyer clients and owner (seller) offers for the conversion group. */
export default function KpiScorecardPanel({ side, onSide, onOpenLead, leads = [], members = [], initialSpend = {}, me, canManage = false, lang = 'ar', triggerToast }) {
  const isAr = lang !== 'en';
  const L = (ar, en) => (isAr ? ar : en);
  const { goals } = useGoals();
  const { overrides, ready, save } = useKpiTargets();
  const [spend, setSpend] = useState(initialSpend);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let alive = true;
    loadMonthlySpend().then((m) => { if (alive && m) setSpend(m); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const drawer = useReportList();
  const bySide = useMemo(() => Object.fromEntries(SIDES.map((s) => [
    s.id, kpiScorecard(leads.filter(s.filter), { allLeads: leads, members, access: getActiveAccessConfig() || {}, capacity: goals, spend, targets: applyKpiOverrides(s.base, overrides[s.id]) })
  ])), [leads, members, goals, spend, overrides]);

  const startEdit = () => {
    setDraft({
      buyer: Object.fromEntries(CONVERSION_KEYS.map((k) => [k, overrides.buyer?.[k] || { good: KPI_TARGETS[k].good, ok: KPI_TARGETS[k].ok }])),
      seller: Object.fromEntries(CONVERSION_KEYS.map((k) => [k, overrides.seller?.[k] || { good: KPI_TARGETS_SELLER[k].good, ok: KPI_TARGETS_SELLER[k].ok }]))
    });
    setEditing(true);
  };
  const onSave = async () => {
    setSaving(true);
    const ok = await save(draft, me?.uid);
    setSaving(false);
    if (ok) { setEditing(false); triggerToast?.(L('اتحفظت الأهداف', 'Targets saved'), 'success'); } else triggerToast?.(L('ماتحفظتش. محتاج صلاحية مدير مبيعات.', 'Not saved. Needs a sales manager.'), 'error');
  };

  return (
    <div className="rd">
      {canManage && (
        <div className="rd-kpi-edit__toolbar">
          {!editing ? (
            <button type="button" className="ui-btn ui-btn--secondary ui-btn--sm" onClick={startEdit}><Pencil size={14} aria-hidden="true" /> {L('عدّل أهداف التحويل', 'Edit conversion targets')}</button>
          ) : (
            <div className="rd-kpi-edit">
              <div className="rd-kpi-edit__sides">
                {SIDES.map((s) => <TargetEditor key={s.id} side={s} draft={draft} setDraft={setDraft} isAr={isAr} />)}
              </div>
              <div className="rd-kpi-edit__actions">
                <button type="button" className="ui-btn ui-btn--primary ui-btn--sm" onClick={onSave} disabled={saving || !ready}><Check size={14} aria-hidden="true" /> {saving ? L('بيحفظ…', 'Saving…') : L('حفظ', 'Save')}</button>
                <button type="button" className="ui-btn ui-btn--sm" onClick={() => setEditing(false)} disabled={saving}>{L('إلغاء', 'Cancel')}</button>
              </div>
            </div>
          )}
        </div>
      )}

      <SideReports side={side} onSide={onSide} isAr={isAr}>{(s) => {
        const r = bySide[s.id];
        return (
        <>
          <div className="rd-score" role="group" aria-label={L('ملخص المؤشرات', 'KPI summary')}>
            <div className="rd-score__item ui-tone-success"><IconBadge icon={<CircleCheck size={22} />} tone="success" /><div><strong><RollingText text={String(r.counts.good)} /></strong><span>{L('في الهدف', 'On target')}</span></div></div>
            <div className="rd-score__item ui-tone-warning"><IconBadge icon={<CircleAlert size={22} />} tone="warning" /><div><strong><RollingText text={String(r.counts.ok)} /></strong><span>{L('قريبين', 'Close')}</span></div></div>
            <div className="rd-score__item ui-tone-danger"><IconBadge icon={<TriangleAlert size={22} />} tone="danger" /><div><strong><RollingText text={String(r.counts.bad)} /></strong><span>{L('بعيدين', 'Off target')}</span></div></div>
          </div>
          <div className="rd-grid rd-grid--3">
            {GROUPS.flatMap((g) => r.items.filter((k) => k.group === g.id).map((k) => <KpiCard onOpen={drawer.show} key={k.id} k={k} group={isAr ? g.ar : g.en} isAr={isAr} />))}
          </div>
        </>
        );
      }}</SideReports>
      <ReportListDrawer list={drawer.list} leads={leads} onClose={drawer.close} onOpenLead={onOpenLead} isAr={isAr} />

      <p className="rd-note">{L(
        'التحويل والرد محسوبين على العملاء اللي وصلوا آخر 30 يوم، والكسب على الصفقات اللي اتحسمت آخر 90 يوم. حمل الفريق وتكلفة العميل المؤهل محسوبين على مستوى الشركة ككل. أهداف التحويل الثلاثة (تأهيل، معاينة، كسب) منفصلة لكل قسم ومتعدّلة من فوق.',
        'Conversion and reply speed cover leads from the last 30 days; win rate covers deals decided in the last 90 days. Team load and cost per qualified are company-wide. The three conversion targets can be edited per side above.'
      )}</p>
    </div>
  );
}
