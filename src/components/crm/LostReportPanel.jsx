import { useMemo } from 'react';
import { useReportList } from '../../hooks/useReportList';
import { moneyParts } from '../../utils/reportMetrics';
import { lostReport, lostLeads } from '../../utils/lostReport';
import { REPORT_SIDES } from '../../utils/reportSides';
import { Badge, BarList, EmptyState, KpiRow, KpiTile } from '../ui';
import SideReports from './SideReports';
import ReportListDrawer from './ReportListDrawer';
import './performance-report.css';

const num = (n) => Number(n || 0).toLocaleString('en-US');

/** «ضياع العملاء»: who we lost in the period, why, where in the pipeline, and which ones deserve a second try (managers) */
export default function LostReportPanel({ leads = [], range, prevRange = null, side, onSide, lang = 'ar', onOpenLead }) {
  const isAr = lang !== 'en';
  const L = (ar, en) => (isAr ? ar : en);

  const drawer = useReportList();
  const bySide = useMemo(
    () => Object.fromEntries(REPORT_SIDES.map((s) => [s.id, lostReport(leads.filter(s.filter), { range, prevRange })])),
    [leads, range, prevRange]
  );

  return (
    <section className="pr-panel">
      <SideReports side={side} onSide={onSide} isAr={isAr}>{(s) => {
        const r = bySide[s.id];
        const stageName = (id) => (s.labels[id] ? (isAr ? s.labels[id].ar : s.labels[id].en) : id);
        const money = moneyParts(r.valueLost, isAr);
        const open = (title, id, key) => drawer.show(title, lostLeads(leads.filter(s.filter), range, id, key));
        const bars = (rows, id, label) => (
          <BarList
            items={rows.map((x) => ({ id: x.id, label: x.label, value: x.count, note: `${Math.round((x.count / r.total) * 100)}%` }))}
            max={r.total} ariaLabel={label} onSelect={(it) => open(it.label, id, it.id)}
          />
        );
        const cell = (p, n, id) => (n > 0 ? <button type="button" className="pr-cell" onClick={() => open(`${p.label}: ${id === 'seller' ? L('ضاعوا', 'lost') : L('ضاعوا بعد معاينة', 'lost after a viewing')}`, id, p.id)}>{num(n)}</button> : num(n));
        return (
          <>
            {r.undated > 0 && <p className="pr-note">{L(`${num(r.undated)} عميل مخسور تاريخ خسارته مش متسجّل، فمش محسوب في أي فترة.`, `${num(r.undated)} lost clients have no recorded date, so they count in no period.`)}</p>}
            {r.total === 0 ? (
              <EmptyState title={L('ماضيعناش عملاء في الفترة دي', 'No clients lost in this period')} description={prevRange && r.prevTotal ? L(`الفترة المقارنة كان فيها ${r.prevTotal}.`, `The comparison had ${r.prevTotal}.`) : undefined} />
            ) : (
              <>
                <KpiRow label={L('أرقام الخسارة', 'Loss figures')}>
                  <KpiTile label={L('عملاء ضاعوا', 'Clients lost')} value={r.total} tone="danger" invertDelta delta={r.change ?? undefined} deltaLabel="%" hint={prevRange ? L(`كان ${num(r.prevTotal)}`, `was ${num(r.prevTotal)}`) : undefined} onClick={() => open(L('عملاء ضاعوا', 'Clients lost'), 'all')} />
                  <KpiTile label={L('عمولة ضاعت', 'Commission lost')} value={money.value} unit={money.unit} digits={money.digits} tone="accent" hint={money.exact ? undefined : num(r.valueLost)} onClick={() => open(L('عمولة ضاعت', 'Commission lost'), 'all')} />
                  <KpiTile label={L('ضاعوا بعد معاينة أو أكتر', 'Lost after a viewing')} value={r.close} tone={r.close ? 'warning' : 'neutral'} hint={L('كانوا قريبين: يستاهلوا محاولة تانية', 'Close: worth a second try')} onClick={() => open(L('ضاعوا بعد معاينة أو أكتر', 'Lost after a viewing'), 'close')} />
                  <KpiTile label={L('اتخسروا بعد', 'Lost after')} value={r.daysToLose} unit={L('يوم', 'days')} tone="neutral" hint={L('من وصولهم (متوسط)', 'on average')} onClick={() => open(L('عملاء ضاعوا', 'Clients lost'), 'all')} />
                </KpiRow>

                <div className="pr-block"><h3>{L('ليه ضاعوا؟', 'Why?')}</h3>{bars(r.reasons, 'reason', L('أسباب الخسارة', 'Loss reasons'))}</div>
                <div className="pr-block"><h3>{L('كانوا في أنهي مرحلة؟', 'At which stage?')}</h3>{bars(r.stages.map((x) => ({ ...x, label: stageName(x.id) })), 'stage', L('المرحلة قبل الخسارة', 'Stage before the loss'))}</div>

                <div className="pr-block">
                  <h3>{L('ومين كان معاهم؟', 'With whom?')}</h3>
                  <div className="pr-table-wrap">
                    <table className="pr-table">
                      <thead><tr><th>{L('البياع', 'Seller')}</th><th>{L('ضاعوا', 'Lost')}</th><th>{L('بعد معاينة', 'After viewing')}</th><th>{L('عمولة ضاعت', 'Commission lost')}</th></tr></thead>
                      <tbody>{r.sellers.map((p) => <tr key={p.id}><th scope="row">{p.label}</th><td>{cell(p, p.count, 'seller')}</td><td>{cell(p, p.close, 'sellerClose')}</td><td>{num(p.commission)}</td></tr>)}</tbody>
                    </table>
                  </div>
                </div>

                <div className="pr-block"><h3>{L('وجايين منين؟', 'From which source?')}</h3>{bars(r.sources, 'source', L('مصادر اللي ضاعوا', 'Sources of the lost'))}</div>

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
          </>
        );
      }}</SideReports>
      <ReportListDrawer list={drawer.list} leads={leads} onClose={drawer.close} onOpenLead={onOpenLead} isAr={isAr} />
    </section>
  );
}
