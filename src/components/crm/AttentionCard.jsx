import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, Siren } from 'lucide-react';
import { countText, listBehind, listSize } from '../../utils/sideReport';
import { Badge, Button } from '../ui';

const LEVELS = {
  urgent: { ar: 'عاجل', en: 'Urgent', tone: 'danger', icon: Siren },
  important: { ar: 'مهم', en: 'Important', tone: 'warning', icon: AlertTriangle },
  info: { ar: 'للعلم', en: 'FYI', tone: 'info', icon: Info },
  good: { ar: 'كويس', en: 'Good', tone: 'success', icon: CheckCircle2 }
};
const SHOWN = 3;

/**
 * «محتاج تدخّل دلوقتي»: what to act on, most urgent first. Three show, the rest wait behind «عرض الكل».
 * Each says its number, what it is, and opens the clients or tasks behind it. alerts: sideReport().alerts
 */
export default function AttentionCard({ alerts = [], scope, onOpen, isAr = true }) {
  const L = (ar, en) => (isAr ? ar : en);
  const [all, setAll] = useState(false);
  const acts = alerts.some((a) => a.level === 'urgent' || a.level === 'important');
  return (
    <section className="xs-card" aria-label={L('محتاج تدخّل دلوقتي', 'Needs you now')}>
      <h3 className="xs-h pr-sec-title"><span className={`pr-sec-icon ${acts ? 'ui-tone-danger' : 'ui-tone-success'}`}>{acts ? <AlertTriangle size={16} aria-hidden="true" /> : <CheckCircle2 size={16} aria-hidden="true" />}</span><span>{L('محتاج تدخّل دلوقتي', 'Needs you now')}</span></h3>
      <ul className="xs-findings pr-alerts">
        {!acts && <li className="is-good"><CheckCircle2 size={20} aria-hidden="true" /><span>{L('مفيش حاجة عاجلة: محدش مستني من يوم، ومفيش مهام متأخرة على عملاء.', 'Nothing urgent: nobody waiting for a day and no late client tasks.')}</span></li>}
        {alerts.map((a, i) => {
          const level = LEVELS[a.level];
          const Icon = level.icon;
          const rows = listBehind(a.list, scope);
          const size = listSize(rows);
          const text = L(a.ar, a.en);
          return (
            <li key={a.id} className={`pr-alert ui-tone-${level.tone}`} hidden={!all && i >= SHOWN} data-export={`${L(level.ar, level.en)}: ${a.value} ${text}`}>
              <strong className="pr-alert__num"><bdi dir="ltr">{a.value}</bdi></strong>
              <span className="pr-alert__body">
                <Badge tone={level.tone}><Icon size={16} aria-hidden="true" /> {L(level.ar, level.en)}</Badge>
                <span className="pr-alert__text">{text}{!a.live && <small> · {L('في الفترة المختارة', 'in the chosen period')}</small>}</span>
              </span>
              {size > 0 && <Button size="sm" variant="secondary" className="pr-alert__go" onClick={() => onOpen(a.list, text)}>{size === 1 ? (rows.tasks ? L('افتح المهمة', 'Open the task') : L('افتح العميل', 'Open the client')) : `${L('افتح الـ', 'Open')} ${countText(size, isAr, rows.tasks ? 'task' : 'lead')}`}</Button>}
            </li>
          );
        })}
      </ul>
      {alerts.length > SHOWN && (
        <Button size="sm" variant="ghost" className="pr-more" aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? L('عرض أقل', 'Show fewer') : L(`عرض الكل (${alerts.length})`, `Show all (${alerts.length})`)}
        </Button>
      )}
    </section>
  );
}
