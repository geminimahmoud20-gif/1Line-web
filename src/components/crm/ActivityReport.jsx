import { useMemo, useState } from 'react';
import { Activity } from 'lucide-react';
import { useGoals } from '../../hooks/useGoals';
import { usePeriodTasks } from '../../hooks/usePeriodTasks';
import { useReportList } from '../../hooks/useReportList';
import { teamActivity, workDays } from '../../utils/activityStats';
import { rangeText } from '../../utils/reportPeriods';
import ActivityCard from './ActivityNumbers';
import ReportListDrawer from './ReportListDrawer';

/** «نشاط البياعين»: what each one did in the chosen period, against the daily contact target (managers) */
export default function ActivityReport({ leads = [], members = [], me, range, now, lang = 'ar', onOpenLead, triggerToast }) {
  const isAr = lang !== 'en';
  const L = (ar, en) => (isAr ? ar : en);
  const { tasks, partial } = usePeriodTasks(range.from);
  const { goals, save } = useGoals();
  const drawer = useReportList();
  const data = useMemo(() => teamActivity({ leads, tasks, members, range, now }), [leads, tasks, members, range, now]);
  const daily = goals.team?.activity?.contactsPerDay || 0;
  const [draft, setDraft] = useState(null);
  const target = daily * workDays(range, now);
  const saveDaily = async () => {
    if (draft === null || Number(draft || 0) === daily) return setDraft(null);
    const ok = await save({ ...goals, team: { ...goals.team, activity: { contactsPerDay: draft } } }, me?.uid);
    triggerToast?.(ok ? L('اتحفظ الهدف اليومي', 'Daily target saved') : L('الهدف ماتحفظش. محتاج صلاحية مدير مبيعات.', 'Not saved'), ok ? 'success' : 'error');
    return setDraft(null);
  };

  return (
    <section className="xs-card" aria-label={L('نشاط البياعين', 'Sales activity')}>
      <div className="ar-head">
        <div>
          <h3><Activity size={18} aria-hidden="true" /> {L('نشاط البياعين', 'Sales activity')}</h3>
          <p className="ar-small">{rangeText(range, isAr)} · {L('غيّر الفترة من فوق (النهارده، آخر 7 أيام، الشهر ده…)', 'Change the period above')}</p>
        </div>
        <label className="ar-field">
          {L('المطلوب لكل بياع في اليوم (محاولات)', 'Attempts per seller per day')}
          <input inputMode="numeric" value={draft ?? (daily || '')} placeholder="—" onChange={(e) => setDraft(e.target.value.replace(/\D/g, ''))} onBlur={saveDaily} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
        </label>
      </div>
      {partial && <p className="ar-small">{L('المهام القديمة ماتحمّلتش، فرقم «مهام اتنفذت» ممكن يكون ناقص.', 'Older tasks could not be read.')}</p>}
      <ul className="ar-people">
        <ActivityCard isTotal row={data.total} team={data.total} title={L('الفريق كله', 'Whole team')} isAr={isAr} onOpen={drawer.show} />
        {data.people.map((p) => <ActivityCard key={p.uid} row={p} team={data.total} target={target} title={p.name || L('حساب غير معروف', 'Unknown account')} isAr={isAr} onOpen={drawer.show} />)}
      </ul>
      <p className="ar-small">{L('المحاولة = نتيجة اتسجلت على العميل (رد، لم يرد…). الضغط على زر الاتصال لوحده مش بيتحسب، و«لم يرد» المتكررة خلال 10 دقايق محاولة واحدة. تقسيم مكالمة/واتساب بيبدأ من يوم تفعيل التحديث ده. أيام الشغل: كل الأيام ما عدا الجمعة.', 'An attempt is a logged result.')}</p>
      <ReportListDrawer list={drawer.list} leads={leads} onClose={drawer.close} onOpenLead={onOpenLead} isAr={isAr} />
    </section>
  );
}
