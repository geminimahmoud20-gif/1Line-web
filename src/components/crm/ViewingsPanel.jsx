import { useMemo, useState } from 'react';
import { CalendarCheck, CalendarPlus, CalendarX2, ChevronLeft, ChevronRight, CircleCheckBig, MapPin, MessageCircle, UserRound, UserX } from 'lucide-react';
import { fetchLeadById } from '../../firebaseLazy';
import { useProperties } from '../../context/PropertiesContext';
import { useTasks } from '../../hooks/useTasks';
import useViewingActions from '../../hooks/useViewingActions';
import { formatWhatsAppPhone } from '../../utils/matchingEngine';
import { markWhatsAppOpened } from '../../utils/pendingWhatsApp';
import { localDayKey } from '../../utils/crmLeadViews';
import { VIEWING_STATUS, clockText, isLive, viewingMessage, viewingsFrom, viewingsToHandle, weekDays } from '../../utils/viewings';
import { VIEWING_SLOTS } from '../../config/siteConfig';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { Badge, Button, EmptyState, IconButton, Modal, PageHeader, Select, Skeleton, useConfirm } from '../ui';
import { cx } from '../ui/cx';
import SiteVisitModal from './SiteVisitModal';
import './viewings.css';

const fmt = (day, isAr, opts) => new Date(`${day}T12:00:00`).toLocaleDateString(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', opts);

/** «المعاينات»: the week's viewings, what still has to be confirmed, and what happened. utils/viewings.js holds the rules */
export default function ViewingsPanel({ leads = [], properties = [], lang = 'ar', activeRole, canEdit = true, onUpdateLead, onOpenLead, triggerToast }) {
  const isAr = lang === 'ar';
  const L = (ar, en) => (isAr ? ar : en);
  const confirm = useConfirm();
  const [now] = useState(() => Date.now());
  const today = localDayKey(new Date(now));
  const isWide = useMediaQuery('(min-width: 1000px)');
  const { tasks, ready } = useTasks();
  const { leadsHasMore, keepLead } = useProperties();
  const [offset, setOffset] = useState(0);
  const [day, setDay] = useState(today);
  const [who, setWho] = useState('all');
  const [openKey, setOpenKey] = useState('');
  const [booking, setBooking] = useState(null); // { lead?, viewing? }
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(''); // the viewing whose client could not be read
  const { step, me, mayAssign } = useViewingActions({ onUpdateLead, triggerToast, isAr, activeRole });

  const all = useMemo(() => viewingsFrom({ tasks, leads, now }), [tasks, leads, now]);
  const people = useMemo(() => [...new Map(all.filter((v) => v.assigneeUid).map((v) => [v.assigneeUid, v.assigneeName || v.assigneeUid])).entries()], [all]);
  const list = who === 'all' ? all : all.filter((v) => v.assigneeUid === who || (v.status === 'requested' && !v.assigneeUid));
  const { requests, overdue, tomorrow } = viewingsToHandle(list, now);
  const days = weekDays(now, offset);
  const byDay = (d) => list.filter((v) => v.day === d && v.status !== 'requested' && v.status !== 'cancelled');
  const open = all.find((v) => v.key === openKey) || null;
  const unit = (v) => properties.find((p) => String(p.id) === String(v.propertyId));
  const what = (v) => (unit(v) ? (isAr ? unit(v).title_ar : unit(v).title_en) || unit(v).title_ar : v.title) || L('عقار مش محدد', 'No property set');
  const waOf = (v, kind) => {
    const phone = String(v.lead?.whatsapp || v.lead?.phone || '').replace(/\D/g, '');
    return phone && !/\*/.test(v.lead?.phone || '') ? `https://wa.me/${formatWhatsAppPhone(phone)}?text=${encodeURIComponent(viewingMessage({ ...v, title: unit(v) ? what(v) : v.title }, kind, isAr))}` : '';
  };

  const go = (weeks) => {
    const next = weeks === 0 ? 0 : offset + weeks;
    setOffset(next);
    const d = weekDays(now, next);
    setDay(d.includes(today) ? today : d[0]);
  };
  const act = async (v, kind) => {
    if (kind === 'cancelled' && !(await confirm({ message: L(`تلغي معاينة ${v.name}؟`, `Cancel the viewing with ${v.name}?`), tone: 'danger' }))) return;
    setBusy(true);
    const ok = await step(v, kind).catch(() => false);
    setBusy(false);
    if (!ok) { triggerToast?.(L('ماتحفظش. جرّب تاني.', 'Not saved. Try again.'), 'error'); return; }
    const said = { confirmed: L('العميل أكّد', 'Confirmed'), cancelled: L('اتلغت', 'Cancelled') }[kind];
    if (said) triggerToast?.(said, 'success');
    if (kind === 'done') {
      setOpenKey('');
      // The result screen of the file asks for the report and the next step
      triggerToast?.(L('اتسجلت إنها تمت. سجّل رأي العميل والخطوة الجاية من ملفه.', 'Marked done. Log the client’s feedback and next step in their file.'), 'success');
      onOpenLead?.(v.lead);
    }
    if (kind === 'no_show') { setOpenKey(''); setBooking({ lead: v.lead, viewing: v }); }
  };
  // A client older than the loaded list: their record is read when someone opens the viewing
  const openViewing = async (v) => {
    setOpenKey(v.key);
    if (v.lead || !v.leadId) return;
    const res = await fetchLeadById(v.leadId).catch(() => null);
    if (res?.lead) keepLead(res.lead);
    else setMissing(v.key);
  };

  const sendLink = (v, kind, small = true) => {
    const href = waOf(v, kind);
    if (!href || !canEdit) return null;
    return <a className={cx('ui-btn ui-btn--primary', small && 'ui-btn--sm')} href={href} target="_blank" rel="noopener noreferrer" onClick={() => onUpdateLead && markWhatsAppOpened(v.lead, { viewing: v, step: kind === 'remind' ? 'reminded' : 'sent', what: kind === 'remind' ? L('تذكير المعاينة', 'the reminder') : L('طلب تأكيد المعاينة', 'the confirmation request') })}><MessageCircle size={16} aria-hidden="true" />{kind === 'remind' ? L('فكّره', 'Remind') : v.lead?.siteVisit?.confirmSentAt && v.lead.siteVisit.visitDate === v.day ? L('ابعت تاني', 'Send again') : L('ابعت تأكيد', 'Ask to confirm')}</a>;
  };
  const chip = (v) => (
    <button key={v.key} type="button" className={cx('vw-chip', `is-${v.status}`, isLive(v) && v.at < now && 'is-late')} onClick={() => openViewing(v)}>
      <span className="vw-chip__time">{v.time ? clockText(v.time, isAr) : L('من غير ساعة', 'No time')}</span>
      <strong dir="auto">{v.name || L('عميل', 'Client')}</strong>
      <span className="vw-chip__what" dir="auto">{what(v)}</span>
      <span className="vw-chip__foot"><i aria-hidden="true" />{VIEWING_STATUS[v.status][isAr ? 'ar' : 'en']}{who === 'all' && v.assigneeName ? ` · ${v.assigneeName}` : ''}</span>
    </button>
  );
  const todo = (title, items, does) => (items.length === 0 ? null : (
    <section className="vw-todo">
      <h3>{title}<span>{items.length}</span></h3>
      <ul>{items.slice(0, 8).map((v) => <li key={v.key}><button type="button" className="vw-todo__who" onClick={() => openViewing(v)}><strong dir="auto">{v.name || L('عميل', 'Client')}</strong><small dir="auto">{[v.day ? fmt(v.day, isAr, { weekday: 'short', day: 'numeric', month: 'short' }) : v.wish, v.time ? clockText(v.time, isAr) : VIEWING_SLOTS[v.slot]?.[isAr ? 'ar' : 'en'], what(v)].filter(Boolean).join(' · ')}</small></button><span className="vw-todo__do">{does(v)}</span></li>)}</ul>
      {items.length > 8 && <p>{L(`و${items.length - 8} كمان`, `and ${items.length - 8} more`)}</p>}
    </section>
  ));

  const weekLabel = `${fmt(days[0], isAr, { day: 'numeric', month: 'long' })} – ${fmt(days[6], isAr, { day: 'numeric', month: 'long' })}`;
  const shown = byDay(day);

  return (
    <div className="vw">
      <PageHeader
        title={L('المعاينات', 'Viewings')}
        description={L('كل المواعيد في مكان واحد: اللي محجوز، واللي مستني تأكيد، واللي تم.', 'Every appointment in one place: booked, waiting to confirm, and done.')}
        actions={canEdit && <Button icon={<CalendarPlus size={18} aria-hidden="true" />} onClick={() => setBooking({})}>{L('احجز معاينة', 'Book a viewing')}</Button>}
      />

      <div className="vw-todos">
        {todo(L('ميعادها فات ومحدش سجّل حصل إيه', 'Past, with no result logged'), overdue, (v) => (v.lead && canEdit ? <><Button size="sm" disabled={busy} onClick={() => act(v, 'done')}>{L('تمت', 'Done')}</Button><Button size="sm" variant="secondary" disabled={busy} onClick={() => act(v, 'no_show')}>{L('مجاش', 'No show')}</Button></> : <Button size="sm" variant="secondary" onClick={() => openViewing(v)}>{L('افتح', 'Open')}</Button>))}
        {todo(L('بكرة: أكّد مع العميل', 'Tomorrow: check with the client'), tomorrow, (v) => (v.lead ? sendLink(v, v.status === 'confirmed' ? 'remind' : 'confirm') : <Button size="sm" variant="secondary" onClick={() => openViewing(v)}>{L('افتح', 'Open')}</Button>))}
        {todo(L('طلبات من الموقع مستنية ميعاد', 'Site requests waiting for a time'), requests, (v) => canEdit && <Button size="sm" onClick={() => setBooking({ lead: v.lead, viewing: v })}>{L('حدد الميعاد', 'Set a time')}</Button>)}
      </div>

      <div className="vw-bar">
        <div className="vw-bar__nav">
          <IconButton label={L('السبع أيام اللي قبلهم', 'Previous 7 days')} icon={isAr ? <ChevronRight size={18} /> : <ChevronLeft size={18} />} onClick={() => go(-1)} />
          <h2>{weekLabel}</h2>
          <IconButton label={L('السبع أيام اللي بعدهم', 'Next 7 days')} icon={isAr ? <ChevronLeft size={18} /> : <ChevronRight size={18} />} onClick={() => go(1)} />
          {offset !== 0 && <Button size="sm" variant="ghost" onClick={() => go(0)}>{L('ارجع للنهارده', 'Back to today')}</Button>}
        </div>
        {mayAssign && people.length > 1 && <Select hideLabel label={L('مواعيد مين', 'Whose viewings')} value={who} onChange={(e) => setWho(e.target.value)} options={[{ value: 'all', label: L('مواعيد الفريق كله', 'The whole team') }, ...people.map(([uid, name]) => ({ value: uid, label: uid === me.uid ? L('مواعيدي', 'Mine') : name }))]} />}
      </div>

      {!ready && all.length === 0 ? <Skeleton height={220} /> : isWide ? (
        <div className="vw-week">
          {days.map((d) => (
            <section key={d} className={cx('vw-day', d === today && 'is-today', d < today && 'is-past')} aria-label={fmt(d, isAr, { weekday: 'long', day: 'numeric', month: 'long' })}>
              <header><span>{fmt(d, isAr, { weekday: 'long' })}</span><b>{fmt(d, isAr, { day: 'numeric' })}</b></header>
              {byDay(d).map(chip)}
            </section>
          ))}
        </div>
      ) : (
        <>
          <div className="vw-strip" role="group" aria-label={L('الأيام', 'Days')}>
            {days.map((d) => { const n = byDay(d).length; return (
              <button key={d} type="button" aria-pressed={d === day} aria-label={`${fmt(d, isAr, { weekday: 'long', day: 'numeric', month: 'long' })} · ${n}`} className={cx(d === day && 'is-on', d === today && 'is-today')} onClick={() => setDay(d)}>
                <span>{fmt(d, isAr, { weekday: 'short' })}</span><b>{fmt(d, isAr, { day: 'numeric' })}</b><i>{n || ''}</i>
              </button>); })}
          </div>
          <div className="vw-agenda">
            <h3>{fmt(day, isAr, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
            {shown.length ? shown.map(chip) : <EmptyState icon={<CalendarCheck size={22} />} title={L('مفيش معاينات في اليوم ده', 'No viewings this day')} />}
          </div>
        </>
      )}
      {isWide && days.every((d) => byDay(d).length === 0) && ready && <p className="vw-note">{L('مفيش معاينات في الأيام دي.', 'No viewings these days.')}</p>}
      {leadsHasMore && <p className="vw-note">{L(`طلبات الموقع هنا من أحدث ${leads.length} عميل. المواعيد المحجوزة بتظهر كلها.`, `Site requests come from the newest ${leads.length} clients. Booked viewings all show.`)}</p>}

      {open && (
        <Modal
          open
          onClose={() => setOpenKey('')}
          title={open.name || L('معاينة', 'Viewing')}
          description={`${open.day ? fmt(open.day, isAr, { weekday: 'long', day: 'numeric', month: 'long' }) : open.wish || ''}${open.time ? ` · ${clockText(open.time, isAr)}` : ''}`}
          footer={<Button variant="secondary" disabled={!open.lead} onClick={() => { setOpenKey(''); onOpenLead?.(open.lead); }}>{L('افتح ملف العميل', 'Open the client')}</Button>}
        >
          <div className="vw-one">
            <Badge tone={VIEWING_STATUS[open.status].tone}>{VIEWING_STATUS[open.status][isAr ? 'ar' : 'en']}</Badge>
            <dl>
              <div><dt><MapPin size={16} aria-hidden="true" />{L('العقار', 'Property')}</dt><dd>{what(open)}</dd></div>
              {open.place && <div><dt><MapPin size={16} aria-hidden="true" />{L('نقطة اللقاء', 'Meeting point')}</dt><dd>{open.place}</dd></div>}
              {(open.withName || open.assigneeName) && <div><dt><UserRound size={16} aria-hidden="true" />{L('مع العميل', 'With the client')}</dt><dd>{open.withName || open.assigneeName}</dd></div>}
              {open.lead?.siteVisit?.notes && open.lead.siteVisit.visitDate === open.day && <div><dt>{L('ملاحظة', 'Note')}</dt><dd>{open.lead.siteVisit.notes}</dd></div>}
            </dl>
            {!open.lead && <p className="vw-note">{missing === open.key || !open.leadId ? L('ملف العميل مش متاح ليك أو اتمسح.', 'This client is not available to you, or was deleted.') : L('بنجيب ملف العميل…', 'Loading the client…')}</p>}
            {open.lead && canEdit && (
              <div className="vw-one__do">
                {isLive(open) && open.at > now && sendLink(open, open.status === 'confirmed' ? 'remind' : 'confirm', false)}
                {open.status === 'booked' && open.at > now && <Button variant="secondary" disabled={busy} icon={<CircleCheckBig size={18} aria-hidden="true" />} onClick={() => act(open, 'confirmed')}>{L('العميل أكّد', 'Client confirmed')}</Button>}
                {isLive(open) && open.day <= today && <Button variant={open.at > now ? 'secondary' : 'primary'} disabled={busy} icon={<CalendarCheck size={18} aria-hidden="true" />} onClick={() => act(open, 'done')}>{L('المعاينة تمت', 'Viewing done')}</Button>}
                {isLive(open) && open.day <= today && <Button variant="secondary" disabled={busy} icon={<UserX size={18} aria-hidden="true" />} onClick={() => act(open, 'no_show')}>{L('العميل مجاش', 'No show')}</Button>}
                {open.status !== 'done' && <Button variant="secondary" disabled={busy} icon={<CalendarPlus size={18} aria-hidden="true" />} onClick={() => { setBooking({ lead: open.lead, viewing: open }); setOpenKey(''); }}>{open.status === 'requested' ? L('حدد الميعاد', 'Set a time') : isLive(open) ? L('غيّر الميعاد', 'Change the time') : L('احجز ميعاد جديد', 'Book a new time')}</Button>}
                {isLive(open) && <Button variant="ghost" disabled={busy} icon={<CalendarX2 size={18} aria-hidden="true" />} onClick={() => act(open, 'cancelled')}>{L('الغي المعاينة', 'Cancel viewing')}</Button>}
              </div>
            )}
          </div>
        </Modal>
      )}

      {booking && <SiteVisitModal isOpen onClose={() => setBooking(null)} lead={booking.lead} viewing={booking.viewing} leads={leads} properties={properties} onUpdateLead={onUpdateLead} activeRole={activeRole} lang={lang} triggerToast={triggerToast} />}
    </div>
  );
}
