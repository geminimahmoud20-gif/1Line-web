import { useMemo, useState } from 'react';
import { useTasks } from '../../hooks/useTasks';
import { useGoals } from '../../hooks/useGoals';
import { teamActivity, workDays } from '../../utils/activityStats';
import { resolveRange } from '../../utils/reportPeriods';
import ActivityCard from './ActivityNumbers';

const PERIODS = [['today', 'النهارده', 'Today'], ['week', 'الأسبوع', 'This week'], ['month', 'الشهر', 'This month']];
/** Today, the week that started on Saturday, or the month so far */
const rangeOf = (id, now) => {
  if (id !== 'week') return resolveRange(id, now);
  const today = resolveRange('today', now).to;
  const sinceSaturday = (new Date(`${today}T12:00:00Z`).getUTCDay() + 1) % 7;
  return resolveRange(String(sinceSaturday + 1), now);
};

/** «أدائي»: a salesperson's own numbers, counted the same way as the manager's report */
export default function MyActivity({ leads = [], me, lang = 'ar', partial = false }) {
  const isAr = lang !== 'en';
  const { tasks } = useTasks();
  const { goals } = useGoals();
  const [period, setPeriod] = useState('today');
  const [now] = useState(() => Date.now());
  const range = useMemo(() => rangeOf(period, now), [period, now]);
  const data = useMemo(() => teamActivity({ leads, tasks, members: [{ uid: me?.uid, name: me?.name }], range, now }), [leads, tasks, me?.uid, me?.name, range, now]);
  const mine = data.people.find((p) => p.uid === me?.uid);
  if (!mine) return null;
  return (
    <section aria-label={isAr ? 'أدائي' : 'My activity'}>
      <div className="tk-view-mode" role="group">
        {PERIODS.map(([id, ar, en]) => <button key={id} type="button" className={period === id ? 'is-active' : ''} aria-pressed={period === id} onClick={() => setPeriod(id)}>{isAr ? ar : en}</button>)}
      </div>
      <ul className="ar-people">
        <ActivityCard row={mine} team={mine} target={(goals.team?.activity?.contactsPerDay || 0) * workDays(range, now)} due={(goals.team?.activity?.contactsPerDay || 0) * workDays(range, now, { finished: true })} title={isAr ? 'أدائي' : 'My activity'} isAr={isAr} />
      </ul>
      {partial && <p className="ar-small">{isAr ? 'محسوبة من العملاء المحمّلين بس. تقرير المدير بيحسب الكل.' : 'Counted from the loaded clients only.'}</p>}
    </section>
  );
}
