import { Fragment, useMemo, useState } from 'react';
import { AlertTriangle, CalendarRange, Check, Copy, Pencil, Sparkles } from 'lucide-react';
import { useGoals } from '../../hooks/useGoals';
import {
  PLAN_KEYS,
  RAMP_WEIGHTS,
  SEASONAL_WEIGHTS,
  funnelCheck,
  monthPace,
  planProgress,
  quarterlyTotals,
  splitYear,
  sum,
  yearActuals
} from '../../utils/yearPlan';
import { normalizeGoals } from '../../utils/goals';
import { dayOf } from '../../utils/reportPeriods';
import { Badge, Button } from '../ui';
import './activity-report.css';

const num = (n) => Number(n || 0).toLocaleString('en-US');
const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const QUARTERS_AR = ['إجمالي الربع الأول (Q1)', 'إجمالي الربع الثاني (Q2)', 'إجمالي الربع الثالث (Q3)', 'إجمالي الربع الرابع (Q4)'];
const QUARTERS_EN = ['Q1 Subtotal', 'Q2 Subtotal', 'Q3 Subtotal', 'Q4 Subtotal'];

/** The year's target for each number, spread over its months, with quarterly subtotals, funnel math & live pace */
export default function YearPlan({ leads = [], me, canManage = false, lang = 'ar', triggerToast }) {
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

  const actual = useMemo(() => yearActuals(leads, year), [leads, year]);
  const last = useMemo(() => yearActuals(leads, year - 1), [leads, year]);
  const plan = goals.team?.plan?.[year] || {};
  const prevPlan = goals.team?.plan?.[year - 1] || {};
  const hasPrevPlan = PLAN_KEYS.some((k) => sum(prevPlan[k.id]) > 0);

  // What the people's monthly goals add up to, to see the gap against the team's plan
  const peopleMonthly = (key) => Object.values(goals.people || {}).reduce((a, p) => a + (p.buyer?.[key] || 0) + (p.seller?.[key] || 0), 0);

  const funnel = useMemo(() => {
    const src = draft ? totals : Object.fromEntries(PLAN_KEYS.map((k) => [k.id, sum(plan[k.id])]));
    return funnelCheck({
      closedTarget: Number(src.closed) || 0,
      viewingsTarget: Number(src.viewings) || 0,
      commissionTarget: Number(src.commission) || 0
    });
  }, [draft, totals, plan]);

  if (!ready) return null;

  const edit = () => {
    setDraft(Object.fromEntries(PLAN_KEYS.map((k) => [k.id, [...(plan[k.id] || Array(12).fill(0))]])));
    setTotals(Object.fromEntries(PLAN_KEYS.map((k) => [k.id, sum(plan[k.id]) || ''])));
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

  const syncTotalToMonths = (id) => {
    const mSum = sum(draft?.[id]);
    setTotals((t) => ({ ...t, [id]: mSum ? String(mSum) : '' }));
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
      ok ? L(`اتحفظت خطة ${year}`, `${year} plan saved`) : L('الخطة ماتحفظتش. حدّث الصفحة وجرّب تاني (أو محتاج صلاحية مدير مبيعات).', 'Not saved'),
      ok ? 'success' : 'error'
    );
    if (ok) setDraft(null);
  };

  const shown = PLAN_KEYS.filter((k) => draft || plan[k.id]);
  const activeCols = draft ? PLAN_KEYS : shown;

  return (
    <section className="xs-card" aria-label={L('خطة السنة', 'Year plan')}>
      <div className="ar-head">
        <div className="yp-actions">
          <h3><CalendarRange size={18} aria-hidden="true" /> {L('خطة سنة', 'Plan for')} {year}</h3>
          {draft && <Badge tone="warning">{L('تعديلات غير محفوظة', 'Unsaved draft')}</Badge>}
        </div>
        <div className="ar-head">
          <div className="tk-view-mode" role="group" aria-label={L('السنة', 'Year')}>
            {[thisYear, thisYear + 1].map((y) => (
              <button key={y} type="button" className={year === y ? 'is-active' : ''} aria-pressed={year === y} onClick={() => { setYear(y); setDraft(null); }}>
                {y}
              </button>
            ))}
          </div>
          {canManage && !draft && (
            <Button size="sm" variant="secondary" icon={<Pencil size={15} aria-hidden="true" />} onClick={edit}>
              {shown.length ? L('تعديل الخطة', 'Edit') : L('حط مستهدف السنة', 'Set the year')}
            </Button>
          )}
          {draft && hasPrevPlan && (
            <Button size="sm" variant="ghost" icon={<Copy size={14} aria-hidden="true" />} onClick={copyPrevPlan}>
              {L(`نسخ خطة ${year - 1}`, `Copy ${year - 1}`)}
            </Button>
          )}
        </div>
      </div>

      {!draft && !shown.length && (
        <p className="ar-small">
          {L('لسه مفيش خطة للسنة دي. اكتب مستهدف السنة ووزّعه على الشهور لمتابعة الإنجاز والإيقاع.', 'No plan for this year yet.')}
        </p>
      )}

      {draft && (
        <>
          <div className="yp-summary">
            {PLAN_KEYS.map((k) => {
              const targetVal = Number(totals[k.id]) || 0;
              const monthsSum = sum(draft[k.id]);
              const diff = monthsSum - targetVal;
              const matched = targetVal === monthsSum;
              return (
                <div key={k.id} className="ar-person">
                  <label className="ar-field">
                    {L(`مستهدف السنة: ${k.ar}`, `Year: ${k.en}`)}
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
                    {sum(last[k.id]) >= 12 && (
                      <Button size="sm" variant="ghost" onClick={() => spread(k.id, 'last')}>{L(`زي ${year - 1}`, `Like ${year - 1}`)}</Button>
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
                <Sparkles size={15} aria-hidden="true" />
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

      {!draft && shown.length > 0 && (
        <div className="yp-summary">
          {shown.map((k) => {
            const p = planProgress(plan[k.id], actual[k.id], year, now);
            const pct = p.target ? Math.round((p.done / p.target) * 100) : 0;
            const month = p.current >= 0 && p.current < 12 ? p.current : 0;
            const curPace = year === thisYear && curMonthIdx >= 0 && curMonthIdx < 12
              ? monthPace(plan[k.id][curMonthIdx], actual[k.id][curMonthIdx], year, curMonthIdx, now)
              : null;
            const team = k.id === 'viewings' ? 0 : peopleMonthly(k.id);
            const barClass = `yp-prog ${pct >= 100 ? 'is-done' : p.dueSoFar > p.doneSoFar ? 'is-behind' : ''}`;

            return (
              <div key={k.id} className="ar-person">
                <header>
                  <strong>{isAr ? k.ar : k.en}</strong>
                  <span>{num(p.done)} / {num(p.target)} ({pct}%)</span>
                </header>
                <progress className={barClass} value={Math.min(pct, 100)} max={100} />
                <p className="ar-small">
                  {L(`باقي ${num(p.left)} على ${p.monthsLeft} شهر = ${num(p.perMonth)}/شهر`, `${num(p.left)} left, ${num(p.perMonth)}/mo`)}
                  {p.dueSoFar > p.doneSoFar && (
                    <span className="yp-short">{L(` · متأخرين ${num(p.dueSoFar - p.doneSoFar)} عن الشهور السابقة`, ` · ${num(p.dueSoFar - p.doneSoFar)} behind`)}</span>
                  )}
                </p>
                {curPace && curPace.dailyNeeded > 0 && (
                  <p className="ar-small">
                    {L(`الشهر الحالي: مطلوب ${num(curPace.dailyNeeded)} في اليوم`, `This month: ${num(curPace.dailyNeeded)}/day needed`)}
                    {' · '}
                    <span className={curPace.status === 'behind' ? 'yp-short' : 'yp-pace'}>
                      {curPace.status === 'behind' ? L('متأخر عن إيقاع اليوم', 'Behind daily pace') : L('على المسار', 'On pace')}
                    </span>
                  </p>
                )}
                {team > 0 && team < plan[k.id][month] && (
                  <p className="ar-small yp-short">
                    {L(`أهداف البياعين الشهرية (${num(team)}) أقل من خطة الشهر (${num(plan[k.id][month])})`, `Sellers' monthly goals (${num(team)}) are below plan (${num(plan[k.id][month])})`)}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {(draft || shown.length > 0) && (
        <div className="yp-scroll">
          <table className="yp-table">
            <thead>
              <tr>
                <th scope="col">{L('الشهر', 'Month')}</th>
                {activeCols.map((k) => <th key={k.id} scope="col">{isAr ? k.ar : k.en}</th>)}
              </tr>
            </thead>
            <tbody>
              {[0, 1, 2, 3].map((q) => {
                const start = q * 3;
                const qIndices = [start, start + 1, start + 2];
                return (
                  <Fragment key={q}>
                    {qIndices.map((i) => {
                      const name = MONTHS_AR[i];
                      const current = year === thisYear && i === curMonthIdx;
                      const past = year < thisYear || (year === thisYear && i < curMonthIdx);
                      return (
                        <tr key={name} className={current ? 'is-now' : ''}>
                          <th scope="row">
                            {isAr ? name : MONTHS_EN[i]}
                            {current && <Badge tone="accent">{L('الحالي', 'Now')}</Badge>}
                          </th>
                          {activeCols.map((k) => {
                            if (draft) {
                              return (
                                <td key={k.id}>
                                  <input
                                    inputMode="numeric"
                                    aria-label={`${k.ar} ${name}`}
                                    value={draft[k.id][i] || ''}
                                    placeholder="0"
                                    onChange={(e) => setDraft((d) => ({ ...d, [k.id]: d[k.id].map((v, j) => (j === i ? Number(e.target.value.replace(/\D/g, '')) : v)) }))}
                                  />
                                </td>
                              );
                            }
                            const target = plan[k.id][i] || 0;
                            const act = actual[k.id][i] || 0;
                            const pace = monthPace(target, act, year, i, now);
                            const cls = past || current ? (pace.status === 'met' ? 'yp-met' : pace.status === 'behind' ? 'yp-short' : 'yp-pace') : '';
                            return (
                              <td key={k.id}>
                                <div className="yp-cell">
                                  <span className={cls}>
                                    {past || current ? `${num(act)} / ` : ''}{num(target)}
                                  </span>
                                  {(past || current) && target > 0 && (
                                    <span className="yp-cell__sub">
                                      {pace.pct}% ({pace.variance >= 0 ? `+${num(pace.variance)}` : num(pace.variance)})
                                    </span>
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
                            {draft ? num(qTarget) : `${num(qActual)} / ${num(qTarget)} (${qPct}%)`}
                          </td>
                        );
                      })}
                    </tr>
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {draft && (
        <div className="yp-footer-actions">
          <Button icon={<Check size={16} aria-hidden="true" />} disabled={saving} onClick={submit}>
            {saving ? L('بيحفظ…', 'Saving…') : L('حفظ الخطة', 'Save the plan')}
          </Button>
          <Button variant="ghost" disabled={saving} onClick={() => setDraft(null)}>{L('إلغاء', 'Cancel')}</Button>
        </div>
      )}
    </section>
  );
}
