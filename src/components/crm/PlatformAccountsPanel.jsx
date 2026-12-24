import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  RefreshCw, Search, ChevronDown, FolderOpen, MessageCircle, UserPlus, Inbox, Download, Eye, Heart,
  Scale, Calculator, Megaphone, RotateCcw
} from 'lucide-react';
import { Avatar, Badge, Button, Chip, EmptyState, ErrorState, Skeleton } from '../ui';
import PhoneText from './PhoneText';
import { fetchClientOtherRequests } from '../../firebaseLazy';
import { ACCOUNT_VIEWS, buildAccountRows, filterAccountRows, withMoreLeads } from '../../utils/platformAccounts';
import { isAccountLead } from '../../utils/crmLeadViews';
import { dealStageName } from '../../utils/dealStages';
import { formatWhatsAppPhone } from '../../utils/matchingEngine';
import './platform-accounts.css';

const ICONS = { signup: UserPlus, request: Inbox, demand: Megaphone, download: Download, view: Eye, favorite: Heart, compare: Scale, calculator: Calculator, whatsapp: MessageCircle };
const PAGE = 40;
const EVENTS = 15;

const ERRORS = {
  forbidden: 'القائمة دي للمدير العام ومديري المبيعات.',
  quota: 'حصة قراءة قاعدة البيانات اليومية خلصت. القائمة هترجع لما الحصة تتجدد.',
  'not-configured': 'مفتاح قاعدة البيانات مش متظبط على السيرفر.',
  'no-api': 'القائمة بتشتغل على الموقع المنشور بس.',
  network: 'مفيش اتصال بالإنترنت.'
};

const fmtDay = (ms) => (ms ? new Date(ms).toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const ago = (ms, now) => {
  const m = Math.max(1, Math.floor((now - ms) / 60000));
  if (m < 60) return `من ${m} د`;
  const h = Math.floor(m / 60);
  return h < 48 ? `من ${h} س` : `من ${Math.floor(h / 24)} يوم`;
};
const plural = (n) => (n === 1 ? 'طلب واحد' : n === 2 ? 'طلبين' : n <= 10 ? `${n} طلبات` : `${n} طلب`);

/** Everything one client did, with their whole history fetched when the row opens (the list holds only loaded clients) */
function AccountDetail({ row, onOpenLead }) {
  const [more, setMore] = useState({ loading: true, leads: [] });
  const [all, setAll] = useState(false);
  useEffect(() => {
    let live = true;
    fetchClientOtherRequests(row.phone)
      .then((leads) => { if (live) setMore({ loading: false, leads: leads || [] }); })
      .catch(() => { if (live) setMore({ loading: false, leads: [] }); });
    return () => { live = false; };
  }, [row.phone]);
  const full = useMemo(() => withMoreLeads(row, more.leads), [row, more.leads]);
  const byId = new Map(full.leads.map((l) => [String(l.id), l]));
  const events = all ? full.events : full.events.slice(0, EVENTS);
  return (
    <div className="pa-detail">
      <div className="pa-detail__head">
        <strong>كل اللي عمله على المنصة</strong>
        {more.loading && <small role="status">بنجيب تاريخه كله…</small>}
        {!row.primary && full.primary && <Button size="sm" variant="secondary" icon={<FolderOpen size={15} aria-hidden="true" />} onClick={() => onOpenLead(full.primary)}>افتح ملفه</Button>}
      </div>
      {events.length === 0 ? <p className="pa-detail__none">مفيش حركة متسجلة غير الحساب نفسه.</p> : (
        <ol className="pa-events">
          {events.map((e) => {
            const Icon = ICONS[e.kind] || Inbox;
            const lead = e.leadId ? byId.get(String(e.leadId)) : null;
            return (
              <li key={e.id} className={`pa-event is-${e.kind}`}>
                <span className="pa-event__icon" aria-hidden="true"><Icon size={14} /></span>
                <span className="pa-event__text"><b>{e.text}</b>{e.detail && <span>{e.detail}</span>}</span>
                {lead && <Badge>{dealStageName(lead.status)}{lead.isArchived ? ' · مؤرشف' : ''}</Badge>}
                <time dateTime={new Date(e.at).toISOString()}>{fmtDay(e.at)}</time>
                {lead && <Button size="sm" variant="ghost" onClick={() => onOpenLead(lead)}>افتح</Button>}
              </li>
            );
          })}
        </ol>
      )}
      {full.events.length > EVENTS && (
        <Button size="sm" variant="ghost" onClick={() => setAll((v) => !v)}>{all ? 'أقل' : `كل الحركات (${full.events.length})`}</Button>
      )}
    </div>
  );
}

/**
 * «حسابات المنصة»: who registered on the site, what each one asked for and did, and their file in one tap.
 * `platform` is usePlatformAccounts(true); the CRM's own sign-ups still list when the server's list fails.
 */
export default function PlatformAccountsPanel({ platform, leads = [], demands = [], intake = [], leadsHasMore = false, loadMoreLeads, onOpenLead, onWhatsApp, showEmail = false }) {
  const [view, setView] = useState('all');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [now] = useState(() => Date.now());
  const q = useDeferredValue(query);
  const { accounts, downloads, status, error, truncated, refresh } = platform;
  const loading = status === 'loading' || status === 'idle';

  const rows = useMemo(() => buildAccountRows({ accounts, leads, demands, intake, downloads: downloads || [] }), [accounts, leads, demands, intake, downloads]);
  const counts = useMemo(() => Object.fromEntries(ACCOUNT_VIEWS.map((v) => [v.id, rows.filter((r) => v.test(r, now)).length])), [rows, now]);
  const shown = useMemo(() => filterAccountRows(rows, { view, query: q, now }), [rows, view, q, now]);
  const pick = (id) => { setView(id); setLimit(PAGE); };

  if (loading && rows.length === 0) return <div className="pa"><Skeleton lines={7} height={34} /></div>;
  if (status === 'error' && rows.length === 0) {
    return <div className="pa"><ErrorState title="تعذّر تحميل الحسابات" description={ERRORS[error] || 'جرّب تاني بعد شوية.'} onRetry={refresh} /></div>;
  }

  return (
    <section className="pa" aria-label="حسابات المنصة">
      <div className="pa-bar">
        <label className="pa-search">
          <Search size={16} aria-hidden="true" />
          <input type="search" aria-label="بحث في الحسابات" placeholder="اسم أو تليفون..." value={query} onChange={(e) => { setQuery(e.target.value); setLimit(PAGE); }} />
        </label>
        <div className="pa-views" role="group" aria-label="عرض الحسابات">
          {ACCOUNT_VIEWS.map((v) => <Chip key={v.id} pressed={view === v.id} count={counts[v.id]} onClick={() => pick(v.id)}>{v.ar}</Chip>)}
        </div>
        <Button variant="secondary" size="sm" loading={loading} icon={<RefreshCw size={15} aria-hidden="true" />} onClick={refresh}>تحديث</Button>
      </div>

      {status === 'error' && <p className="pa-note is-warn" role="alert">القائمة ناقصة: {ERRORS[error] || 'تعذّر تحميل حسابات السيرفر.'} الظاهر هو اللي متسجل عند العملاء في الـ CRM بس.</p>}
      {(truncated || leadsHasMore) && (
        <p className="pa-note">
          {truncated && 'ظاهر أول 3,000 حساب. '}
          {leadsHasMore && `الأعداد محسوبة من آخر ${leads.length} عميل محمّلين. افتح أي حساب وهيجيلك تاريخه كله.`}
          {leadsHasMore && loadMoreLeads && <Button size="sm" variant="ghost" icon={<RotateCcw size={14} aria-hidden="true" />} onClick={loadMoreLeads}>حمّل عملاء أقدم</Button>}
        </p>
      )}

      {shown.length === 0 ? (
        <EmptyState title={rows.length ? 'مفيش حساب بالفلتر ده' : 'لسه محدش سجّل حساب'} description={rows.length ? 'غيّر البحث أو العرض.' : 'أول ما عميل يسجّل على الموقع هيظهر هنا.'} />
      ) : (
        <ul className="pa-list">
          {shown.slice(0, limit).map((r) => {
            const last = r.events.find((e) => e.kind !== 'signup');
            const isOpen = open === r.key;
            const stage = r.primary ? (isAccountLead(r.primary) ? 'حساب بس' : dealStageName(r.primary.status)) : 'مالوش ملف محمّل';
            const holder = r.primary?.ownerName || r.primary?.claimedBy || '';
            return (
              <li key={r.key} className={`pa-row${isOpen ? ' is-open' : ''}`}>
                <div className="pa-row__main">
                  <div className="pa-who">
                    <Avatar name={r.name || '؟'} />
                    <div>
                      <strong>{r.name || 'من غير اسم'}</strong>
                      <span className="pa-phone"><PhoneText leadId={r.primary?.id || r.accountId || 'account'} value={r.phone} surface="accounts" />{r.flag && <span aria-hidden="true">{r.flag}</span>}</span>
                      {showEmail && r.email && <bdi className="pa-email" dir="ltr">{r.email}</bdi>}
                    </div>
                  </div>
                  <div className="pa-cell"><small>سجّل</small><span>{fmtDay(r.registeredAt)}</span></div>
                  <div className="pa-cell"><small>الطلبات</small>
                    <span className="pa-tags">
                      {r.requests > 0 && <Badge tone="success">{plural(r.requests)}</Badge>}
                      {r.demands.length > 0 && <Badge tone="info">{r.demands.length} معلن</Badge>}
                      {r.downloads.length > 0 && <Badge>{r.downloads.length} تحميل</Badge>}
                      {!r.requests && !r.demands.length && !r.downloads.length && <span className="pa-dim">{leadsHasMore ? 'مفيش في المحمّل' : 'لسه مفيش'}</span>}
                    </span>
                  </div>
                  <div className="pa-cell pa-cell--last"><small>آخر حركة</small>{last ? <span>{last.text} <em>{ago(last.at, now)}</em></span> : <span className="pa-dim">التسجيل بس</span>}</div>
                  <div className="pa-cell"><small>في الـ CRM</small><span>{stage}{holder && <em> · {holder}</em>}</span></div>
                  <div className="pa-acts">
                    <Button size="sm" variant="secondary" aria-expanded={isOpen} icon={<ChevronDown size={15} aria-hidden="true" className="pa-chev" />} onClick={() => setOpen(isOpen ? '' : r.key)}>حركاته</Button>
                    {r.primary && <Button size="sm" icon={<FolderOpen size={15} aria-hidden="true" />} onClick={() => onOpenLead(r.primary)}>الملف</Button>}
                    {r.phone && !/\*/.test(r.phone) && (r.primary && onWhatsApp
                      ? <button type="button" className="pa-wa" aria-label={`واتساب ${r.name}`} title="واتساب" onClick={() => onWhatsApp(r.primary)}><MessageCircle size={16} /></button>
                      : <a className="pa-wa" href={`https://wa.me/${formatWhatsAppPhone(r.phone)}`} target="_blank" rel="noopener noreferrer" aria-label={`واتساب ${r.name}`} title="واتساب"><MessageCircle size={16} /></a>)}
                  </div>
                </div>
                {isOpen && <AccountDetail row={r} onOpenLead={onOpenLead} />}
              </li>
            );
          })}
        </ul>
      )}
      {shown.length > limit && <div className="pa-more"><span>ظاهر {limit} من {shown.length}</span><Button size="sm" variant="secondary" onClick={() => setLimit((n) => n + PAGE)}>عرض المزيد</Button></div>}
    </section>
  );
}
