import { useMemo } from 'react';
import { TrendingUp, TrendingDown, Users, Building } from 'lucide-react';
import { lostReport } from '../../utils/lostReport';
import { STAGE_LABELS, STAGE_LABELS_SELLER } from '../../utils/performanceReport';
import { isSellerLead } from '../../utils/crmLeadViews';
import { Badge, EmptyState } from '../ui';
import './performance-report.css';

const num = (n) => Number(n || 0).toLocaleString('en-US');

// Always two reports — why a buyer walks away and why an owner pulls a listing are different questions
// (same split as PerformanceReportPanel / ExecutiveSummaryPanel).
const SIDES = [
  { id: 'buyer', ar: 'عملاء الشراء', en: 'Buyer clients', icon: Users, filter: (l) => !isSellerLead(l), labels: STAGE_LABELS },
  { id: 'seller', ar: 'عروض البيع (الملاك)', en: 'Sell offers (owners)', icon: Building, filter: (l) => isSellerLead(l), labels: STAGE_LABELS_SELLER }
];

function Bars({ rows, total, label }) {
  return (
    <ul className="pr-funnel">
      {rows.map((r) => (
        <li key={r.id}>
          <div className="pr-funnel__top"><span>{label ? label(r) : r.label}</span><b>{num(r.count)} <small>({total ? Math.round((r.count / total) * 100) : 0}%)</small></b></div>
          <div className="pr-bar" aria-hidden="true"><i style={{ width: `${total ? Math.max(2, Math.round((r.count / total) * 100)) : 0}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

/** «ضياع العملاء»: who we lost in the period, why, where in the pipeline, and which ones deserve a second try (managers) */
export default function LostReportPanel({ leads = [], range, prevRange = null, lang = 'ar', onOpenLead }) {
  const isAr = lang !== 'en';
  const L = (ar, en) => (isAr ? ar : en);

  const bySide = useMemo(
    () => SIDES.map((side) => ({ side, data: lostReport(leads.filter(side.filter), { range, prevRange }) })),
    [leads, range, prevRange]
  );

  return (
    <section className="pr-panel">
      {bySide.map(({ side, data: r }) => {
        const stageName = (id) => (side.labels[id] ? (isAr ? side.labels[id].ar : side.labels[id].en) : id);
        const trend = r.change === null ? null : r.change > 0 ? 'is-bad' : r.change < 0 ? 'is-good' : '';
        const Icon = side.icon;
        return (
          <div key={side.id} className="pr-side">
            <h2 className="pr-side__title"><Icon size={18} aria-hidden="true" /> {L(side.ar, side.en)}</h2>
            {r.undated > 0 && <p className="pr-note">{L(`${num(r.undated)} عميل مخسور تاريخ خسارته مش متسجّل، فمش محسوب في أي فترة.`, `${num(r.undated)} lost clients have no recorded date, so they count in no period.`)}</p>}
            {r.total === 0 ? (
              <EmptyState title={L('ماضيعناش عملاء في الفترة دي', 'No clients lost in this period')} description={prevRange && r.prevTotal ? L(`الفترة المقارنة كان فيها ${r.prevTotal}.`, `The comparison had ${r.prevTotal}.`) : undefined} />
            ) : (
              <>
                <div className="pr-cards">
                  <div className="pr-card">
                    <span className="pr-card__label">{L('عملاء ضاعوا', 'Clients lost')}</span>
                    <strong className="pr-card__value">{num(r.total)}</strong>
                    {prevRange ? (
                      <span className={`pr-card__delta ${trend || ''}`}>
                        {r.change > 0 && <TrendingUp size={14} aria-hidden="true" />}{r.change < 0 && <TrendingDown size={14} aria-hidden="true" />}
                        {r.change === null ? (r.total > 0 ? L('جديد', 'new') : '—') : `${r.change > 0 ? '+' : ''}${r.change}%`}<small>{L('كان', 'was')} {num(r.prevTotal)}</small>
                      </span>
                    ) : <span className="pr-card__delta">&#8203;</span>}
                  </div>
                  <div className="pr-card"><span className="pr-card__label">{L('عمولة ضاعت', 'Commission lost')}</span><strong className="pr-card__value">{num(r.valueLost)} {L('ج', 'EGP')}</strong><span className="pr-card__delta">&#8203;</span></div>
                  <div className="pr-card"><span className="pr-card__label">{L('ضاعوا بعد معاينة أو أكتر', 'Lost after a viewing')}</span><strong className="pr-card__value">{num(r.close)}</strong><span className="pr-card__delta">{L('كانوا قريبين: يستاهلوا محاولة تانية', 'Close: worth a second try')}</span></div>
                  <div className="pr-card"><span className="pr-card__label">{L('اتخسروا بعد', 'Lost after')}</span><strong className="pr-card__value">{num(r.daysToLose)} {L('يوم', 'days')}</strong><span className="pr-card__delta">{L('من وصولهم (متوسط)', 'on average')}</span></div>
                </div>

                <div className="pr-block"><h3>{L('ليه ضاعوا؟', 'Why?')}</h3><Bars rows={r.reasons} total={r.total} /></div>
                <div className="pr-block"><h3>{L('كانوا في أنهي مرحلة؟', 'At which stage?')}</h3><Bars rows={r.stages} total={r.total} label={(x) => stageName(x.id)} /></div>

                <div className="pr-block">
                  <h3>{L('ومين كان معاهم؟', 'With whom?')}</h3>
                  <div className="pr-table-wrap">
                    <table className="pr-table">
                      <thead><tr><th>{L('البياع', 'Seller')}</th><th>{L('ضاعوا', 'Lost')}</th><th>{L('بعد معاينة', 'After viewing')}</th><th>{L('عمولة ضاعت', 'Commission lost')}</th></tr></thead>
                      <tbody>{r.sellers.map((s) => <tr key={s.id}><th scope="row">{s.label}</th><td>{num(s.count)}</td><td>{num(s.close)}</td><td>{num(s.commission)}</td></tr>)}</tbody>
                    </table>
                  </div>
                </div>

                <div className="pr-block"><h3>{L('وجايين منين؟', 'From which source?')}</h3><Bars rows={r.sources} total={r.total} /></div>

                {r.top.length > 0 && (
                  <div className="pr-block">
                    <h3>{L('أكبر الخسائر (القريبين الأول)', 'Biggest losses (close ones first)')}</h3>
                    <ul className="pr-lost">
                      {r.top.map(({ lead, reason, stage, commission, close }) => {
                        const reasonText = r.reasons.find((x) => x.id === reason)?.label;
                        return (
                          <li key={lead.id}>
                            <button type="button" onClick={() => onOpenLead?.(lead)}>
                              <span className="pr-lost__name">{lead.name || L('عميل', 'Client')}</span>
                              <span className="pr-lost__meta">
                                {close && <Badge tone="danger">{L('كان قريب', 'was close')}</Badge>}
                                <Badge tone="neutral">{stageName(stage)}</Badge>
                                {reasonText && <Badge tone="warning">{reasonText}</Badge>}
                                {lead.ownerName && <Badge tone="info">{lead.ownerName}</Badge>}
                                {commission > 0 && <Badge tone="accent">{num(commission)} {L('ج', 'EGP')}</Badge>}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                    <p className="pr-note">{L('دوس على العميل يفتح ملفه عشان تحاول معاه تاني أو تراجع سبب الخسارة.', 'Open a client to try again or review the reason.')}</p>
                  </div>
                )}
              </>
            )}
          </div>
        );
      })}
    </section>
  );
}
