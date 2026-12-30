import { AlertTriangle, Filter } from 'lucide-react';
import { countText } from '../../utils/sideReport';
import { Button, EmptyState, InfoTip } from '../ui';

/** «العميل بيوصل لحد فين؟»: each step opens the clients who got there. detail adds each step's days and the comparison. */
export default function FunnelCard({ report, side, onOpen, detail = false, centered = false, isAr = true }) {
  const L = (ar, en) => (isAr ? ar : en);
  const { funnel, prevFunnel, drop } = report;
  const name = (id) => (isAr ? side.labels[id].ar : side.labels[id].en);
  const title = L('العميل بيوصل لحد فين؟', 'How far clients get');
  const more = (r) => [
    r.id !== 'new' && `${r.ofPrevious}% ${L('من اللي قبلها', 'of previous')}`,
    r.avgDays > 0 && `${r.avgDays} ${L('يوم', 'd')}`,
    prevFunnel && `${L('كان', 'was')} ${prevFunnel.rows.find((x) => x.id === r.id).reached}`
  ].filter(Boolean).map((t) => ` · ${t}`).join('');
  return (
    <section className="xs-card" aria-label={title}>
      <div className="pr-card-head">
        <h3 className="xs-h pr-sec-title"><span className="pr-sec-icon ui-tone-violet"><Filter size={16} aria-hidden="true" /></span><span>{title} <small>{countText(funnel.total, isAr)}</small></span></h3>
        <InfoTip title={title} closeLabel={L('إغلاق', 'Close')} label={L(`${title} إزاي بيتحسب؟`, `${title}: how is it counted?`)}
          text={L('العملاء اللي وصلوا في الفترة بس، وكام واحد منهم وصل لكل مرحلة لحد دلوقتي.', 'Only clients who arrived in the period, and how many of them have reached each stage by now.')} />
      </div>
      {funnel.total === 0 ? <EmptyState title={L('مفيش عملاء جدد في الفترة', 'No new clients in this period')} description={L('جرّب فترة أطول من فوق.', 'Try a longer period above.')} /> : (
        <ol className={`xs-funnel${detail ? ' xs-funnel--detail' : ''}${centered ? ' xs-funnel--center' : ''}`}>
          {funnel.rows.map((r) => (
            <li key={r.id} className={drop?.id === r.id ? 'is-drop' : ''}>
              <button type="button" onClick={() => onOpen({ id: 'stage', key: r.id }, name(r.id))}>
                <span className="xs-funnel__label">{name(r.id)}</span>
                <span className="xs-funnel__bar" aria-hidden="true"><i style={{ inlineSize: `${Math.max(r.ofAll, r.reached ? 3 : 0)}%` }} /></span>
                <b className="xs-funnel__num">{r.reached}<small> · {r.ofAll}%{detail && more(r)}</small></b>
              </button>
            </li>
          ))}
        </ol>
      )}
      {drop && drop.ofPrevious < 60 && drop.lostHere > 0 && (
        <div className="xs-drop">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>{L(`أكبر تسرّب: ${countText(drop.lostHere)} وقفوا قبل «${name(drop.id)}»، و${drop.ofPrevious}% بس كمّلوا.`, `Biggest drop: ${drop.lostHere} stopped before “${name(drop.id)}”; ${drop.ofPrevious}% went on.`)}</span>
          <Button size="sm" variant="secondary" onClick={() => onOpen({ id: 'dropped', key: drop.id }, L(`وقفوا قبل «${name(drop.id)}»`, `Stopped before “${name(drop.id)}”`))}>{L('افتحهم', 'Open them')}</Button>
        </div>
      )}
    </section>
  );
}
