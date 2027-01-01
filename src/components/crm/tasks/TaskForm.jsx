import { useMemo, useState } from 'react';
import { Plus, Users, X, Search } from 'lucide-react';
import { addTask } from '../../../firebaseLazy';
import {
  PRIORITIES, KINDS, DUE_PRESETS, TEMPLATES, RECURRENCE_OPTIONS, kindNeedsLead,
  buildTask, taskProblem, dueFromPreset, dayKeyFrom, formatTaskNote
} from '../../../utils/tasks';
import { quickLeadSearch } from '../../../utils/crmLeadViews';
import { getAreas } from '../../../utils/areasData';
import AreaOptions from '../../common/AreaOptions';

const allAreas = getAreas();

/**
 * Task Creation Form (Exported for LeadTasks compatibility)
 */
export default function TaskForm({
  isAr, me, members = [], canAssign = false, defaultAssigneeUid = '', defaultPriority = 'normal', defaultArea = '',
  lead = null, leads = [], onAdded, triggerToast, compact = false, startWithNote = false
}) {
  const [title, setTitle] = useState('');
  const [preset, setPreset] = useState('today');
  const [customDay, setCustomDay] = useState('');
  const [time, setTime] = useState('');
  const [priority, setPriority] = useState(defaultPriority || 'normal');
  const [kind, setKind] = useState('call');
  const [area, setArea] = useState(defaultArea || lead?.area || '');
  const [recurrence, setRecurrence] = useState('none');
  const [note, setNote] = useState('');
  const [showNote, setShowNote] = useState(startWithNote);
  const [assigneeUid, setAssigneeUid] = useState(defaultAssigneeUid || '');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(!compact);
  const [leadQuery, setLeadQuery] = useState('');
  const [pickedLead, setPickedLead] = useState(null);
  const effectiveLead = lead || pickedLead;
  const leadResults = useMemo(() => (lead ? [] : quickLeadSearch(leads, leadQuery)), [lead, leads, leadQuery]);
  // A call/WhatsApp/viewing task is never truly client-less; linking is required for those kinds only
  const needsLead = !lead && kindNeedsLead(kind) && !pickedLead;

  // Picking a client fills the area from their file, same as a lead-context task - unless the area
  // was already set some other way, in which case it is left as is
  const pickLead = (l) => {
    setPickedLead(l);
    setLeadQuery('');
    if (l.area && !area) setArea(l.area);
  };

  const applyTemplate = (tpl) => {
    const who = effectiveLead?.name ? ` — ${String(effectiveLead.name).split(' ').slice(0, 2).join(' ')}` : '';
    setTitle(`${tpl.ar}${who}`.slice(0, 140));
    setKind(tpl.kind);
    setPriority(tpl.priority);
    setPreset(tpl.due);
  };

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (needsLead) {
      triggerToast?.(isAr ? 'المهمة دي لازم تتربط بعميل (اتصال/واتساب/معاينة)' : 'This kind of task needs a linked client', 'error');
      return;
    }
    const day = preset === 'custom' ? customDay : dueFromPreset(preset);
    const assignee = canAssign && assigneeUid ? members.find((m) => m.uid === assigneeUid) : null;
    const formattedNote = formatTaskNote(note, [], recurrence);
    const payload = buildTask({ title, note: formattedNote, dueAt: day && time ? `${day}T${time}` : day, priority, kind, lead: effectiveLead, area, assignee, me });
    if (!payload) {
      triggerToast?.(taskProblem({ title, dueAt: day && time ? `${day}T${time}` : day, assignee, me }, isAr) || (isAr ? 'اكتب المهمة الأول' : 'Write the task first'), 'error');
      return;
    }
    setBusy(true);
    const id = await addTask(payload);
    setBusy(false);
    if (!id) {
      triggerToast?.(isAr ? 'المهمة ماتحفظتش، جرّب تاني' : 'The task was not saved', 'error');
      return;
    }
    setTitle(''); setTime(''); setPriority('normal'); setArea(''); setRecurrence('none'); setNote(''); setShowNote(startWithNote);
    if (!lead) { setPickedLead(null); setLeadQuery(''); }
    if (compact) setOpen(false);
    triggerToast?.(payload.assigneeUid !== payload.createdBy
      ? (isAr ? `اتكلّف ${payload.assigneeName || 'زميلك'} بالمهمة` : 'Assigned')
      : (isAr ? 'تمت إضافة المهمة بنجاح' : 'Task added'), 'success');
    onAdded?.(id);
  };

  if (compact && !open) {
    return (
      <button type="button" className="ui-btn ui-btn--secondary ui-btn--sm" onClick={() => setOpen(true)}>
        <Plus size={14} aria-hidden="true" />{isAr ? 'أضف مهمة' : 'Add task'}
      </button>
    );
  }

  return (
    <form className={`tk-form ${startWithNote ? 'tk-form--quick' : ''}`} onSubmit={submit}>
      <div className="tk-chips tk-templates" role="group" aria-label={isAr ? 'مهام جاهزة' : 'Quick starts'}>
        {TEMPLATES.map((tpl) => <button key={tpl.id} type="button" onClick={() => applyTemplate(tpl)}>{tpl.ar}</button>)}
      </div>
      <input
        className="tk-input"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={140}
        placeholder={effectiveLead ? (isAr ? `مهمة لـ ${effectiveLead.name || 'العميل'}: اتصل، ابعت الكتالوج…` : 'Task for this client') : (isAr ? 'اكتب المهمة: اتصل، جهّز العقد، صوّر الوحدة…' : 'Write the task')}
        aria-label={isAr ? 'المهمة' : 'Task'}
      />
      {!lead && leads.length > 0 && (
        pickedLead ? (
          <div className="tk-lead-picked">
            <Users size={14} aria-hidden="true" />
            <span>{pickedLead.name || (isAr ? 'عميل' : 'Client')}</span>
            <button type="button" onClick={() => setPickedLead(null)} aria-label={isAr ? 'إلغاء ربط العميل' : 'Unlink client'}><X size={13} aria-hidden="true" /></button>
          </div>
        ) : (
          <div className="tk-lead-search">
            <label className={`tk-lead-search__input ${needsLead ? 'is-required' : ''}`}>
              <Search size={14} aria-hidden="true" />
              <input
                type="text"
                value={leadQuery}
                onChange={(e) => setLeadQuery(e.target.value)}
                placeholder={needsLead ? (isAr ? 'اربط بعميل (لازم للاتصال/واتساب/معاينة): اسم أو تليفون' : 'Link to a client (required): name or phone') : (isAr ? 'اربط بعميل (اختياري): اسم أو تليفون' : 'Link to a client (optional): name or phone')}
                aria-label={isAr ? 'اربط بعميل' : 'Link to a client'}
                aria-required={needsLead}
              />
            </label>
            {needsLead && <small className="tk-lead-search__hint">{isAr ? 'لازم تحدد العميل قبل ما تضيف المهمة' : 'Pick a client before adding the task'}</small>}
            {leadResults.length > 0 && (
              <ul className="tk-lead-search__results">
                {leadResults.map((l) => (
                  <li key={l.id}>
                    <button type="button" onClick={() => pickLead(l)}>
                      <strong>{l.name}</strong>
                      {l.phone && <span>{l.phone}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )
      )}
      <div className="tk-chips" role="group" aria-label={isAr ? 'الميعاد' : 'When'}>
        {DUE_PRESETS.map((p) => (
          <button key={p.id} type="button" className={preset === p.id ? 'is-on' : ''} aria-pressed={preset === p.id} onClick={() => setPreset(p.id)}>{isAr ? p.ar : p.en}</button>
        ))}
        <button type="button" className={preset === 'custom' ? 'is-on' : ''} aria-pressed={preset === 'custom'} onClick={() => setPreset('custom')}>{isAr ? 'تاريخ تاني' : 'Pick a day'}</button>
      </div>
      <div className="tk-row-fields">
        {preset === 'custom' && <input type="date" className="tk-input" value={customDay} min={dayKeyFrom()} onChange={(e) => setCustomDay(e.target.value)} aria-label={isAr ? 'اليوم' : 'Day'} />}
        <input type="time" className="tk-input" value={time} onChange={(e) => setTime(e.target.value)} aria-label={isAr ? 'الساعة' : 'Time'} />
        <select className="ui-select tk-input" value={priority} onChange={(e) => setPriority(e.target.value)} aria-label={isAr ? 'الأولوية' : 'Priority'}>
          {PRIORITIES.map((p) => <option key={p.id} value={p.id}>{isAr ? p.ar : p.en}</option>)}
        </select>
        <select className="ui-select tk-input" value={kind} onChange={(e) => setKind(e.target.value)} aria-label={isAr ? 'النوع' : 'Kind'}>
          {KINDS.map((k) => <option key={k.id} value={k.id}>{isAr ? k.ar : k.en}</option>)}
        </select>
        {!startWithNote && <select className="ui-select tk-input" value={area} onChange={(e) => setArea(e.target.value)} aria-label={isAr ? 'المنطقة' : 'Area'}>
          <option value="">{isAr ? 'المنطقة (اختياري)' : 'Area (optional)'}</option>
          <AreaOptions areas={allAreas} isAr={isAr} />
        </select>}
        {!startWithNote && <select className="ui-select tk-input" value={recurrence} onChange={(e) => setRecurrence(e.target.value)} aria-label={isAr ? 'التكرار' : 'Recurrence'}>
          {RECURRENCE_OPTIONS.map((r) => <option key={r.id} value={r.id}>{isAr ? r.ar : r.en}</option>)}
        </select>}
        {canAssign && members.length > 0 && (
          <select className="ui-select tk-input" value={assigneeUid} onChange={(e) => setAssigneeUid(e.target.value)} aria-label={isAr ? 'المسؤول' : 'Assign to'}>
            <option value="">{isAr ? 'ليا أنا' : 'Me'}</option>
            {members.filter((m) => m.uid).map((m) => <option key={m.uid} value={m.uid}>{m.name || m.email || m.uid}</option>)}
          </select>
        )}
      </div>
      {showNote ? (
        <textarea className="tk-input tk-textarea" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder={isAr ? 'التفاصيل (اختياري)' : 'Details (optional)'} aria-label={isAr ? 'ملاحظة' : 'Note'} />
      ) : (
        <button type="button" className="tk-link" onClick={() => setShowNote(true)}>{isAr ? '+ أضف ملاحظة' : '+ Add note'}</button>
      )}
      <div className="tk-form-acts">
        <button type="submit" className="ui-btn ui-btn--primary ui-btn--sm" disabled={busy || needsLead}><Plus size={14} aria-hidden="true" />{isAr ? 'أضف' : 'Add'}</button>
        {compact && <button type="button" className="ui-btn ui-btn--ghost ui-btn--sm" onClick={() => setOpen(false)}>{isAr ? 'إلغاء' : 'Cancel'}</button>}
      </div>
    </form>
  );
}
