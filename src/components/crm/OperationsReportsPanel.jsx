import { useEffect, useMemo, useState } from 'react';
import { TrendingUp, TrendingDown } from 'lucide-react';
import { portfolioReport, demandsReport, intakeReport } from '../../utils/operationsReport';
import { loadExclusiveMap } from '../../services/propertyPrivate';
import { exclusiveSummary, todayKey } from '../../utils/exclusivity';
import './performance-report.css';

const num = (n) => Number(n || 0).toLocaleString('en-US');
const money = (n) => (n ? `${num(n)} ج` : '—');

/** "was X, ±Y%" under a count that has a comparison */
function Delta({ v, L }) {
  if (v.prev === null) return null;
  const tone = v.change === null ? '' : v.change > 0 ? 'is-good' : v.change < 0 ? 'is-bad' : '';
  return (
    <span className={`pr-card__delta ${tone}`}>
      {v.change > 0 && <TrendingUp size={14} aria-hidden="true" />}{v.change < 0 && <TrendingDown size={14} aria-hidden="true" />}
      {v.change === null ? (v.cur > 0 ? L('جديد', 'new') : '—') : `${v.change > 0 ? '+' : ''}${v.change}%`}
      <small>{L('كان', 'was')} {num(v.prev)}</small>
    </span>
  );
}

function Card({ label, value, children }) {
  return (
    <div className="pr-card">
      <span className="pr-card__label">{label}</span>
      <strong className="pr-card__value">{value}</strong>
      {children || <span className="pr-card__delta">&#8203;</span>}
    </div>
  );
}

function Bars({ rows, total, unit = '' }) {
  return (
    <ul className="pr-funnel">
      {rows.map((r) => (
        <li key={r.id || r.label}>
          <div className="pr-funnel__top"><span>{r.label}</span><b>{num(r.count)}{unit} <small>({total ? Math.round((r.count / total) * 100) : 0}%)</small></b></div>
          <div className="pr-bar" aria-hidden="true"><i style={{ width: `${total ? Math.max(2, Math.round((r.count / total) * 100)) : 0}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

/** The portfolio, buyer demands and the expat / trade-in requests (managers). `part` picks which half to show. */
export default function OperationsReportsPanel({ part = 'portfolio', properties = [], demands = [], intake = [], areaNames = {}, range, prevRange = null, now, lang = 'ar' }) {
  const isAr = lang !== 'en';
  const L = (ar, en) => (isAr ? ar : en);
  const opts = { range, prevRange, now, areaNames };
  const portfolio = useMemo(() => (part === 'portfolio' ? portfolioReport(properties, opts) : null), [part, properties, range, prevRange, now, areaNames]); // eslint-disable-line react-hooks/exhaustive-deps
  const dem = useMemo(() => (part !== 'portfolio' ? demandsReport(demands, opts) : null), [part, demands, range, prevRange, now, areaNames]); // eslint-disable-line react-hooks/exhaustive-deps
  const req = useMemo(() => (part !== 'portfolio' ? intakeReport(intake, opts) : null), [part, intake, range, prevRange, now]); // eslint-disable-line react-hooks/exhaustive-deps

  // Exclusive listings (property_private, staff only): read once, only for the portfolio part
  const [exclusiveMap, setExclusiveMap] = useState(null);
  useEffect(() => {
    if (part !== 'portfolio') return undefined;
    let alive = true;
    loadExclusiveMap().then((m) => { if (alive) setExclusiveMap(m); });
    return () => { alive = false; };
  }, [part]);
  const [exToday] = useState(() => todayKey());
  const ex = useMemo(() => (exclusiveMap ? exclusiveSummary(properties, exclusiveMap, exToday) : null), [properties, exclusiveMap, exToday]);
  const titleOf = (p) => String(p.title_ar || p.title_en || p.id).slice(0, 60);

  if (part === 'portfolio') {
    const live = portfolio.byStatus.published;
    return (
      <section className="pr-panel">
        <div className="pr-cards">
          <Card label={L('إجمالي العقارات', 'All listings')} value={num(portfolio.total)} />
          <Card label={L('منشورة على الموقع', 'Published')} value={num(live)} />
          <Card label={L('تحت التفاوض', 'Under negotiation')} value={num(portfolio.byStatus.under_negotiation)} />
          <Card label={L('اتباعت (الإجمالي)', 'Sold (all time)')} value={num(portfolio.byStatus.sold)} />
          <Card label={L('اتباعت في الفترة', 'Sold in the period')} value={num(portfolio.soldIn.cur)}><Delta v={portfolio.soldIn} L={L} /></Card>
          <Card label={L('اتضافت في الفترة', 'Added in the period')} value={num(portfolio.added.cur)}><Delta v={portfolio.added} L={L} /></Card>
          <Card label={L('ناقصة بيانات', 'Incomplete')} value={num(portfolio.incomplete)} />
        </div>

        {ex && (
          <div className="pr-block">
            <h3>{L('العقارات الحصرية', 'Exclusive listings')} <small>({num(ex.exclusive)} {L('من', 'of')} {num(ex.live)} · {ex.share}%)</small></h3>
            {ex.exclusive === 0 && ex.expired.length === 0 ? (
              <p className="pr-note">{L('لسه مفيش عقار متعلّم حصري. علّم العقار من تعديل الوحدة ← صاحب الوحدة. العقار الحصري ما حدش غيرك يقدر يبيعه، وكل ما نسبته زادت كل ما ثباتك في السوق زاد.', 'No listing is marked exclusive yet. Mark it from edit → who offers it.')}</p>
            ) : (
              <>
                {ex.soon.length > 0 && (
                  <>
                    <p className="pr-note">{L('اتفاقات بتنتهي قريب (جدّد قبل ما تضيع):', 'Ending soon (renew before they lapse):')}</p>
                    <ul className="pr-team">
                      {ex.soon.map((r) => <li key={r.property.id}><span className="pr-team__name">{titleOf(r.property)}</span><span>{r.daysLeft === 0 ? L('بتنتهي النهارده', 'ends today') : L(`باقي ${r.daysLeft} يوم`, `${r.daysLeft}d left`)}</span><span dir="ltr">{r.until}</span></li>)}
                    </ul>
                  </>
                )}
                {ex.expired.length > 0 && (
                  <>
                    <p className="pr-note">{L('انتهت ومتجددتش (العقار ممكن يبقى عند مكتب تاني):', 'Ended and not renewed:')}</p>
                    <ul className="pr-team">
                      {ex.expired.map((r) => <li key={r.property.id}><span className="pr-team__name">{titleOf(r.property)}</span><span>{L(`من ${-r.daysLeft} يوم`, `${-r.daysLeft}d ago`)}</span><span dir="ltr">{r.until}</span></li>)}
                    </ul>
                  </>
                )}
                {ex.open > 0 && <p className="pr-note">{L(`${num(ex.open)} عقار حصري من غير تاريخ انتهاء مكتوب، فمش هتتنبه لانتهائهم. ضيف التاريخ من تعديل الوحدة.`, `${num(ex.open)} exclusive listings have no end date.`)}</p>}
              </>
            )}
          </div>
        )}

        <div className="pr-block">
          <h3>{L('المعروض حسب النوع وسعر المتر', 'Listings by kind and price per m²')}</h3>
          {portfolio.kinds.length === 0 ? <p className="pr-note">{L('مفيش عقارات منشورة بسعر.', 'No priced published listings.')}</p> : (
            <div className="pr-table-wrap">
              <table className="pr-table">
                <thead><tr><th>{L('النوع', 'Kind')}</th><th>{L('العدد', 'Count')}</th><th>{L('سعر المتر (الوسيط)', 'Median per m²')}</th></tr></thead>
                <tbody>{portfolio.kinds.map((k) => <tr key={k.slug}><th scope="row">{k.label}</th><td>{num(k.count)}</td><td>{k.medianPpm ? money(k.medianPpm) : L('عينة صغيرة', 'small sample')}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </div>

        <div className="pr-block">
          <h3>{L('المعروض حسب المنطقة', 'Listings by area')}</h3>
          {portfolio.areas.length ? <Bars rows={portfolio.areas} total={live} /> : <p className="pr-note">—</p>}
        </div>

        <div className="pr-block">
          <h3>{L('محتاج مراجعة', 'Needs attention')}</h3>
          <ul className="pr-findings">
            <li className={portfolio.incomplete ? 'is-warn' : 'is-good'}><span>{portfolio.incomplete
              ? `${portfolio.incomplete} عقار منشور ناقصه بيانات (${portfolio.issues.map((i) => `${i.label} ${i.count}`).join('، ')}) — الموقع بيخبّي الناقص.`
              : 'كل العقارات المنشورة بياناتها كاملة.'}</span></li>
            {portfolio.byStatus.sold > portfolio.soldWithDate && (
              <li className="is-info"><span>{`${portfolio.byStatus.sold - portfolio.soldWithDate} عقار من اللي اتباعوا ملهمش تاريخ بيع (اتباعوا قبل ما نبدأ نسجّله)، فمش داخلين في «اتباعت في الفترة».`}</span></li>
            )}
            <li className={portfolio.stale ? 'is-warn' : 'is-good'}><span>{portfolio.stale
              ? `${portfolio.stale} عقار منشور محدّثش من أكتر من ٦٠ يوم — راجع سعره وإتاحته.`
              : 'مفيش عقار منشور قديم من غير تحديث.'}</span></li>
          </ul>
        </div>
      </section>
    );
  }

  return (
    <section className="pr-panel">
      <div className="pr-cards">
        <Card label={L('طلبات المشترين', 'Buyer demands')} value={num(dem.total)} />
        <Card label={L('جديدة في الفترة', 'New in the period')} value={num(dem.added.cur)}><Delta v={dem.added} L={L} /></Card>
        <Card label={L('مستنية مراجعة', 'Pending review')} value={num(dem.pending)} />
        <Card label={L('ميزانية الطلبات المنشورة', 'Budget of published demands')} value={money(dem.totalBudget)} />
        <Card label={L('وسيط الميزانية', 'Median budget')} value={money(dem.medianBudget)} />
        <Card label={L('منشورة / أرشيف', 'Published / archived')} value={`${num(dem.published)} / ${num(dem.archived)}`} />
      </div>

      <div className="pr-block">
        <h3>{L('المشترين بيدوّروا فين؟', 'Where buyers are looking')}</h3>
        {dem.areas.length ? <Bars rows={dem.areas} total={dem.published} /> : <p className="pr-note">{L('مفيش طلبات منشورة.', 'No published demands.')}</p>}
      </div>

      <div className="pr-block">
        <h3>{L('طلبات المغتربين والتبادل العقاري', 'Expat inspections and trade-ins')}</h3>
        <div className="pr-table-wrap">
          <table className="pr-table">
            <thead><tr><th>{L('الخدمة', 'Service')}</th><th>{L('الإجمالي', 'Total')}</th><th>{L('جديدة في الفترة', 'New in period')}</th><th>{L('مفتوحة', 'Open')}</th><th>{L('أقدم مستني', 'Longest wait')}</th></tr></thead>
            <tbody>
              {[[L('خدمات المغتربين', 'Expat desk'), req.expat], [L('صفقات التبادل', 'Trade-ins'), req.tradeIns]].map(([label, r]) => (
                <tr key={label}>
                  <th scope="row">{label}</th><td>{num(r.total)}</td>
                  <td>{num(r.added.cur)}{r.added.prev !== null ? ` (${L('قبلها', 'before')} ${num(r.added.prev)})` : ''}</td>
                  <td className={r.open ? 'is-bad' : ''}>{num(r.open)}</td><td>{r.oldestWaitDays ? `${num(r.oldestWaitDays)} ${L('يوم', 'd')}` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="pr-note">{L('الأرقام من آخر ٣٠ طلب لكل خدمة.', 'Based on the latest 30 requests of each.')}</p>
      </div>
    </section>
  );
}
