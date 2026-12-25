import { useMemo, useState } from 'react';
import { Users, Clock, Eye, Handshake, Percent, Banknote, AlertTriangle, CheckCircle2, Lightbulb, ChevronLeft, ChevronRight, Building } from 'lucide-react';
import { useTasks } from '../../hooks/useTasks';
import { periodMetrics, compareMetrics, dailySeries, cohortReports, sellerPerformance, insights, coverageNotes, looseTasks, metricLeads, biggestDrop, STAGE_LABELS, STAGE_LABELS_SELLER } from '../../utils/performanceReport';
import { dateText } from '../../utils/reportPeriods';
import { shareText, MIN_RATE_SAMPLE } from '../../utils/replyStats';
import RightNow from './RightNow';
import { isSellerLead } from '../../utils/crmLeadViews';
import { KpiRow, KpiTile, AreaChart, Donut, BarList, Drawer, EmptyState } from '../ui';
import ExecutiveDigestWidget from './ExecutiveDigestWidget';
import './executive-summary.css';

// Points change for a percentage, % change for a count; null when there is nothing to compare with
// (a percentage of nobody is not 0%, so no change either)
const pointsDelta = (v, base) => (v.prev == null || !base.cur || !base.prev ? undefined : v.cur - v.prev);
const pctDelta = (v) => (v.prev == null ? undefined : v.change ?? undefined);

// Always shown as two separate reports — a buyer and an owner go through different stages at a
// different pace, and mixing them hid both (CRM feedback, 2026-12-19; same split as PerformanceReportPanel).
const SIDES = [
  { id: 'buyer', ar: 'عملاء الشراء', en: 'Buyer clients', icon: Users, filter: (l) => !isSellerLead(l), labels: STAGE_LABELS },
  { id: 'seller', ar: 'عروض البيع (الملاك)', en: 'Sell offers (owners)', icon: Building, filter: (l) => isSellerLead(l), labels: STAGE_LABELS_SELLER }
];

/**
 * «الملخص التنفيذي»: the six numbers that matter, what changed and why, how far clients get and where they
 * fall out — always split into buyer clients and owner (seller) offers. Every number opens the clients behind it.
 * Range and comparison come from the hub's controls.
 */
export default function ExecutiveSummaryPanel({ leads = [], properties = [], range, prevRange = null, now, lang = 'ar', onOpenLead, triggerToast }) {
  const isAr = lang !== 'en';
  const L = (ar, en) => (isAr ? ar : en);
  const { tasks } = useTasks();
  const [listOf, setListOf] = useState(null); // { id, title, subset }
  const [sideFilter, setSideFilter] = useState('all'); // 'all' | 'buyer' | 'seller'

  const bySide = useMemo(() => {
    const build = (subset, labels) => {
      const subsetIds = new Set(subset.map((l) => l.id));
      const sideTasks = tasks.filter((t) => t?.leadId && subsetIds.has(t.leadId));
      const cur = periodMetrics(subset, sideTasks, range, now);
      const prev = prevRange ? periodMetrics(subset, sideTasks, prevRange, now) : null;
      const reports = cohortReports(subset, range, now);
      const sellers = sellerPerformance(subset, sideTasks, range, now);
      const trend = dailySeries(subset, range);
      const findings = insights({ metrics: cur, prev, funnel: reports.funnel, sources: reports.sources, sellers, leads: subset, tasks: sideTasks, range, now, stageLabels: labels });
      return {
        v: compareMetrics(cur, prev),
        trend,
        funnel: reports.funnel,
        sources: reports.sources,
        sellers,
        drop: biggestDrop(reports.funnel),
        notes: coverageNotes(cur, isAr),
        liveFindings: findings.filter((f) => f.live),
        periodFindings: findings.filter((f) => !f.live)
      };
    };
    return SIDES.map((side) => {
      const subset = leads.filter(side.filter);
      return { side, subset, data: build(subset, side.labels) };
    });
  }, [leads, tasks, range, prevRange, now, isAr]);
  const loose = useMemo(() => looseTasks(tasks, leads, now), [tasks, leads, now]);

  const open = (subset, id, title) => setListOf({ id, title, subset });
  const list = useMemo(() => (listOf ? metricLeads(listOf.subset, range, listOf.id, now) : []), [listOf, range, now]);
  const vsText = prevRange ? L('عن الفترة المقارنة', 'vs comparison') : undefined;
  const toneIcon = { warn: AlertTriangle, good: CheckCircle2, info: Lightbulb };
  const Go = isAr ? ChevronLeft : ChevronRight;
  const visibleSides = sideFilter === 'all' ? bySide : bySide.filter((x) => x.side.id === sideFilter);

  return (
    <section className="xs" aria-label={L('الملخص التنفيذي', 'Executive summary')}>
      <ExecutiveDigestWidget leads={leads} properties={properties} tasks={tasks} lang={lang} triggerToast={triggerToast} />

      <div className="xs-seg" role="group" aria-label={L('تصفية حسب نوع العميل', 'Filter by side')}>
        {[
          { id: 'all', label: L('الكل (الشراء والبيع)', 'All (Buyers & Sellers)') },
          { id: 'buyer', label: L('عملاء الشراء', 'Buyer clients') },
          { id: 'seller', label: L('عروض البيع (الملاك)', 'Sell offers (owners)') }
        ].map((opt) => (
          <button key={opt.id} type="button" className={sideFilter === opt.id ? 'is-on' : ''} onClick={() => setSideFilter(opt.id)}>
            {opt.label}
          </button>
        ))}
      </div>

      <RightNow findings={visibleSides.map(({ side, data }) => ({ side, list: data.liveFindings }))} loose={loose} isAr={isAr} />

      {visibleSides.map(({ side, subset, data: d }) => {
        const newSeries = d.trend.buckets.map((b) => b.newLeads);
        const closedSeries = d.trend.buckets.map((b) => b.closed);
        const Icon = side.icon;
        return (
          <section key={side.id} className="xs-side" aria-labelledby={`xs-side-${side.id}`}>
            <h2 id={`xs-side-${side.id}`} className="pr-side__title"><Icon size={18} aria-hidden="true" /> {L(side.ar, side.en)}</h2>

            <KpiRow label={L('أهم الأرقام', 'Key figures')}>
              <KpiTile label={L('عملاء جدد', 'New clients')} value={d.v.newLeads.cur} tone="info" icon={<Users size={16} />}
                delta={pctDelta(d.v.newLeads)} deltaLabel="%" hint={vsText} trend={newSeries} onClick={() => open(subset, 'newLeads', L('العملاء الجدد', 'New clients'))} />
              <KpiTile label={L('الرد في الميعاد', 'Replied in time')} value={d.v.judged.cur ? d.v.inTimePct.cur : null} unit="%" emptyText={L('مفيش حد يتحسب', 'Nobody to judge')} tone={d.v.judged.cur < MIN_RATE_SAMPLE ? 'neutral' : d.v.inTimePct.cur >= 80 ? 'success' : d.v.inTimePct.cur >= 60 ? 'warning' : 'danger'} icon={<Clock size={16} />}
                delta={pointsDelta(d.v.inTimePct, d.v.judged)} deltaLabel={L('نقطة', 'pts')} hint={shareText(d.v.inTime.cur, d.v.judged.cur, isAr)} onClick={() => open(subset, 'late', L('اتأخر الرد عليهم أو لسه مستنيين', 'Replied late or still waiting'))} />
              <KpiTile label={L('وصلوا لمعاينة', 'Reached a viewing')} value={d.v.viewings.cur} tone="accent" icon={<Eye size={16} />}
                delta={pctDelta(d.v.viewings)} deltaLabel="%" hint={vsText} onClick={() => open(subset, 'viewings', L('وصلوا لمعاينة', 'Reached a viewing'))} />
              <KpiTile label={L('صفقات اتقفلت', 'Deals closed')} value={d.v.closed.cur} tone="success" icon={<Handshake size={16} />}
                delta={pctDelta(d.v.closed)} deltaLabel="%" hint={vsText} trend={closedSeries} onClick={() => open(subset, 'closed', L('الصفقات المقفولة', 'Closed deals'))} />
              <KpiTile label={L('نسبة التحويل', 'Conversion')} value={d.v.newLeads.cur ? d.v.conversionPct.cur : null} unit="%" tone="primary" icon={<Percent size={16} />}
                delta={pointsDelta(d.v.conversionPct, d.v.newLeads)} deltaLabel={L('نقطة', 'pts')} hint={`${shareText(d.v.converted.cur, d.v.newLeads.cur, isAr)} ${L('من عملاء الفترة اتقفلوا', 'of the period closed')}`} onClick={() => open(subset, 'converted', L('عملاء الفترة اللي اتقفلوا', 'Clients of the period who closed'))} />
              <KpiTile
                label={L('العمولة', 'Commission')}
                value={d.v.commission.cur > 0 ? (d.v.commission.cur >= 1000 ? d.v.commission.cur / 1000 : d.v.commission.cur) : null}
                digits={d.v.commission.cur >= 1000 && d.v.commission.cur < 10000 ? 1 : 0}
                unit={d.v.commission.cur >= 1000 ? L('ألف ج.م', 'K EGP') : L('ج.م', 'EGP')}
                emptyText={L('لسه مفيش', 'None yet')}
                tone="warning"
                icon={<Banknote size={16} />}
                delta={pctDelta(d.v.commission)}
                deltaLabel="%"
              />
            </KpiRow>

            {d.notes.map((t) => <p key={t} className="xs-note">{t}</p>)}

            {d.periodFindings.length > 0 && (
              <section className="xs-card" aria-labelledby={`xs-why-${side.id}`}>
                <h2 id={`xs-why-${side.id}`} className="xs-h">{L('إيه اللي اتغيّر وتعمل إيه', 'What changed and what to do')}</h2>
                <ul className="xs-findings">
                  {d.periodFindings.slice(0, 4).map((f) => {
                    const FIcon = toneIcon[f.tone];
                    return <li key={f.text} className={`is-${f.tone}`}><FIcon size={16} aria-hidden="true" /><span>{f.text}</span></li>;
                  })}
                </ul>
              </section>
            )}

            <div className="xs-grid">
              <section className="xs-card" aria-labelledby={`xs-trend-${side.id}`}>
                <h2 id={`xs-trend-${side.id}`} className="xs-h">{L('العملاء الجدد والصفقات', 'New clients and deals')}{d.trend.step === 7 && <small>{L(' (كل نقطة أسبوع)', ' (weekly)')}</small>}</h2>
                {newSeries.some(Boolean) || closedSeries.some(Boolean) ? (
                  <AreaChart
                    series={[{ id: 'n', label: L('عملاء جدد', 'New clients'), values: newSeries, tone: 'info' }, { id: 'c', label: L('صفقات', 'Deals'), values: closedSeries, tone: 'success' }]}
                    labels={d.trend.buckets.map((b) => dateText(b.day))}
                    ariaLabel={L('العملاء الجدد والصفقات المقفولة على الفترة', 'New clients and closed deals over the period')}
                    smooth
                  />
                ) : <EmptyState title={L('مفيش حركة في الفترة دي', 'No activity in this period')} />}
              </section>

              <section className="xs-card" aria-labelledby={`xs-funnel-${side.id}`}>
                <h2 id={`xs-funnel-${side.id}`} className="xs-h">{L('العميل بيوصل لحد فين؟', 'How far clients get')}<small> · {d.funnel.total} {L('عميل', 'clients')}</small></h2>
                {d.funnel.total === 0 ? <EmptyState title={L('مفيش عملاء جدد في الفترة', 'No new clients in this period')} /> : (
                  <>
                    <ol className="xs-funnel">
                      {d.funnel.rows.filter((r) => r.id !== 'closing').map((r) => (
                        <li key={r.id} className={d.drop?.id === r.id ? 'is-drop' : ''}>
                          <span className="xs-funnel__label">{isAr ? side.labels[r.id].ar : side.labels[r.id].en}</span>
                          <span className="xs-funnel__bar" aria-hidden="true"><i style={{ inlineSize: `${Math.max(r.ofAll, r.reached ? 3 : 0)}%` }} /></span>
                          <b className="xs-funnel__num">{r.reached}<small> · {r.ofAll}%</small></b>
                        </li>
                      ))}
                    </ol>
                    {d.drop && d.drop.ofPrevious < 60 && (
                      <p className="xs-drop"><AlertTriangle size={14} aria-hidden="true" />
                        {L(`أكبر تسرّب: ${d.drop.lostHere} عميل وقفوا قبل «${side.labels[d.drop.id].ar}» (${d.drop.ofPrevious}% بس كمّلوا).`, `Biggest drop: ${d.drop.lostHere} stopped before ${side.labels[d.drop.id].en} (${d.drop.ofPrevious}% went on).`)}
                      </p>
                    )}
                  </>
                )}
              </section>
            </div>

            <div className="xs-grid xs-grid--even">
              <section className="xs-card" aria-labelledby={`xs-sources-${side.id}`}>
                <h2 id={`xs-sources-${side.id}`} className="xs-h">{L('مصادر العملاء', 'Lead sources')}</h2>
                {d.sources.length === 0 ? <EmptyState title={L('مفيش بيانات مصادر في الفترة دي', 'No source data in this period')} /> : (
                  <Donut
                    items={d.sources.slice(0, 5).map((s) => ({
                      id: s.id,
                      label: s.label,
                      value: s.leads,
                      pct: d.funnel.total > 0 ? Math.round((s.leads / d.funnel.total) * 100) : 0
                    }))}
                    centerLabel={L('عميل', 'leads')}
                    ariaLabel={L('توزيع مصادر العملاء', 'Lead sources breakdown')}
                  />
                )}
              </section>

              <section className="xs-card" aria-labelledby={`xs-team-${side.id}`}>
                <h2 id={`xs-team-${side.id}`} className="xs-h">{L('أداء الفريق', 'Team performance')}</h2>
                {d.sellers.filter((s) => s.leads > 0 || s.closed > 0).length === 0 ? <EmptyState title={L('مفيش نشاط فريق في الفترة دي', 'No team activity in this period')} /> : (
                  <BarList
                    items={d.sellers.filter((s) => s.leads > 0 || s.closed > 0).slice(0, 5).map((s) => ({
                      id: s.key,
                      label: s.name || L('غير معيّن', 'Unassigned'),
                      value: s.leads,
                      note: s.closed > 0
                        ? L(`${s.closed} إغلاق · ${s.visits} معاينة`, `${s.closed} closed · ${s.visits} visits`)
                        : L(`${s.visits} معاينة`, `${s.visits} visits`),
                      tone: s.closed > 0 ? 'success' : 'info'
                    }))}
                    ariaLabel={L('أداء أعضاء الفريق حسب العملاء والإغلاق', 'Team performance by leads and deals closed')}
                  />
                )}
              </section>
            </div>
          </section>
        );
      })}

      <Drawer open={Boolean(listOf)} onClose={() => setListOf(null)} title={listOf?.title || ''} description={L(`${list.length} عميل`, `${list.length} clients`)} closeLabel={L('إغلاق', 'Close')}>
        {list.length === 0 ? <EmptyState title={L('مفيش عملاء هنا', 'No clients here')} /> : (
          <ul className="xs-list">
            {list.slice(0, 200).map((l) => (
              <li key={l.id}>
                <button type="button" onClick={() => { setListOf(null); onOpenLead?.(l); }}>
                  <span><b>{l.name || L('عميل بدون اسم', 'Unnamed')}</b><small>{l.ownerName || l.claimedBy || L('من غير مسؤول', 'Unassigned')}</small></span>
                  <Go size={16} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Drawer>
    </section>
  );
}
