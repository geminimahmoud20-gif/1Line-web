import { useMemo, useState } from 'react';
import { CalendarRange, Check, Pencil } from 'lucide-react';
import { useGoals } from '../../hooks/useGoals';
import { PLAN_KEYS, planProgress, splitYear, sum, yearActuals } from '../../utils/yearPlan';
import { normalizeGoals } from '../../utils/goals';
import { dayOf } from '../../utils/reportPeriods';
import { Button } from '../ui';
import './activity-report.css';

const num = (n) => Number(n || 0).toLocaleString('en-US');
const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The year's target for each number, spread over its months, with what really happened beside it */
export default function YearPlan({ leads = [], me, canManage = false, lang = 'ar', triggerToast }) {
  const isAr = lang !== 'en';
  const L = (ar, en) => (isAr ? ar : en);
  const { goals, ready, save } = useGoals();
  const [now] = useState(() => Date.now());
  const thisYear = Number(dayOf(now).slice(0, 4));
  // In December the plan worth writing is next year's
  const [year, setYear] = useState(() => (dayOf(now).slice(5, 7) === '12' ? thisYear + 1 : thisYear));
  const [draft, setDraft] = useState(null); // { closed: [12], … } while editing
  const [totals, setTotals] = useState({});
  const [saving, setSaving] = useState(false);
  const actual = useMemo(() => yearActuals(leads, year), [leads, year]);
  const last = useMemo(() => yearActuals(leads, year - 1), [leads, year]);
  const plan = goals.team?.plan?.[year] || {};
  // What the people's monthly goals add up to, to see the gap against the team's plan
  const peopleMonthly = (key) => Object.values(goals.people || {}).reduce((a, p) => a + (p.buyer?.[key] || 0) + (p.seller?.[key] || 0), 0);
  if (!ready) return null;

  const edit = () => {
    setDraft(Object.fromEntries(PLAN_KEYS.map((k) => [k.id, plan[k.id] || Array(12).fill(0)])));
    setTotals(Object.fromEntries(PLAN_KEYS.map((k) => [k.id, sum(plan[k.id]) || ''])));
  };
  // Last year's shape is used only when it says something (a year with a handful of deals does not)
  const spread = (id, byLast) => setDraft((d) => ({ ...d, [id]: splitYear(totals[id], byLast && sum(last[id]) >= 12 ? last[id] : null) }));
  const submit = async () => {
    const months = {};
    for (const k of PLAN_KEYS) {
      const total = Number(totals[k.id]) || 0;
      months[k.id] = total && !sum(draft[k.id]) ? splitYear(total) : draft[k.id];
      if (total && sum(months[k.id]) !== total) return triggerToast?.(L(`${k.ar}: مجموع الشهور ${num(sum(months[k.id]))} مش بيساوي مستهدف السنة ${num(total)}`, `${k.en}: months do not add up to the year`), 'error');
    }
    setSaving(true);
    const next = normalizeGoals({ ...goals, team: { ...goals.team, plan: { ...(goals.team?.plan || {}), [year]: months } } });
    const ok = await save(next, me?.uid);
    setSaving(false);
    triggerToast?.(ok ? L(`اتحفظت خطة ${year}`, `${year} plan saved`) : L('الخطة ماتحفظتش. حدّث الصفحة وجرّب تاني (أو محتاج صلاحية مدير مبيعات).', 'Not saved'), ok ? 'success' : 'error');
    if (ok) setDraft(null);
  };
  const shown = PLAN_KEYS.filter((k) => draft || plan[k.id]);

  return (
    <section className="xs-card" aria-label={L('خطة السنة', 'Year plan')}>
      <div className="ar-head">
        <h3><CalendarRange size={18} aria-hidden="true" /> {L('خطة سنة', 'Plan for')} {year}</h3>
        <div className="ar-head">
          <div className="tk-view-mode" role="group" aria-label={L('السنة', 'Year')}>
            {[thisYear, thisYear + 1].map((y) => <button key={y} type="button" className={year === y ? 'is-active' : ''} aria-pressed={year === y} onClick={() => { setYear(y); setDraft(null); }}>{y}</button>)}
          </div>
          {canManage && !draft && <Button size="sm" variant="secondary" icon={<Pencil size={15} aria-hidden="true" />} onClick={edit}>{shown.length ? L('تعديل الخطة', 'Edit') : L('حط مستهدف السنة', 'Set the year')}</Button>}
        </div>
      </div>

      {!draft && !shown.length && <p className="ar-small">{L('لسه مفيش خطة للسنة دي. اكتب مستهدف السنة ووزّعه على الشهور.', 'No plan for this year yet.')}</p>}

      {draft && (
        <div className="yp-summary">
          {PLAN_KEYS.map((k) => (
            <div key={k.id} className="ar-person">
              <label className="ar-field">{L(`مستهدف السنة: ${k.ar}`, `Year: ${k.en}`)}
                <input inputMode="numeric" value={totals[k.id]} onChange={(e) => setTotals((t) => ({ ...t, [k.id]: e.target.value.replace(/\D/g, '') }))} />
              </label>
              <div className="ar-head">
                <Button size="sm" variant="secondary" onClick={() => spread(k.id, false)}>{L('وزّع بالتساوي', 'Split equally')}</Button>
                {sum(last[k.id]) >= 12 && <Button size="sm" variant="ghost" onClick={() => spread(k.id, true)}>{L(`زي ${year - 1}`, `Like ${year - 1}`)}</Button>}
              </div>
              <p className="ar-small">{L(`مجموع الشهور: ${num(sum(draft[k.id]))}`, `Months add up to ${num(sum(draft[k.id]))}`)}</p>
            </div>
          ))}
        </div>
      )}

      {!draft && shown.length > 0 && (
        <div className="yp-summary">
          {shown.map((k) => {
            const p = planProgress(plan[k.id], actual[k.id], year, now);
            const pct = p.target ? Math.round((p.done / p.target) * 100) : 0;
            const month = p.current >= 0 && p.current < 12 ? p.current : 0;
            const team = k.id === 'viewings' ? 0 : peopleMonthly(k.id);
            return (
              <div key={k.id} className="ar-person">
                <header><strong>{isAr ? k.ar : k.en}</strong><span>{num(p.done)} / {num(p.target)}</span></header>
                <div className={`ar-bar ${pct >= 100 ? 'is-done' : ''}`}><i style={{ width: `${Math.min(pct, 100)}%` }} /></div>
                <p className="ar-small">
                  {L(`باقي ${num(p.left)} على ${p.monthsLeft} شهر = ${num(p.perMonth)} في الشهر`, `${num(p.left)} left, ${num(p.perMonth)} a month`)}
                  {p.dueSoFar > p.doneSoFar && <span className="yp-short">{L(` · متأخرين ${num(p.dueSoFar - p.doneSoFar)} عن الشهور اللي فاتت`, ` · ${num(p.dueSoFar - p.doneSoFar)} behind`)}</span>}
                </p>
                {team > 0 && team < plan[k.id][month] && <p className="ar-small yp-short">{L(`أهداف البياعين الشهرية مجموعها ${num(team)}، أقل من خطة الشهر (${num(plan[k.id][month])})`, `Sellers' monthly goals add to ${num(team)}, below the plan`)}</p>}
              </div>
            );
          })}
        </div>
      )}

      {(draft || shown.length > 0) && (
        <div className="yp-scroll">
          <table className="yp-table">
            <thead><tr><th scope="col">{L('الشهر', 'Month')}</th>{(draft ? PLAN_KEYS : shown).map((k) => <th key={k.id} scope="col">{isAr ? k.ar : k.en}</th>)}</tr></thead>
            <tbody>
              {MONTHS_AR.map((name, i) => {
                const current = year === thisYear && i === Number(dayOf(now).slice(5, 7)) - 1;
                const past = year < thisYear || (year === thisYear && i < Number(dayOf(now).slice(5, 7)) - 1);
                return (
                  <tr key={name} className={current ? 'is-now' : ''}>
                    <th scope="row">{isAr ? name : MONTHS_EN[i]}</th>
                    {(draft ? PLAN_KEYS : shown).map((k) => (
                      <td key={k.id}>
                        {draft
                          ? <input inputMode="numeric" aria-label={`${k.ar} ${name}`} value={draft[k.id][i] || ''} placeholder="0" onChange={(e) => setDraft((d) => ({ ...d, [k.id]: d[k.id].map((v, j) => (j === i ? Number(e.target.value.replace(/\D/g, '')) : v)) }))} />
                          : <span className={past || current ? (actual[k.id][i] >= plan[k.id][i] ? 'yp-met' : past ? 'yp-short' : '') : ''}>{past || current ? `${num(actual[k.id][i])} / ` : ''}{num(plan[k.id][i])}</span>}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {draft && (
        <div className="ar-head">
          <Button icon={<Check size={16} aria-hidden="true" />} disabled={saving} onClick={submit}>{saving ? L('بيحفظ…', 'Saving…') : L('حفظ الخطة', 'Save the plan')}</Button>
          <Button variant="ghost" disabled={saving} onClick={() => setDraft(null)}>{L('إلغاء', 'Cancel')}</Button>
        </div>
      )}
    </section>
  );
}
