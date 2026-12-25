import { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Wallet, Users, Target, Handshake, Megaphone } from 'lucide-react';
import { useReportList } from '../../hooks/useReportList';
import { marketingMonthly, monthlyLeads } from '../../utils/marketingMonthly';
import { loadMonthlySpend, saveMonthlySpend, pullMetaMonthly } from '../../firebaseLazy';
import ReportListDrawer from './ReportListDrawer';
import ReportNumber from './ReportNumber';
import { Button, KpiRow, KpiTile, ColumnChart, AreaChart, BarList, Donut, Badge } from '../ui';
import './report-dash.css';

const num = (n) => Number(n || 0).toLocaleString('en-US');
const money = (n) => (n ? num(n) : '—');
const short = (n) => (n >= 1000 ? `${Math.round(n / 100) / 10}K` : num(n));
const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const monthName = (key, isAr, withYear = true) => {
  const [y, m] = key.split('-').map(Number);
  return isAr ? `${MONTHS_AR[m - 1]}${withYear ? ` ${y}` : ''}` : key;
};

/**
 * «التسويق بالشهر»: per month, what marketing cost (Facebook pulled from the ad account + every other channel typed
 * in) against the clients who arrived that month and how far they got. Managers pull and edit the spend.
 */
export default function MarketingMonthlyPanel({ leads = [], lang = 'ar', canManage = false, onOpenLead, triggerToast, initialSpend = null }) {
  const isAr = lang !== 'en';
  const L = (ar, en) => (isAr ? ar : en);
  const drawer = useReportList();
  const [now] = useState(() => Date.now());
  const [spend, setSpend] = useState(initialSpend); // null: not read (yet, or not allowed)
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [drafts, setDrafts] = useState({});

  useEffect(() => {
    let alive = true;
    loadMonthlySpend().then((m) => { if (alive) setSpend(m); }).catch(() => {}).finally(() => { if (alive) setLoaded(true); });
    return () => { alive = false; };
  }, []);

  const r = useMemo(() => marketingMonthly(leads, spend || {}, { now }), [leads, spend, now]);

  const save = async (next) => {
    const prev = spend;
    setSpend(next);
    const ok = await saveMonthlySpend(next);
    if (!ok) {
      setSpend(prev);
      triggerToast?.(L('ما اتحفظش، جرّب تاني', 'Not saved'), 'error');
    }
    return ok;
  };

  const pull = async () => {
    setBusy(true);
    const res = await pullMetaMonthly(12);
    setBusy(false);
    if (!res?.ok) {
      const why = {
        'not-configured': L('السحب من فيسبوك مش متفعّل: محتاج META_ADS_TOKEN و META_AD_ACCOUNT_ID في Vercel.', 'Not set up in Vercel.'),
        'bad-token': L('توكن ميتا مرفوض أو منتهي.', 'Meta rejected the token.'),
        forbidden: L('السحب للمديرين بس.', 'Managers only.'),
        'no-api': L('السحب شغال على الموقع الحقيقي بس.', 'Live site only.'),
      }[res?.error] || L('ميتا ما ردّتش، جرّب تاني.', 'Meta did not answer.');
      triggerToast?.(why, 'error');
      return;
    }
    if (res.currency && res.currency !== 'EGP') triggerToast?.(L(`عملة الحساب الإعلاني ${res.currency} مش جنيه: الأرقام هتتحفظ زي ما هي.`, `Account currency is ${res.currency}.`), 'info');
    const next = { ...(spend || {}) };
    for (const [m, v] of Object.entries(res.months || {})) next[m] = { ...(next[m] || {}), meta: v };
    if (await save(next)) triggerToast?.(L('اتسحب صرف فيسبوك بالشهر', 'Monthly Facebook spend pulled'), 'success');
  };

  const commitOther = async (month) => {
    const raw = drafts[month];
    if (raw === undefined) return;
    const value = Math.max(0, Math.round(Number(String(raw).replace(/[^\d.]/g, '')) || 0));
    setDrafts((d) => { const { [month]: _drop, ...rest } = d; return rest; });
    if (value === (spend?.[month]?.other || 0)) return;
    await save({ ...(spend || {}), [month]: { ...(spend?.[month] || {}), other: value } });
  };

  const t = r.totals;
  const oldestFirst = [...r.rows].reverse();
  const labels = oldestFirst.map((m) => monthName(m.month, isAr, false));
  const trend = (k) => oldestFirst.map((m) => m[k]);
  const thisMonth = r.rows[0];
  const behind = (id, opts) => monthlyLeads(leads, id, { ...opts, now });
  const NAMES = { leads: L('عملاء جداد', 'New clients'), ads: L('من الإعلانات', 'From ads'), qualified: L('مؤهلين', 'Qualified'), visits: L('معاينات', 'Viewings'), deals: L('صفقات', 'Deals'), owners: L('ملاك', 'Owners'), buyers: L('مشترين', 'Buyers') };
  const six = L('آخر 6 شهور', '6 months');
  const cell = (row, id) => {
    const when = row.month ? monthName(row.month, isAr) : six;
    return <ReportNumber n={row[id]} label={`${NAMES[id]} ${when}`} onOpen={() => drawer.show(`${NAMES[id]} · ${when}`, behind(id, { month: row.month }))} />;
  };
  const openAds = (id) => drawer.show(`${NAMES[id]} · ${L('من الإعلانات', 'from ads')}`, behind(id, { ads: true }));
  const openMonth = (i) => {
    const month = oldestFirst[i].month;
    drawer.showGroups(monthName(month, isAr), ['leads', 'qualified', 'visits'].map((id) => ({ title: NAMES[id], leads: behind(id, { month }) })));
  };
  const tip = { closeLabel: L('إغلاق', 'Close'), infoLabel: L('إزاي بيتحسب؟', 'How is it counted?') };

  return (
    <div className="rd">
      <KpiRow label={L('أرقام التسويق', 'Marketing figures')}>
        <KpiTile label={L('الصرف (آخر 6 شهور)', 'Spend (6 months)')} value={t.spend || null} unit={L('ج', 'EGP')} icon={<Wallet size={18} />} tone="accent" trend={trend('spend')} hint={L(`الشهر ده ${money(thisMonth.spend)}`, `this month ${money(thisMonth.spend)}`)} emptyText={L('مش متسجّل', 'not entered')} />
        <KpiTile label={L('عملاء من الإعلانات', 'Clients from ads')} value={t.ads} icon={<Users size={18} />} tone="info" trend={trend('ads')} hint={L(`ملاك ${num(t.adOwners)} · مشترين ${num(t.adBuyers)}`, `owners ${t.adOwners} · buyers ${t.adBuyers}`)} onClick={() => openAds('ads')} />
        <KpiTile label={L('تكلفة العميل المؤهل', 'Cost per qualified')} value={t.costPerQualified || null} unit={L('ج', 'EGP')} icon={<Target size={18} />} tone="success" trend={trend('costPerQualified')} hint={L(`العميل ${money(t.costPerLead)} · المعاينة ${money(t.costPerVisit)}`, `lead ${money(t.costPerLead)}`)} emptyText="—"
          {...tip} info={L('صرف آخر 6 شهور على عدد عملاء الإعلانات اللي اتكلمنا معاهم أو أكتر. بيفتح العملاء المؤهلين دول.', 'Spend of the last 6 months over the ad clients who were at least contacted. Opens those clients.')} onClick={() => openAds('qualified')} />
        <KpiTile label={L('تكلفة الصفقة', 'Cost per deal')} value={t.costPerDeal || null} unit={L('ج', 'EGP')} icon={<Handshake size={18} />} tone="warning" hint={L(`${num(t.adDeals)} صفقة من الإعلانات`, `${t.adDeals} deals from ads`)} emptyText="—"
          {...tip} info={L('صرف آخر 6 شهور على صفقات عملاء الإعلانات. بيفتح الصفقات دي.', 'Spend of the last 6 months over the deals from ad clients. Opens those deals.')} onClick={() => openAds('deals')} />
      </KpiRow>

      <div className="rd-grid">
        <section className="rd-card" aria-labelledby="mk-spend">
          <div className="rd-card__head">
            <div>
              <h3 id="mk-spend" className="rd-card__title">{L('الصرف بالشهر', 'Spend by month')}</h3>
              <p className="rd-card__sub">{L('فيسبوك (من الحساب الإعلاني) والقنوات التانية', 'Facebook and other channels')}</p>
            </div>
            {canManage && (
              <Button variant="secondary" size="sm" icon={<RefreshCw size={14} aria-hidden="true" />} onClick={pull} disabled={busy}>{busy ? L('بيسحب…', 'Pulling…') : L('اسحب صرف فيسبوك', 'Pull Facebook spend')}</Button>
            )}
          </div>
          <ColumnChart labels={labels} valueText={short} ariaLabel={L('الصرف بالشهر', 'Spend by month')} series={[
            { id: 'meta', label: L('فيسبوك', 'Facebook'), values: trend('meta'), tone: 'info' },
            { id: 'other', label: L('قنوات تانية', 'Other'), values: trend('other'), tone: 'accent' },
          ]} />
        </section>

        <section className="rd-card" aria-labelledby="mk-funnel">
          <div>
            <h3 id="mk-funnel" className="rd-card__title">{L('عملاء الإعلانات وصلوا لحد فين', 'How far ad clients got')}</h3>
            <p className="rd-card__sub">{L('آخر 6 شهور، وكل خطوة بتكلفتها', 'Last 6 months, with the cost of each step')}</p>
          </div>
          <BarList ariaLabel={L('قمع عملاء الإعلانات', 'Ad clients funnel')} onSelect={(it) => openAds(it.id)} items={[
            { id: 'ads', label: L('عملاء من الإعلانات', 'From ads'), value: t.ads, note: t.costPerLead ? `${num(t.costPerLead)} ج` : '', tone: 'info' },
            { id: 'qualified', label: L('مؤهلين', 'Qualified'), value: t.adQualified, note: t.costPerQualified ? `${num(t.costPerQualified)} ج` : '', tone: 'accent' },
            { id: 'visits', label: L('معاينات', 'Viewings'), value: t.adVisits, note: t.costPerVisit ? `${num(t.costPerVisit)} ج` : '', tone: 'success' },
            { id: 'deals', label: L('صفقات', 'Deals'), value: t.adDeals, note: t.costPerDeal ? `${num(t.costPerDeal)} ج` : '', tone: 'warning' },
          ]} />
          {t.adOwners + t.adBuyers > 0 && (
            <Donut size={112} centerLabel={L('من الإعلانات', 'from ads')} ariaLabel={L('ملاك ومشترين من الإعلانات', 'Owners and buyers from ads')}
              items={[{ id: 'b', label: L('مشترين', 'Buyers'), value: t.adBuyers }, { id: 'o', label: L('ملاك', 'Owners'), value: t.adOwners }]} />
          )}
        </section>
      </div>

      <section className="rd-card" aria-labelledby="mk-clients">
        <div>
          <h3 id="mk-clients" className="rd-card__title"><Megaphone size={18} aria-hidden="true" /> {L('العملاء الجداد بالشهر وجودتهم', 'New clients by month')}</h3>
          <p className="rd-card__sub">{L('كل العملاء (إعلانات وغيرها)، متابَعين لحد النهارده', 'All clients, followed to today')}</p>
        </div>
        <AreaChart smooth labels={labels} onSelect={openMonth} hint={L('دوس على شهر يفتح عملاءه', 'Press a month to open its clients')} ariaLabel={L('العملاء الجداد والمؤهلين والمعاينات بالشهر', 'New, qualified and viewings by month')} series={[
          { id: 'leads', label: L('عملاء جداد', 'New clients'), values: trend('leads'), tone: 'info' },
          { id: 'q', label: L('مؤهلين', 'Qualified'), values: trend('qualified'), tone: 'accent' },
          { id: 'v', label: L('معاينات', 'Viewings'), values: trend('visits'), tone: 'success' },
        ]} />
      </section>

      <section className="rd-card" aria-labelledby="mk-table">
        <div>
          <h3 id="mk-table" className="rd-card__title">{L('التفاصيل شهر بشهر', 'Month by month')}</h3>
          <p className="rd-card__sub">{canManage && spend !== null ? L('اكتب صرف القنوات التانية (جوجل، بوابات، مطبوعات) في خانة الشهر', 'Type other channels’ spend per month') : L('التكلفة = الصرف ÷ عملاء الإعلانات', 'Cost = spend ÷ clients from ads')}</p>
        </div>
        <div className="rd-table-wrap">
          <table className="rd-table">
            <thead><tr>
              <th>{L('الشهر', 'Month')}</th><th>{L('فيسبوك', 'Facebook')}</th><th>{L('قنوات تانية', 'Other')}</th><th>{L('عملاء جداد', 'New')}</th><th>{L('إعلانات', 'Ads')}</th>
              <th>{L('مؤهلين', 'Qualified')}</th><th>{L('معاينات', 'Viewings')}</th><th>{L('صفقات', 'Deals')}</th><th>{L('تكلفة المؤهل', 'Per qualified')}</th><th>{L('تكلفة الصفقة', 'Per deal')}</th>
            </tr></thead>
            <tbody>
              {r.rows.map((m) => (
                <tr key={m.month}>
                  <th scope="row">{monthName(m.month, isAr)}</th>
                  <td>{money(m.meta)}</td>
                  <td>
                    {canManage && spend !== null ? (
                      <input className="ui-input rd-input" inputMode="numeric" aria-label={L(`صرف القنوات التانية ${monthName(m.month, true)}`, `Other spend ${m.month}`)}
                        value={drafts[m.month] ?? (m.other || '')} placeholder="0"
                        onChange={(e) => setDrafts((d) => ({ ...d, [m.month]: e.target.value }))}
                        onBlur={() => commitOther(m.month)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                    ) : money(m.other)}
                  </td>
                  <td>{cell(m, 'leads')} <small>({L('ملاك', 'o')} {cell(m, 'owners')} · {L('مشترين', 'b')} {cell(m, 'buyers')})</small></td>
                  <td>{cell(m, 'ads')}</td>
                  <td>{cell(m, 'qualified')} <Badge tone={m.qualifiedPct >= 40 ? 'success' : m.qualifiedPct >= 25 ? 'warning' : 'neutral'}>{m.qualifiedPct}%</Badge></td>
                  <td>{cell(m, 'visits')} <small>({m.visitPct}%)</small></td>
                  <td>{cell(m, 'deals')}</td>
                  <td>{money(m.costPerQualified)}</td>
                  <td>{money(m.costPerDeal)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr>
              <th scope="row">{L('الإجمالي', 'Total')}</th><td>{money(t.meta)}</td><td>{money(t.other)}</td><td>{cell(t, 'leads')}</td><td>{cell(t, 'ads')}</td>
              <td>{cell(t, 'qualified')} <small>({t.qualifiedPct}%)</small></td><td>{cell(t, 'visits')}</td><td>{cell(t, 'deals')}</td><td>{money(t.costPerQualified)}</td><td>{money(t.costPerDeal)}</td>
            </tr></tfoot>
          </table>
        </div>
        <p className="rd-note">
          {L('العملاء محسوبين بشهر وصولهم ومتابَعين لحد النهارده (عميل وصل في أكتوبر واتقفل في نوفمبر بيتحسب صفقة لأكتوبر). التكلفة على عملاء الإعلانات بس، لأن اللي جم من غير إعلان ما كلّفوش.', 'Clients count in the month they arrived. Costs are over clients from ads.')}
          {loaded && spend === null && ` ${L('تعذّر تحميل بيانات الصرف (تحقق من الاتصال أو الصلاحية).', 'Could not load spend data (check connection or permissions).')}`}
        </p>
      </section>
      <ReportListDrawer list={drawer.list} leads={leads} onClose={drawer.close} onOpenLead={onOpenLead} isAr={isAr} />
    </div>
  );
}
