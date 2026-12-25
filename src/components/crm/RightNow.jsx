import { AlertTriangle, CheckCircle2, ListTodo } from 'lucide-react';
import './executive-summary.css';

/**
 * «دلوقتي»: who is waiting and what is late this minute. Kept apart from the numbers of the chosen period, which
 * these never follow. findings: [{ side, list }]; loose: the tasks tied to no client (utils/performanceReport looseTasks).
 */
export default function RightNow({ findings = [], loose = { open: 0, overdue: 0 }, isAr = true }) {
  const L = (ar, en) => (isAr ? ar : en);
  const rows = findings.flatMap(({ side, list }) => list.map((f) => ({ id: `${side.id}-${f.text}`, side, text: f.text })));
  return (
    <section className="xs-card" aria-labelledby="xs-now">
      <h2 id="xs-now" className="xs-h">{L('دلوقتي', 'Right now')}<small> · {L('مش مرتبط بالفترة المختارة', 'not tied to the chosen period')}</small></h2>
      <ul className="xs-findings">
        {rows.length === 0 && <li className="is-good"><CheckCircle2 size={16} aria-hidden="true" /><span>{L('مفيش عملاء جدد مستنيين من يوم ولا مهام متأخرة على عملاء.', 'No new client waiting for a day and no late client tasks.')}</span></li>}
        {rows.map((r) => <li key={r.id} className="is-warn"><AlertTriangle size={16} aria-hidden="true" /><span>{L(r.side.ar, r.side.en)}: {r.text}</span></li>)}
        {loose.open > 0 && <li className="is-info"><ListTodo size={16} aria-hidden="true" /><span>{L(`${loose.open} مهمة مفتوحة مش مربوطة بعميل (منهم ${loose.overdue} متأخرة)، ومش محسوبة في التقارير تحت.`, `${loose.open} open tasks are not tied to a client (${loose.overdue} late) and are left out of the reports below.`)}</span></li>}
      </ul>
    </section>
  );
}
