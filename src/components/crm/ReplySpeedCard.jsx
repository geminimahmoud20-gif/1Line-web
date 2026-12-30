import { Clock } from 'lucide-react';
import { MIN_RATE_SAMPLE, rateText, shareText } from '../../utils/replyStats';
import { durationText } from '../../utils/reportMetrics';
import { BarList, InfoTip } from '../ui';

const toneOf = (s) => (s.judged < MIN_RATE_SAMPLE ? 'neutral' : s.inTimePct >= 80 ? 'success' : s.inTimePct >= 60 ? 'warning' : 'danger');

/** «سرعة رد الفريق»: everyone's share of replies in time side by side, slowest first; a bar opens that person's late clients */
export default function ReplySpeedCard({ report, onOpen, isAr = true }) {
  const L = (ar, en) => (isAr ? ar : en);
  const { sellers, metrics: m } = report;
  const few = (s) => (s.judged < MIN_RATE_SAMPLE ? 1 : 0);
  const people = sellers.filter((s) => s.judged > 0).sort((a, b) => few(a) - few(b) || a.inTimePct - b.inTimePct);
  if (!people.length) return null;
  const nameOf = (s) => (s.key === '—' ? L('من غير مسؤول', 'No owner') : s.name || L('غير معروف', 'Unknown'));
  return (
    <section className="xs-card" aria-label={L('سرعة رد الفريق', 'Team reply speed')}>
      <div className="pr-card-head">
        <h3 className="xs-h pr-sec-title"><span className="pr-sec-icon ui-tone-info"><Clock size={16} aria-hidden="true" /></span><span>{L('سرعة رد الفريق', 'Team reply speed')} <small>{L('الكل', 'All')}: {rateText(m.inTime.cur, m.judged.cur, isAr)}</small></span></h3>
        <InfoTip title={L('سرعة رد الفريق', 'Team reply speed')} closeLabel={L('إغلاق', 'Close')} label={L('سرعة رد الفريق: إزاي بتتحسب؟', 'Team reply speed: how is it counted?')}
          text={L('نسبة عملاء الفترة اللي كل واحد رد عليهم خلال المهلة. أقل من 5 عملاء بيظهر رمادي لأن العدد قليل للحكم. الضغط على الاسم بيفتح العملاء اللي اتأخر عليهم.', 'The share of the period’s clients each person answered within the limit. Fewer than 5 clients shows grey: too few to judge. A name opens the clients answered late.')} />
      </div>
      <BarList
        max={100}
        items={people.map((s) => ({ id: s.key, label: nameOf(s), value: s.inTimePct, note: `${shareText(s.inTime, s.judged, isAr)}${s.medianReplyMs ? ` · ${L('الوسيط', 'median')} ${durationText(s.medianReplyMs, isAr)}` : ''}`, tone: toneOf(s) }))}
        valueText={(it) => `${it.value}%`}
        ariaLabel={L('نسبة الرد في الميعاد لكل واحد', 'Share of replies in time per person')}
        onSelect={(it) => onOpen({ id: 'sellerLate', key: it.id }, L(`${it.label}: ردود متأخرة أو لسه مستنية`, `${it.label}: replied late or still waiting`))}
      />
    </section>
  );
}
