import { useEffect, useMemo, useState, useCallback } from 'react';
import { Activity, RefreshCw } from 'lucide-react';
import { getAreas } from '../../utils/areasData';
import { PROPERTY_TYPES } from '../../data/propertiesData';
import { recordTimeLabel } from '../../utils/relativeTime';
import { leadCreatedMs } from '../../utils/crmLeadViews';
import {
  sumDays, kpis, funnel, demand, periodDelta, topEntries, visitorInterests, formatSeconds, bandLabel, sourceLabel,
  uniqueVisitors, cairoDayStart, sourceRows,
} from '../../utils/analyticsSummary';
import { resolveRange, comparisonRange, isRolling, dayOf, addDays, eachDay } from '../../utils/reportPeriods';
import { loadAnalyticsDays, loadTopAnalyticsProperties, loadHotVisitors, loadRecentSessions, countVisitorsSince, findVisitorLead } from '../../firebaseLazy';
import { Section, Kpi, BarList, DayColumns, LevelBadge } from './analytics/AnalyticsBits';
import { card } from './analytics/analyticsStyles';
import { isInternalBrowser, setInternalBrowser } from '../../utils/analytics';
import ReportControls from './ReportControls';
import './performance-report.css';

const DEVICE_LABELS = { mobile: ['موبايل', 'Mobile'], tablet: ['تابلت', 'Tablet'], desktop: ['كمبيوتر', 'Desktop'] };
const WHATSAPP_LEAD_SOURCES = ['whatsapp', 'whatsapp_site'];

/**
 * Visitor analytics from the server (/api/track → Firestore): every visitor on every device.
 * Each browser has a random id and no name; one that keeps no storage is counted without a profile.
 */
export default function VisitorIntelligencePanel({ properties = [], leads = [], onOpenLead, lang = 'ar' }) {
  const isAr = lang === 'ar';
  const [anchorNow] = useState(() => Date.now());
  const [preset, setPreset] = useState('30');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [mode, setMode] = useState('previous');
  const range = useMemo(() => resolveRange(preset, anchorNow, custom), [preset, anchorNow, custom]);
  const prevRange = useMemo(() => comparisonRange(range, mode, { rolling: isRolling(preset) }), [range, mode, preset]);
  const ctl = { preset, setPreset, custom, setCustom, mode, setMode };
  const [state, setState] = useState({ loading: true, error: null, days: [], prevDays: [], props: [], visitors: [], sessions: [], people: null });
  const [refreshTick, setRefreshTick] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [internalOn, setInternalOn] = useState(isInternalBrowser);

  const load = useCallback(async (r, pr) => {
    setState((s) => ({ ...s, loading: true, error: null }));
    const [d, p, v, s, pd, people] = await Promise.all([
      loadAnalyticsDays(r.from, addDays(r.to, 1)), loadTopAnalyticsProperties(15), loadHotVisitors(20), loadRecentSessions(40),
      pr ? loadAnalyticsDays(pr.from, addDays(pr.to, 1)) : Promise.resolve({ ok: true, data: [] }),
      // Counted from the visitors themselves, which works only up to now (a profile keeps its last visit)
      r.to === dayOf(Date.now()) ? countVisitorsSince(cairoDayStart(r.from)) : Promise.resolve({ data: null }),
    ]);
    const failed = [d, p, v, s].find((r2) => !r2.ok);
    setState({ loading: false, error: failed ? failed.reason : null, days: d.data, prevDays: pd.ok ? pd.data : [], props: p.data, visitors: v.data, sessions: s.data, people: people.data });
    setNow(Date.now());
  }, []);

  useEffect(() => {
    // Loading is async; state is only set once the reads resolve
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load(range, prevRange);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tracked by their primitive from/to, not the object identity
  }, [load, range.from, range.to, prevRange?.from, prevRange?.to, refreshTick]);

  const areaName = useMemo(() => {
    const areas = getAreas();
    return (id) => {
      const a = areas.find((x) => x.id === id);
      return a ? (isAr ? a.name_ar : (a.name_en || a.name_ar)) : id;
    };
  }, [isAr]);
  const typeName = (id) => {
    const t = PROPERTY_TYPES.find((x) => x.id === id);
    return t ? (isAr ? t.name_ar : t.name_en) : id;
  };
  const propertyById = useMemo(() => new Map(properties.map((p) => [String(p.id), p])), [properties]);
  const propertyName = (id) => {
    const p = propertyById.get(String(id));
    return (p && (isAr ? p.title_ar || p.title_en : p.title_en || p.title_ar)) || id;
  };
  // A visitor's client: by the visitor id kept on the client, or by the client's own id
  const leadOf = useMemo(() => {
    const byVisitor = new Map(leads.filter((l) => l.analyticsVisitorId && !l.isArchived).map((l) => [l.analyticsVisitorId, l]));
    const byId = new Map(leads.map((l) => [String(l.id), l]));
    return (v) => byVisitor.get(v.id) || (v.leadId && byId.get(String(v.leadId))) || null;
  }, [leads]);
  const [finding, setFinding] = useState({ id: '', missing: [] });
  // Not among the clients on screen (an older one, or joined to another file): looked up when asked for
  const openVisitor = async (v) => {
    setFinding((f) => ({ ...f, id: v.id }));
    const res = await findVisitorLead(v.id);
    setFinding((f) => ({ id: '', missing: res.data ? f.missing : [...f.missing, v.id] }));
    if (res.data) onOpenLead?.(res.data);
  };

  const { totals, byDay } = useMemo(() => sumDays(state.days), [state.days]);
  const { totals: prevTotals, byDay: prevByDay } = useMemo(() => sumDays(state.prevDays), [state.prevDays]);
  const k = kpis(totals, state.people ?? uniqueVisitors(byDay, range.from, range.to));
  const kPrev = kpis(prevTotals, prevRange ? uniqueVisitors(prevByDay, prevRange.from, prevRange.to) : null);
  const hasBaseline = !state.loading && !state.error && state.prevDays.length > 0;
  const delta = (metric) => (hasBaseline ? periodDelta(k[metric], kPrev[metric]) : undefined);
  const steps = funnel(totals);
  const want = demand(totals);
  // One bar a day for up to ~2 months; a week per bar for a longer range, so the chart stays readable
  const series = useMemo(() => {
    const days = eachDay(range.from, range.to);
    const step = days.length > 62 ? 7 : 1;
    const out = [];
    for (let i = 0; i < days.length; i += step) {
      const slice = days.slice(i, i + step);
      out.push({
        day: slice[0],
        value: slice.reduce((s, d) => s + (byDay[d]?.sessions || 0), 0),
        mark: slice.reduce((s, d) => s + (byDay[d]?.leads || 0), 0),
      });
    }
    return out;
  }, [range.from, range.to, byDay]);
  const activeNow = state.sessions.filter((s) => now - (s.lastSeenAt?.toMillis?.() || 0) < 5 * 60 * 1000).length;
  const n = (v) => Number(v || 0).toLocaleString('en-US');
  const noData = isAr ? 'لسه مفيش بيانات' : 'No data yet';

  // New clients whose first message came to the WhatsApp number itself (the webhook, not the tap)
  const whatsappClients = useMemo(() => leads.filter((l) => {
    if (!WHATSAPP_LEAD_SOURCES.includes(l.source)) return false;
    const ms = leadCreatedMs(l);
    const d = ms && dayOf(ms);
    return d && d >= range.from && d <= range.to;
  }).length, [leads, range.from, range.to]);
  // The screen holds the newest clients only: when the oldest of them is newer than the range, there may be more
  const oldestLead = useMemo(() => Math.min(...leads.map((l) => leadCreatedMs(l) || Infinity)), [leads]);
  const whatsappAtLeast = leads.length >= 150 && dayOf(oldestLead) > range.from;

  const errorText = {
    denied: isAr ? 'التحليلات متاحة للمدير العام ومديري المبيعات بس.' : 'Analytics are available to admins and sales managers only.',
    'not-configured': isAr ? 'Firebase مش متوصل.' : 'Firebase is not connected.',
    error: isAr ? 'تعذّر تحميل التحليلات. جرّب تحديث.' : 'Could not load analytics. Try refreshing.',
  }[state.error];

  return (
    <div className="visitor-intelligence-panel animate-fadeIn" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ ...card, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: 'var(--crm-info-soft)', color: 'var(--crm-info)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Activity size={22} />
          </div>
          <div>
            <h2 style={{ margin: 0, fontSize: 'var(--crm-text-lg)' }}>{isAr ? 'تحليلات الزوار وتوجهات العملاء' : 'Visitor analytics & buyer intent'}</h2>
            <p style={{ margin: '3px 0 0', fontSize: 'var(--crm-text-sm)', color: 'var(--crm-muted)' }}>
              {isAr ? `بيانات حقيقية من كل الأجهزة • ${activeNow} زائر نشط دلوقتي` : `Real data from every device • ${activeNow} active now`}
            </p>
          </div>
        </div>
        <button
          type="button" className="btn btn-sm btn-outline" onClick={() => setRefreshTick((t) => t + 1)} disabled={state.loading}
          aria-label={isAr ? 'تحديث' : 'Refresh'}
          title={isAr ? 'تحديث البيانات' : 'Refresh data'}
        >
          <RefreshCw size={14} />
        </button>
      </div>

      <ReportControls ctl={ctl} range={range} prevRange={prevRange} now={anchorNow} isAr={isAr} />

      {errorText && <div style={{ ...card, color: 'var(--crm-danger)', background: 'var(--crm-danger-soft)' }}>{errorText}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '12px' }}>
        <Kpi isAr={isAr} delta={k.visitorsExact && kPrev.visitorsExact ? delta('visitors') : undefined}
          label={k.visitorsExact ? (isAr ? 'الزوار' : 'Visitors') : (isAr ? 'زوار كل يوم مجموعين' : "Each day's visitors, added up")} value={n(k.visitors)}
          sub={k.visitorsExact
            ? (isAr ? `أشخاص مختلفين • ${n(k.newVisitors)} جديد` : `different people • ${n(k.newVisitors)} new`)
            : (isAr ? 'الشخص بيتعد مرة في كل يوم دخل فيه' : 'one person counts once per day')} />
        <Kpi isAr={isAr} delta={delta('sessions')} label={isAr ? 'الزيارات' : 'Visits'} value={n(k.sessions)} sub={isAr ? `${n(k.pageViews)} صفحة` : `${n(k.pageViews)} pages`} />
        <Kpi isAr={isAr} label={isAr ? 'مشاهدات العقارات' : 'Listing views'} value={n(k.propertyViews)} sub={isAr ? `متوسط القراءة ${formatSeconds(k.avgReadSeconds, isAr)}` : `avg read ${formatSeconds(k.avgReadSeconds, isAr)}`} />
        <Kpi isAr={isAr} tone="positive" delta={delta('contacts')} label={isAr ? 'ضغطات التواصل' : 'Contact taps'}
          value={n(k.contacts)}
          sub={isAr
            ? `واتساب ${n(k.whatsapp)} • اتصال ${n(k.calls)} • ${whatsappAtLeast ? `${n(whatsappClients)}+` : n(whatsappClients)} عميل جديد كتب لنا على واتساب`
            : `WhatsApp ${n(k.whatsapp)} • Calls ${n(k.calls)} • ${whatsappAtLeast ? `${n(whatsappClients)}+` : n(whatsappClients)} new clients wrote on WhatsApp`} />
        <Kpi isAr={isAr} tone="positive" delta={delta('leads')} label={isAr ? 'طلبات مسجلة' : 'Requests'} value={n(k.leads)}
          sub={[
            isAr ? `${k.conversionRate}% من الزيارات` : `${k.conversionRate}% of visits`,
            k.conversionRatePerVisitor !== null && (isAr ? `${k.conversionRatePerVisitor}% من الزوار` : `${k.conversionRatePerVisitor}% of visitors`),
            k.repeatLeads > 0 && (isAr ? `${n(k.repeatLeads)} طلب مكرر لوحدهم` : `${n(k.repeatLeads)} repeats apart`),
            k.accounts > 0 && (isAr ? `${n(k.accounts)} فتحوا حساب` : `${n(k.accounts)} opened an account`)
          ].filter(Boolean).join(' • ')} />
        <Kpi isAr={isAr} label={isAr ? 'صفحات لكل زيارة' : 'Pages per visit'} value={k.pagesPerVisit.toLocaleString('en-US')} sub={isAr ? `بدأوا نموذج ${n(k.formStarts)}` : `${n(k.formStarts)} forms started`} />
      </div>

      <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <p style={{ margin: 0, color: 'var(--crm-muted)', fontSize: 'var(--crm-text-sm)', lineHeight: 1.7 }}>
          {k.internal.sessions > 0
            ? (isAr
              ? `الأرقام فوق للزوار بس. فريق الشركة محسوب لوحده: ${n(k.internal.sessions)} زيارة، ${n(k.internal.contacts)} ضغطة، ${n(k.internal.leads)} طلب.`
              : `The figures above are the public's. The team's own browsers are counted apart: ${n(k.internal.sessions)} visits, ${n(k.internal.contacts)} taps, ${n(k.internal.leads)} requests.`)
            : (isAr ? 'الأرقام فوق للزوار بس، وزيارات الفريق بتتحسب لوحدها من النهارده.' : "Figures above are the public's; the team's own browsers are counted apart from now on.")}
        </p>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-sm btn-outline"
            onClick={() => { const next = !internalOn; setInternalBrowser(next); setInternalOn(next); }}
            aria-pressed={internalOn}
          >
            {internalOn ? (isAr ? 'المتصفح ده معلّم «داخلي»، الغي' : 'This browser is marked internal, undo') : (isAr ? 'علّم المتصفح ده «داخلي»' : 'Mark this browser as internal')}
          </button>
          <span style={{ fontSize: 'var(--crm-text-xs)', color: 'var(--crm-faint)' }}>
            {isAr ? <>لجهاز تاني: زوّد اللينك بـ <bdi dir="ltr">?internal=1</bdi></> : <>On another device, add <bdi dir="ltr">?internal=1</bdi> to the link</>}
          </span>
        </div>
      </div>

      <Section title={isAr ? 'الزيارات يوم بيوم' : 'Visits per day'} hint={isAr ? 'العمود = عدد الزيارات، والنقطة الخضرا = يوم اتسجل فيه طلب.' : 'Bars = visits; green dot = a day with requests.'}>
        <DayColumns days={series} isAr={isAr} />
      </Section>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
        <Section title={isAr ? 'المناطق المطلوبة' : 'Areas in demand'} hint={isAr ? 'اللي الزوار فتحوا عقاراتها أو بحثوا عنها.' : 'Opened or searched by visitors.'}>
          <BarList rows={want.areas.map(([id, v]) => ({ key: id, label: areaName(id), value: v }))} empty={noData} />
        </Section>
        <Section title={isAr ? 'أنواع العقارات المطلوبة' : 'Property types in demand'}>
          <BarList tone="violet" rows={want.types.map(([id, v]) => ({ key: id, label: typeName(id), value: v }))} empty={noData} />
        </Section>
        <Section title={isAr ? 'شرائح الميزانية' : 'Budget bands'} hint={isAr ? 'من أسعار العقارات اللي اتفتحت والبحث والحاسبة.' : 'From listings opened, searches and the calculator.'}>
          <BarList tone="warn" rows={want.bands.map(([id, v]) => ({ key: id, label: bandLabel(id, isAr), value: v }))} empty={noData} />
        </Section>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
        <Section title={isAr ? 'رحلة الزائر (قمع التحويل)' : 'Conversion funnel'} hint={isAr ? 'نسبة الزيارات اللي وصلت لكل مرحلة.' : 'Share of visits reaching each step.'}>
          <BarList tone="positive" rows={steps.map((s) => ({ key: s.id, label: isAr ? s.ar : s.en, value: s.count, sub: s.id === 'sessions' ? '' : `(${s.pctOfVisits}%)` }))} empty={isAr ? 'لسه مفيش زيارات' : 'No visits yet'} />
        </Section>
        <Section title={isAr ? 'قمع حاسبة التمويل' : 'Financing calculator funnel'} hint={isAr ? 'كام واحد فتح الحاسبة، وكام واحد منهم كمّل يجرب أرقامه فيها.' : 'How many opened the calculator, and how many stayed to try their own numbers.'}>
          <BarList tone="warn" rows={[
            { key: 'opened', label: isAr ? 'فتحوا الحاسبة' : 'Opened it', value: k.calculatorOpens },
            { key: 'completed', label: isAr ? 'كمّلوا حساب' : 'Finished a calculation', value: k.calculatorUses, sub: k.calculatorDropoffRate !== null ? `(${isAr ? `تسرّب ${k.calculatorDropoffRate}%` : `${k.calculatorDropoffRate}% drop-off`})` : '' },
          ]} empty={isAr ? 'لسه محدش فتح الحاسبة' : 'No one has opened it yet'} />
        </Section>
        <Section title={isAr ? 'شاشة الاسم والرقم' : 'Name-and-number screen'} hint={isAr ? 'اللي ضغط واتساب أو اتصال من صفحة عقار لأول مرة: كام واحد طلبنا منه اسمه ورقمه، وكام واحد كتبهم.' : 'First-time WhatsApp or call taps on a listing: how many were asked for a name and number, and how many gave them.'}>
          <BarList rows={[
            { key: 'shown', label: isAr ? 'ظهرت لهم الشاشة' : 'Saw the screen', value: k.gate.shown },
            { key: 'done', label: isAr ? 'كتبوا وكمّلوا' : 'Filled it in', value: k.gate.done, sub: k.gate.shown ? `(${Math.min(100, Math.round((k.gate.done / k.gate.shown) * 100))}%)` : '' },
          ]} empty={noData} />
        </Section>
        <Section title={isAr ? 'مصادر الزيارات' : 'Traffic sources'}>
          <BarList rows={sourceRows(totals).map(([id, v]) => ({ key: id, label: sourceLabel(id, isAr), value: v }))} empty={noData} />
          {topEntries(totals.campaigns, 5).length > 0 && (
            <>
              <h4 style={{ margin: '14px 0 8px', fontSize: 'var(--crm-text-sm)', color: 'var(--crm-muted)' }}>{isAr ? 'الحملات (utm_campaign)' : 'Campaigns'}</h4>
              <BarList tone="violet" rows={topEntries(totals.campaigns, 5).map(([id, v]) => ({ key: id, label: id, value: v }))} />
            </>
          )}
        </Section>
        <Section title={isAr ? 'الأجهزة وأفضل وقت' : 'Devices & best hours'} hint={isAr ? 'أكتر ساعات تصفح (بتوقيت مصر): أنسب وقت للمتابعة والإعلانات.' : 'Busiest hours (Cairo time).'}>
          <BarList rows={topEntries(totals.devices, 3).map(([id, v]) => ({ key: id, label: DEVICE_LABELS[id]?.[isAr ? 0 : 1] || id, value: v }))} empty={noData} />
          <h4 style={{ margin: '14px 0 8px', fontSize: 'var(--crm-text-sm)', color: 'var(--crm-muted)' }}>{isAr ? 'أكتر الساعات نشاطاً' : 'Busiest hours'}</h4>
          <BarList tone="warn" rows={topEntries(totals.hours, 4).map(([h, v]) => ({ key: h, label: `${h}:00`, value: v }))} empty="—" />
        </Section>
      </div>

      <Section title={isAr ? 'أكتر العقارات جذباً' : 'Most engaging listings'} hint={isAr ? 'المشاهدات ووقت القراءة والتواصل لكل وحدة (من بداية التسجيل).' : 'Views, reading time and contacts per listing (all time).'}>
        {state.props.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--crm-faint)', fontSize: 'var(--crm-text-sm)' }}>{isAr ? 'لسه مفيش مشاهدات مسجلة.' : 'No views recorded yet.'}</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="crm-table" style={{ width: '100%', fontSize: 'var(--crm-text-sm)' }}>
              <thead>
                <tr>
                  <th>{isAr ? 'العقار' : 'Listing'}</th>
                  <th>{isAr ? 'مشاهدات' : 'Views'}</th>
                  <th>{isAr ? 'متوسط القراءة' : 'Avg read'}</th>
                  <th>{isAr ? 'مفضلة / مقارنة' : 'Saved / compared'}</th>
                  <th>{isAr ? 'تواصل' : 'Contacts'}</th>
                  <th>{isAr ? 'نسبة التواصل' : 'Contact rate'}</th>
                </tr>
              </thead>
              <tbody>
                {state.props.map((p) => (
                  <tr key={p.id}>
                    <td data-label={isAr ? 'العقار' : 'Listing'} style={{ maxWidth: '260px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{propertyName(p.id)}</td>
                    <td data-label={isAr ? 'مشاهدات' : 'Views'}>{n(p.views)}</td>
                    <td data-label={isAr ? 'متوسط القراءة' : 'Avg read'}>{p.engagedViews ? formatSeconds((p.engagedSeconds || 0) / p.engagedViews, isAr) : '—'}</td>
                    <td data-label={isAr ? 'مفضلة / مقارنة' : 'Saved / compared'}>{n(p.favorites)} / {n(p.compares)}</td>
                    <td data-label={isAr ? 'تواصل' : 'Contacts'}>{n(p.contacts)}</td>
                    <td data-label={isAr ? 'نسبة التواصل' : 'Contact rate'}>{p.views ? `${Math.round(((p.contacts || 0) / p.views) * 1000) / 10}%` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section
        title={isAr ? 'أكتر الزوار جدية' : 'Highest-intent visitors'}
        hint={isAr
          ? 'ترتيب حسب نقاط الجدية (مشاهدة، قراءة، حاسبة، مقارنة، تواصل، طلب). اللي سجّل طلب بيظهر جنبه زرار يفتح ملفه.'
          : 'Ranked by intent score. Visitors who submitted a request link to their client file.'}
      >
        {state.visitors.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--crm-faint)', fontSize: 'var(--crm-text-sm)' }}>{isAr ? 'لسه مفيش زوار متسجلين.' : 'No visitors recorded yet.'}</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {state.visitors.map((v) => {
              const it = visitorInterests(v);
              const lead = leadOf(v);
              const asked = Boolean(v.leadId || v.leads || v.hasAccount);
              const seen = recordTimeLabel({ timestamp: v.lastSeenAt?.toMillis?.() }, isAr, now);
              const wants = [
                ...it.types.slice(0, 1).map(([id]) => typeName(id)),
                ...it.areas.slice(0, 2).map(([id]) => areaName(id)),
                ...it.bands.slice(0, 1).map(([id]) => bandLabel(id, isAr)),
              ].join(' • ');
              return (
                <div key={v.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', padding: '10px 12px', border: '1px solid var(--crm-line)', borderRadius: '10px', background: 'var(--crm-surface)' }}>
                  <LevelBadge level={it.level} score={it.intent} isAr={isAr} />
                  <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                    <div style={{ fontWeight: 700, color: 'var(--crm-ink)', fontSize: 'var(--crm-text-sm)' }}>{wants || (isAr ? 'اهتمامات غير واضحة بعد' : 'No clear interest yet')}</div>
                    <div style={{ color: 'var(--crm-muted)', fontSize: 'var(--crm-text-xs)', marginTop: '2px' }}>
                      {isAr
                        ? `${n(it.sessions)} زيارة • قراءة ${formatSeconds(it.engagedSeconds, isAr)} • ${n(it.contacts)} تواصل • حاسبة ${n(it.calculatorUses)} • ${sourceLabel(v.lastSource, isAr)} • ${seen}`
                        : `${n(it.sessions)} visits • read ${formatSeconds(it.engagedSeconds, isAr)} • ${n(it.contacts)} contacts • calc ${n(it.calculatorUses)} • ${sourceLabel(v.lastSource, isAr)} • ${seen}`}
                    </div>
                    {it.topProps.length > 0 && (
                      <div style={{ color: 'var(--crm-body)', fontSize: 'var(--crm-text-xs)', marginTop: '4px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {isAr ? 'أكتر وحدة شدّته: ' : 'Most read: '}{propertyName(it.topProps[0].id)}
                        {it.topProps[0].seconds ? ` (${formatSeconds(it.topProps[0].seconds, isAr)})` : ''}
                      </div>
                    )}
                  </div>
                  {lead && onOpenLead ? (
                    <button type="button" className="btn btn-sm btn-primary" onClick={() => onOpenLead(lead)}>
                      {isAr ? `افتح ${lead.name || 'العميل'}` : `Open ${lead.name || 'lead'}`}
                    </button>
                  ) : asked && onOpenLead && !finding.missing.includes(v.id) ? (
                    <button type="button" className="btn btn-sm btn-outline" onClick={() => openVisitor(v)} disabled={finding.id === v.id}>
                      {finding.id === v.id ? (isAr ? 'بندوّر…' : 'Looking…') : (isAr ? 'افتح ملفه' : 'Open the client')}
                    </button>
                  ) : (
                    <span role="status" style={{ fontSize: 'var(--crm-text-xs)', color: asked ? 'var(--crm-positive)' : 'var(--crm-faint)' }}>
                      {asked ? (isAr ? 'سجّل، وملفه مش موجود دلوقتي' : 'Submitted; no file found') : (isAr ? 'لسه ماسجلش' : 'Not a client yet')}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Section>

      <p style={{ margin: 0, fontSize: 'var(--crm-text-xs)', color: 'var(--crm-faint)', lineHeight: 1.7 }}>
        {isAr
          ? 'الموقع بيدّي كل متصفح رقم عشوائي وبيسجل تصفحه من غير ما يسأل الزائر، وده مكتوب في صفحة الخصوصية. مفيش أسماء ولا أرقام تليفون في التحليلات، والسجلات التفصيلية بتتمسح لوحدها بعد 180 يوم.'
          : 'The site gives each browser a random id and records its browsing without asking first, as the privacy page says. No names or phone numbers are stored; detailed logs expire after 180 days.'}
      </p>
    </div>
  );
}
