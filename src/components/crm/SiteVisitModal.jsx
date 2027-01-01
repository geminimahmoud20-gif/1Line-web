import { useMemo, useState } from 'react';
import { AlertTriangle, CalendarPlus, CircleCheckBig, ExternalLink, FileText, MessageCircle } from 'lucide-react';
import { formatWhatsAppPhone } from '../../utils/matchingEngine';
import { getGoogleCalendarUrl, downloadIcsFile } from '../../utils/calendarHelper';
import { unitDisplayCode } from '../../utils/propertyCode';
import { markWhatsAppOpened } from '../../utils/pendingWhatsApp';
import { quickLeadSearch } from '../../utils/crmLeadViews';
import { dayKeyFrom } from '../../utils/tasks';
import { bookingProblem, clashes, clockText, viewingMessage, viewingsFrom } from '../../utils/viewings';
import { useTasks } from '../../hooks/useTasks';
import useTeamMembers from '../../hooks/useTeamMembers';
import useViewingActions from '../../hooks/useViewingActions';
import { VIEWING_SLOTS } from '../../config/siteConfig';
import FieldInspectionModal from './FieldInspectionModal';
import { Button, Input, Modal, Select, Textarea } from '../ui';
import './viewings.css';

const OFFICE = 'مقر الشركة';
// A unit whose price is only told on asking can be viewed too
const toView = (p) => p && !p.isDemo && !p.isDeleted && (p.status || 'published') === 'published';

/**
 * Book a viewing, or give one a new time. `viewing` (optional) is the calendar's entry being changed or a visitor's
 * request; without a `lead` the client is searched for first. After saving it offers the WhatsApp text to send.
 */
export default function SiteVisitModal({ isOpen, onClose, lead: leadProp, leads = [], viewing = null, properties = [], onUpdateLead, activeRole, lang = 'ar', triggerToast }) {
  const isAr = lang === 'ar';
  const L = (ar, en) => (isAr ? ar : en);
  const [picked, setPicked] = useState(null);
  const lead = leadProp || picked;
  const [query, setQuery] = useState('');
  const sv = lead?.siteVisit || {};
  const change = viewing ? viewing.status !== 'requested' : ['booked', 'confirmed'].includes(sv.status) && sv.visitDate >= dayKeyFrom();
  const wished = viewing?.day || lead?.details?.visitDate || '';
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(null);
  const [inspect, setInspect] = useState(false);
  const { tasks } = useTasks();
  const members = useTeamMembers(leads);
  const { book, me, mayAssign } = useViewingActions({ onUpdateLead, triggerToast, isAr, activeRole });
  const calendar = useMemo(() => viewingsFrom({ tasks, leads }), [tasks, leads]);

  const people = useMemo(() => {
    const list = members.filter((m) => m.uid);
    return list.some((m) => m.uid === me.uid) || !me.uid ? list : [{ uid: me.uid, name: me.name }, ...list];
  }, [members, me.uid, me.name]);
  const start = {
    propertyId: String(viewing?.propertyId || (change ? sv.propertyId : '') || lead?.details?.targetPropertyId || lead?.propertyId || lead?.details?.propertyId || ''),
    day: wished >= dayKeyFrom() ? wished : (change && sv.visitDate >= dayKeyFrom() ? sv.visitDate : dayKeyFrom(undefined, 1)),
    time: viewing?.time || (change ? sv.visitTime : '') || '',
    withUid: mayAssign ? (viewing?.assigneeUid || lead?.ownerUid || me.uid) : me.uid,
    place: (change && sv.meetingLocation) || OFFICE,
    notes: (change && sv.notes) || ''
  };
  if (!properties.some((p) => String(p.id) === start.propertyId)) start.propertyId = '';
  const f = form || start;
  const set = (patch) => { setError(''); setForm({ ...f, ...patch }); };
  const listings = useMemo(() => {
    const live = properties.filter(toView);
    const current = properties.find((p) => String(p.id) === f.propertyId);
    return current && !live.includes(current) ? [current, ...live] : live;
  }, [properties, f.propertyId]);

  if (!isOpen) return null;
  if (inspect && lead) {
    return <FieldInspectionModal isOpen onClose={onClose} lead={lead} property={listings.find((p) => String(p.id) === f.propertyId) || {}} properties={properties} onSaveReport={onUpdateLead} lang={lang} triggerToast={triggerToast} />;
  }

  const property = listings.find((p) => String(p.id) === f.propertyId);
  const withPerson = people.find((p) => p.uid === f.withUid) || (f.withUid === me.uid ? me : null);
  const busyThen = lead ? clashes(calendar, { day: f.day, time: f.time, assigneeUid: f.withUid, propertyId: f.propertyId, leadId: lead.id }) : [];

  const submit = async (e) => {
    e.preventDefault();
    const why = !lead ? L('اختار العميل', 'Choose the client') : bookingProblem(f);
    if (why) { setError(why); return; }
    setBusy(true);
    const done = await book(lead, { ...f, property, withName: withPerson?.name || '', assignee: withPerson }).catch(() => false);
    setBusy(false);
    if (!done) { setError(L('الميعاد ماتحفظش. جرّب تاني.', 'Not saved. Try again.')); return; }
    setSaved(done);
  };

  const phone = String(lead?.whatsapp || lead?.phone || '').replace(/\D/g, '');
  const said = saved && { name: lead.name, title: saved.propertyTitle, place: saved.meetingLocation, withName: saved.agentName, day: saved.visitDate, time: saved.visitTime, lead: { ...lead, siteVisit: saved }, task: null };
  const event = saved && { title: `معاينة: ${saved.propertyTitle || saved.meetingLocation} (${lead.name})`, description: saved.notes, location: saved.meetingLocation || 'سوهاج', start: new Date(`${saved.visitDate}T${saved.visitTime}`) };
  const slot = VIEWING_SLOTS[viewing?.slot || lead?.details?.visitSlot];

  return (
    <Modal
      open
      onClose={onClose}
      dismissible={!busy}
      title={saved ? L('الميعاد اتسجل', 'Viewing saved') : change ? L('تغيير ميعاد المعاينة', 'Change the viewing time') : L('حجز معاينة', 'Book a viewing')}
      description={lead ? lead.name : undefined}
      footer={saved ? <Button variant="secondary" onClick={onClose}>{L('تمام', 'Done')}</Button> : (
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>{L('إلغاء', 'Cancel')}</Button>
          <Button type="submit" form="book-viewing" loading={busy}>{change ? L('احفظ الميعاد الجديد', 'Save new time') : L('احجز', 'Book')}</Button>
        </>
      )}
    >
      {saved ? (
        <div className="vw-saved">
          <p className="vw-saved__when"><CircleCheckBig size={20} aria-hidden="true" />{new Date(`${saved.visitDate}T12:00`).toLocaleDateString(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' })} · {clockText(saved.visitTime, isAr)}</p>
          {phone && (
            <a className="ui-btn ui-btn--primary" href={`https://wa.me/${formatWhatsAppPhone(phone)}?text=${encodeURIComponent(viewingMessage(said, 'confirm', isAr))}`} target="_blank" rel="noopener noreferrer" onClick={() => { markWhatsAppOpened(said.lead, { viewing: said, step: 'sent', what: L('ميعاد المعاينة', 'the viewing time') }); onClose(); }}>
              <MessageCircle size={18} aria-hidden="true" />{L('ابعت الميعاد للعميل على واتساب', 'Send it to the client on WhatsApp')}
            </a>
          )}
          <div className="vw-saved__cal">
            <Button size="sm" variant="ghost" icon={<CalendarPlus size={16} aria-hidden="true" />} onClick={() => downloadIcsFile({ ...event, filename: `viewing-${saved.visitDate}.ics` })}>{L('ضيفه لتقويم الموبايل', 'Add to phone calendar')}</Button>
            <a className="ui-btn ui-btn--ghost ui-btn--sm" href={getGoogleCalendarUrl(event)} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} aria-hidden="true" />{L('تقويم Google', 'Google Calendar')}</a>
          </div>
        </div>
      ) : (
        <form id="book-viewing" className="vw-form" onSubmit={submit} noValidate>
          {!leadProp && (picked ? (
            <p className="vw-form__who">{picked.name}<Button size="sm" variant="ghost" onClick={() => { setPicked(null); setForm(null); }}>{L('غيّر العميل', 'Change')}</Button></p>
          ) : (
            <div className="vw-form__find">
              <Input label={L('العميل', 'Client')} value={query} placeholder={L('اسم أو تليفون', 'Name or phone')} autoComplete="off" onChange={(e) => setQuery(e.target.value)} />
              {query.trim().length > 1 && (
                <ul>
                  {quickLeadSearch(leads, query, 6).map((l) => <li key={l.id}><button type="button" onClick={() => { setPicked(l); setForm(null); setError(''); }}>{l.name || L('عميل بدون اسم', 'Unnamed')}</button></li>)}
                  {quickLeadSearch(leads, query, 1).length === 0 && <li className="vw-form__none">{L('مفيش عميل بالاسم ده في القايمة. افتح ملفه من «العملاء» واحجز من هناك.', 'Not in the list. Open them in Clients and book from there.')}</li>}
                </ul>
              )}
            </div>
          ))}
          {wished && !change && <p className="vw-form__wish">{L(`العميل طلب: ${wished}${slot ? ` · ${slot.ar}` : ''}`, `Client asked for: ${wished}${slot ? ` · ${slot.en}` : ''}`)}</p>}
          <Select label={L('العقار', 'Property')} value={f.propertyId} onChange={(e) => set({ propertyId: e.target.value })} options={[{ value: '', label: L('مكان مش في المحفظة', 'Not in the portfolio') }, ...listings.map((p) => ({ value: String(p.id), label: `${unitDisplayCode(p)} — ${(isAr ? p.title_ar : p.title_en) || p.title_ar || ''}` }))]} />
          <div className="vw-form__when">
            <Input label={L('اليوم', 'Day')} type="date" min={dayKeyFrom()} value={f.day} onChange={(e) => set({ day: e.target.value })} />
            <Input label={L('الساعة', 'Time')} type="time" value={f.time} onChange={(e) => set({ time: e.target.value })} />
          </div>
          {mayAssign && <Select label={L('مين هيروح مع العميل', 'Who goes with the client')} value={f.withUid} onChange={(e) => set({ withUid: e.target.value })} options={people.map((p) => ({ value: p.uid, label: p.name || p.uid }))} />}
          <Input label={L('نقطة اللقاء', 'Meeting point')} maxLength={120} value={f.place} onChange={(e) => set({ place: e.target.value })} hint={L('بتتكتب في رسالة العميل', 'Shown in the client’s message')} />
          <Textarea label={L('ملاحظة للفريق', 'Note for the team')} rows={2} maxLength={400} value={f.notes} onChange={(e) => set({ notes: e.target.value })} />
          {busyThen.length > 0 && (
            <div className="vw-form__clash" role="status">
              <AlertTriangle size={18} aria-hidden="true" />
              <p>{busyThen.map((v) => L(`${v.propertyId && v.propertyId === f.propertyId ? 'نفس العقار' : v.assigneeName || 'نفس الموظف'} عنده معاينة ${clockText(v.time)} مع ${v.name}`, `${v.assigneeName || 'Same person'} has a viewing at ${clockText(v.time, false)} with ${v.name}`)).join('. ')}. {L('تقدر تكمّل لو قاصد.', 'You can still book.')}</p>
            </div>
          )}
          {error && <p className="vw-form__error" role="alert">{error}</p>}
          {lead && <Button className="vw-form__inspect" variant="ghost" size="sm" icon={<FileText size={16} aria-hidden="true" />} onClick={() => setInspect(true)}>{L('استمارة الفحص والتثمين', 'Inspection & valuation form')}</Button>}
        </form>
      )}
    </Modal>
  );
}
