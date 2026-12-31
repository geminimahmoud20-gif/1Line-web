import { verdictOf } from '../../utils/activityStats';
import { RollingText } from '../ui';
import './activity-report.css';

const num = (n) => Number(n || 0).toLocaleString('en-US');

const METRIC_LABELS = {
  contacts: { ar: 'محاولات تواصل', en: 'Attempts' },
  answered: { ar: 'ردّوا', en: 'Answered' },
  calls: { ar: 'مكالمات', en: 'Calls' },
  whatsapp: { ar: 'واتساب', en: 'WhatsApp' },
  viewingsSet: { ar: 'معاينات اتحددت', en: 'Viewings set' },
  viewings: { ar: 'معاينات اتعملت', en: 'Viewings done' },
  offers: { ar: 'عروض', en: 'Offers' },
  newClients: { ar: 'عملاء جدد', en: 'New clients' },
  deals: { ar: 'صفقات', en: 'Deals' },
  commission: { ar: 'عمولة (ج)', en: 'Commission' },
  tasksDone: { ar: 'مهام اتنفذت', en: 'Tasks done' },
  tasksLate: { ar: 'متأخرة دلوقتي', en: 'Late now' }
};
const ORDER = ['contacts', 'answered', 'viewings', 'calls', 'whatsapp', 'viewingsSet', 'offers', 'deals', 'commission', 'newClients', 'tasksDone', 'tasksLate'];

/** One person's (or the team's) numbers for a period; a number opens the clients behind it */
export default function ActivityCard({ row, team, target = 0, due = 0, goal = null, title, isAr, onOpen, isTotal = false }) {
  const L = (ar, en) => (isAr ? ar : en);
  const verdict = isTotal ? null : verdictOf(row, team, due);
  const pct = target > 0 ? Math.round((row.contacts / target) * 100) : 0;
  return (
    <li className={`ar-person ${isTotal ? 'is-total' : ''}`}>
      <header>
        <strong>{title}</strong>
        {verdict && <span className={`ar-verdict is-${verdict.tone}`}>{isAr ? verdict.ar : verdict.en}</span>}
      </header>
      {target > 0 && (
        <>
          <div className={`ar-bar ${pct >= 100 ? 'is-done' : ''}`} role="progressbar" aria-valuenow={Math.min(pct, 100)} aria-valuemin={0} aria-valuemax={100} aria-label={L('هدف التواصل', 'Contact target')}><i style={{ width: `${Math.min(pct, 100)}%` }} /></div>
          <p className="ar-small">{L(`${num(row.contacts)} من ${num(target)} محاولة مطلوبة (${pct}%)`, `${num(row.contacts)} of ${num(target)} attempts (${pct}%)`)}</p>
        </>
      )}
      {goal && <p className="ar-small">{[goal.closed && L(`صفقات الشهر ${num(row.deals)} من ${num(goal.closed)}`, `Deals ${num(row.deals)} of ${num(goal.closed)}`), goal.commission && L(`العمولة ${num(row.commission)} من ${num(goal.commission)}`, `Commission ${num(row.commission)} of ${num(goal.commission)}`)].filter(Boolean).join(' · ')}</p>}
      <p className="ar-small">{row.answerRate === null ? L('لسه مفيش محاولات في الفترة دي', 'No attempts in this period') : L(`نسبة الرد ${row.answerRate}%`, `Answer rate ${row.answerRate}%`)}</p>
      <div className="ar-nums">
        {ORDER.map((m) => {
          const list = row.lists?.[m] || [];
          const inside = <><b><RollingText text={num(row[m])} /></b><span>{isAr ? METRIC_LABELS[m].ar : METRIC_LABELS[m].en}</span></>;
          const cls = `ar-num ${m === 'tasksLate' && row[m] > 0 ? 'is-late' : ''}`;
          return onOpen && list.length > 0
            ? <button key={m} type="button" className={cls} onClick={() => onOpen(`${title}: ${isAr ? METRIC_LABELS[m].ar : METRIC_LABELS[m].en}`, list)}>{inside}</button>
            : <div key={m} className={cls}>{inside}</div>;
        })}
      </div>
    </li>
  );
}
