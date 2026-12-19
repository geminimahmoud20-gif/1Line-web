import { useEffect, useMemo, useState } from 'react';
import { Timer, UserCheck, CalendarCheck, Trophy, AlarmClock, Hourglass, Gauge, UserX, Coins, CircleCheck, CircleAlert, TriangleAlert, Users, Building, Pencil, Check } from 'lucide-react';
import { getActiveAccessConfig } from '../../services/accessConfig';
import { useGoals } from '../../hooks/useGoals';
import { useKpiTargets } from '../../hooks/useKpiTargets';
import { loadMonthlySpend } from '../../firebaseLazy';
import { kpiScorecard, KPI_TARGETS, KPI_TARGETS_SELLER } from '../../utils/kpiScorecard';
import { CONVERSION_KEYS, applyKpiOverrides } from '../../utils/kpiTargets';
import { isSellerLead } from '../../utils/crmLeadViews';
import { RingGauge, Badge, IconBadge } from '../ui';
import './report-dash.css';
import './performance-report.css';

const META = {
  replyOnTime: { ar: 'الرد في الوقت', hint: 'أول رد خلال 15 دقيقة لعميل الإعلان، وساعتين لأي عميل تاني', icon: Timer },
  qualifiedPct: { ar: 'نسبة التأهيل', hint: 'من العملاء الجداد، كام وصل «مؤهل» أو أبعد', icon: UserCheck },
  visitPct: { ar: 'نسبة المعاينة', hint: 'من العملاء الجداد، كام وصل لاجتماع أو معاينة', icon: CalendarCheck },
  winRate: { ar: 'نسبة الكسب', hint: 'من الصفقات اللي اتحسمت، كام كسبناها', icon: Trophy },
  latePct: { ar: 'متأخرين في مرحلتهم', hint: 'عملاء مفتوحين عدّوا الوقت المسموح لمرحلتهم', icon: AlarmClock },
  idlePct: { ar: 'من غير متابعة', hint: 'عملاء مفتوحين محدش لمسهم من 48 ساعة', icon: Hourglass },
  loadPct: { ar: 'حمل فريق المبيعات', hint: 'العملاء المفتوحين ÷ سعة البياعين', icon: Gauge },
  unassigned: { ar: 'من غير مسؤول', hint: 'عملاء مفتوحين محدش استلمهم', icon: UserX },
  costPerQualified: { ar: 'تكلفة العميل المؤهل', hint: 'صرف الشهر ÷ المؤهلين من الإعلانات', icon: Coins },
};
const GROUPS = [
  { id: 'speed', ar: 'السرعة' },
  { id: 'conversion', ar: 'التحويل' },
  { id: 'flow', ar: 'تدفق الشغل' },
  { id: 'capacity', ar: 'السعة' },
  { id: 'marketing', ar: 'التسويق' },
];
const TONE = { good: 'success', ok: 'warning', bad: 'danger', none: 'neutral' };
const WORD = { good: 'في الهدف', ok: 'قريب', bad: 'بعيد عن الهدف', none: 'مفيش هدف' };
const targetText = (k) => {
  if (!k.target) return 'الهدف لسه ما اتحددش';
  const u = k.unit === '%' ? '%' : '';
  return k.target.higher ? `الهدف ${k.target.good}${u} أو أكتر` : `الهدف ${k.target.good}${u} أو أقل`;
};
const big = (k) => (k.value === null ? '—' : `${Number(k.value).toLocaleString('en-US')}${k.unit && k.unit !== '%' ? ` ${k.unit}` : ''}`);

// Always two reports — a listing is qualified, viewed and sold at a different pace than a buyer client
// is converted, so «التحويل» (qualifiedPct, visitPct, winRate) needs its own target per side. The rest
// of the scorecard (reply speed, flow, capacity, marketing cost) means the same either way and is just
// computed on the matching subset.
const SIDES = [
  { id: 'buyer', ar: 'عملاء الشراء', en: 'Buyer clients', icon: Users, filter: (l) => !isSellerLead(l), base: KPI_TARGETS },
  { id: 'seller', ar: 'عروض البيع (الملاك)', en: 'Sell offers (owners)', icon: Building, filter: (l) => isSellerLead(l), base: KPI_TARGETS_SELLER }
];

function KpiCard({ k, group }) {
  const m = META[k.id] || { ar: k.id, icon: Gauge };
  const Icon = m.icon;
  const tone = TONE[k.colour];
  return (
    <div className={`rd-card rd-kpi ui-tone-${tone}`} title={m.hint}>
      {k.unit === '%'
        ? <RingGauge value={k.value} tone={tone} size={84} />
        : <IconBadge icon={<Icon size={22} />} tone={tone} size="lg" />}
      <div className="rd-kpi__body">
        <span className="rd-kpi__group">{group}</span>
        <span className="rd-kpi__label">{k.unit === '%' && <Icon size={16} aria-hidden="true" />}{m.ar}</span>
        {k.unit !== '%' && <span className="rd-kpi__value">{big(k)}</span>}
        <span><Badge tone={tone} dot>{WORD[k.colour]}</Badge></span>
        <span className="rd-kpi__line">{targetText(k)}</span>
        <span className="rd-kpi__line">{k.note}</span>
      </div>
    </div>
  );
}

/** The 3 conversion targets (good/ok), for one side, as plain number inputs */
function TargetEditor({ side, draft, setDraft }) {
  const values = draft[side.id] || {};
  const set = (key, field, v) => setDraft((d) => ({ ...d, [side.id]: { ...(d[side.id] || {}), [key]: { ...(d[side.id]?.[key] || {}), [field]: v } } }));
  return (
    <div className="rd-kpi-edit__side">
      <h5><side.icon size={16} aria-hidden="true" /> {side.ar}</h5>
      {CONVERSION_KEYS.map((key) => {
        const cur = values[key] || side.base[key];
        return (
          <label key={key} className="rd-kpi-edit__row">
            <span>{META[key].ar}</span>
            <input type="text" inputMode="numeric" value={cur?.good ?? ''} onChange={(e) => set(key, 'good', e.target.value)} placeholder="هدف %" />
            <input type="text" inputMode="numeric" value={cur?.ok ?? ''} onChange={(e) => set(key, 'ok', e.target.value)} placeholder="تحذير %" />
          </label>
        );
      })}
    </div>
  );
}

/** «المؤشرات»: each health number against its target, coloured, grouped by what it measures — always
 *  split into buyer clients and owner (seller) offers for the conversion group. */
export default function KpiScorecardPanel({ leads = [], members = [], initialSpend = {}, me, canManage = false, lang = 'ar', triggerToast }) {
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

  const bySide = useMemo(() => SIDES.map((side) => ({
    side,
    r: kpiScorecard(leads.filter(side.filter), { members, access: getActiveAccessConfig() || {}, capacity: goals, spend, targets: applyKpiOverrides(side.base, overrides[side.id]) })
  })), [leads, members, goals, spend, overrides]);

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
                {SIDES.map((side) => <TargetEditor key={side.id} side={side} draft={draft} setDraft={setDraft} />)}
              </div>
              <div className="rd-kpi-edit__actions">
                <button type="button" className="ui-btn ui-btn--primary ui-btn--sm" onClick={onSave} disabled={saving || !ready}><Check size={14} aria-hidden="true" /> {saving ? L('بيحفظ…', 'Saving…') : L('حفظ', 'Save')}</button>
                <button type="button" className="ui-btn ui-btn--sm" onClick={() => setEditing(false)} disabled={saving}>{L('إلغاء', 'Cancel')}</button>
              </div>
            </div>
          )}
        </div>
      )}

      {bySide.map(({ side, r }) => (
        <section key={side.id} className="pr-side" aria-labelledby={`kpi-side-${side.id}`}>
          <h2 id={`kpi-side-${side.id}`} className="pr-side__title"><side.icon size={18} aria-hidden="true" /> {L(side.ar, side.en)}</h2>
          <div className="rd-score" role="group" aria-label={L('ملخص المؤشرات', 'KPI summary')}>
            <div className="rd-score__item ui-tone-success"><IconBadge icon={<CircleCheck size={22} />} tone="success" /><div><strong>{r.counts.good}</strong><span>في الهدف</span></div></div>
            <div className="rd-score__item ui-tone-warning"><IconBadge icon={<CircleAlert size={22} />} tone="warning" /><div><strong>{r.counts.ok}</strong><span>قريبين</span></div></div>
            <div className="rd-score__item ui-tone-danger"><IconBadge icon={<TriangleAlert size={22} />} tone="danger" /><div><strong>{r.counts.bad}</strong><span>بعيدين</span></div></div>
          </div>
          <div className="rd-grid rd-grid--3">
            {GROUPS.flatMap((g) => r.items.filter((k) => k.group === g.id).map((k) => <KpiCard key={k.id} k={k} group={g.ar} />))}
          </div>
        </section>
      ))}

      <p className="rd-note">التحويل والرد محسوبين على العملاء اللي وصلوا آخر 30 يوم، والكسب على الصفقات اللي اتحسمت آخر 90 يوم. أهداف التحويل الثلاثة (تأهيل، معاينة، كسب) منفصلة لكل قسم ومتعدّلة من فوق؛ الباقي مشترك ومحطوط في مكان واحد (<code>KPI_TARGETS</code>). تكلفة العميل المؤهل من غير هدف لحد ما أول شهور تبيّن الرقم الطبيعي.</p>
    </div>
  );
}
