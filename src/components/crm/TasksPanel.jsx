import { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import {
  CheckCircle2, Circle, Clock, Trash2, Plus, Users, ListChecks, ChevronDown, Phone,
  MessageSquare, Search, CalendarClock, X, Send, Repeat, ShieldAlert,
  Check, List, LayoutGrid, ExternalLink, Calendar, SlidersHorizontal,
  MapPin, Map as MapIcon
} from 'lucide-react';
import { useTasks } from '../../hooks/useTasks';
import { addTask, updateTask, removeTask, fetchLeadById } from '../../firebaseLazy';
import {
  PRIORITIES, KINDS, DUE_PRESETS, TEMPLATES, SNOOZE_OPTIONS, RECURRENCE_OPTIONS, kindNeedsLead,
  buildTask, editPatch, taskProblem, groupTasks, groupTasksByArea, resolveTaskArea, dayProgress, filterTasks,
  dueFromPreset, dayKeyFrom, snoozed, completion, reopening, dueLabel,
  assignedByMe,
  daysLate, parseTaskNote, formatTaskNote, nextRecurringDue, checkSlaEscalations,
  bucketOf, taskEditLogText, taskDeleteLogText, archiveTaskPatch
} from '../../utils/tasks';
import { firstContactPatch, quickLeadSearch } from '../../utils/crmLeadViews';
import { auditContactUse } from '../../utils/contactAudit';
import { getAreas } from '../../utils/areasData';
import { shortAreaName } from '../../utils/areaLookup';
import AreaOptions from '../common/AreaOptions';
import { getGoogleCalendarUrl, downloadIcsFile } from '../../utils/calendarHelper';
import { useProperties } from '../../context/PropertiesContext';
import { MyGoals } from './GoalsPanel';
import MyActivity from './MyActivity';
import SilentLeads from './SilentLeads';
import TaskDoneFlow from './TaskDoneFlow';
import { logCancelled } from '../../utils/taskLog';
import Drawer from '../ui/Drawer';
import Modal from '../ui/Modal';
import { useConfirm } from '../ui';
import { selectableIds, pickState, toggleGroup, toTomorrow } from '../../utils/taskSelection';
import './tasks-panel.css';

const SECTIONS = [
  { id: 'overdue', ar: 'متأخرة', en: 'Overdue', tone: 'danger' },
  { id: 'today', ar: 'النهارده', en: 'Today', tone: 'primary' },
  { id: 'upcoming', ar: 'جاية', en: 'Upcoming', tone: 'neutral' },
  { id: 'nodate', ar: 'من غير ميعاد', en: 'No date', tone: 'neutral' }
];

const dayOnly = (v) => String(v || '').slice(0, 10);
const timeOnly = (v) => (String(v || '').length > 10 ? String(v).slice(11, 16) : '');
const allAreas = getAreas();
const areaLabel = (id, areas, isAr) => shortAreaName(areas.find((a) => a.id === id), areas, isAr) || id;

/** A checkbox for a group of tasks: ticked, empty, or partly ticked */
function GroupCheck({ state, onChange, label }) {
  const ref = useRef(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = state === 'some'; }, [state]);
  return <input ref={ref} type="checkbox" className="tk-checkbox" checked={state === 'all'} onChange={onChange} aria-label={label} />;
}

/**
 * 1-Click Interactive Priority Picker
 * Displays a sleek badge and opens a fast floating menu to switch priorities instantly.
 */
export function PriorityPicker({ priority = 'normal', isAr = true, onSelect, disabled = false }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  const current = PRIORITIES.find((p) => p.id === priority) || PRIORITIES[1];

  return (
    <div className="tk-priority-picker" ref={ref}>
      <button
        type="button"
        className={`tk-priority-badge is-${current.id}`}
        onClick={(e) => {
          e.stopPropagation();
          if (!disabled) setOpen((v) => !v);
        }}
        title={isAr ? 'اضغط لتغيير الأولوية فوراً' : 'Click to change priority'}
        aria-haspopup="true"
        aria-expanded={open}
      >
        <span className="tk-priority-dot" />
        <span className="tk-priority-label">{isAr ? current.ar : current.en}</span>
        <ChevronDown size={11} className="tk-priority-arrow" aria-hidden="true" />
      </button>

      {open && (
        <div className="tk-priority-menu" role="menu">
          <div className="tk-priority-menu__title">{isAr ? 'تغيير الأولوية فوراً:' : 'Change Priority:'}</div>
          {PRIORITIES.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`tk-priority-option is-${p.id} ${p.id === priority ? 'is-active' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
                onSelect(p.id);
              }}
              role="menuitem"
            >
              <span className="tk-priority-dot" />
              <span>{isAr ? p.ar : p.en}</span>
              {p.id === priority && <Check size={14} className="tk-priority-check" aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Fast Interactive Snooze Picker
 * Popover menu for quick rescheduling (tomorrow, 3 days, next week).
 */
export function SnoozePicker({ isAr = true, onSnooze, disabled = false }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  return (
    <div className="tk-priority-picker" ref={ref} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className="tk-action-btn"
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          if (!disabled) setOpen((v) => !v);
        }}
        title={isAr ? 'تأجيل الميعاد (خيارات سريعة)' : 'Snooze task'}
        aria-haspopup="true"
        aria-expanded={open}
      >
        <CalendarClock size={14} />
      </button>

      {open && (
        <div className="tk-priority-menu tk-priority-menu--narrow" role="menu">
          <div className="tk-priority-menu__title">{isAr ? 'تأجيل إلى:' : 'Snooze to:'}</div>
          {SNOOZE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className="tk-priority-option"
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
                onSnooze(opt.days);
              }}
              role="menuitem"
            >
              <span>{isAr ? opt.ar : opt.en}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Modern Task Detail Drawer
 * Opens smoothly on the side to show full task context, client details, notes, subtasks and priority editor.
 */
function TaskDetailDrawer({ open, onClose, task, lead, isAr, onSave, onDelete, onUpdatePriority, onOpenLead, onCall, onWhatsApp, canDelete }) {
  // This drawer stays mounted (only `open` toggles) so `task` is null between visits - every hook
  // below must run on every render regardless, or React loses track of hook order the first time
  // a task is opened. The early return comes after all of them.
  const parsed = useMemo(() => parseTaskNote(task?.note), [task?.note]);
  const [title, setTitle] = useState(task?.title || '');
  const [day, setDay] = useState(dayOnly(task?.dueAt));
  const [time, setTime] = useState(timeOnly(task?.dueAt));
  const [priority, setPriority] = useState(task?.priority || 'normal');
  const [kind, setKind] = useState(task?.kind || 'other');
  const [area, setArea] = useState(task?.area || '');
  const [recurrence, setRecurrence] = useState(parsed.recurrence || 'none');
  const [plainNote, setPlainNote] = useState(parsed.plainNote);
  const [checklist, setChecklist] = useState(parsed.checklist || []);
  const [newSubtask, setNewSubtask] = useState('');
  const [busy, setBusy] = useState(false);
  const [dateError, setDateError] = useState('');

  // The drawer stays mounted across tasks (it slides in/out instead of unmounting, so a key-based
  // remount would cut its close animation short) - its editable fields are deliberately reset here
  // whenever a different task opens.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!task) return;
    setTitle(task.title);
    setDay(dayOnly(task.dueAt));
    setTime(timeOnly(task.dueAt));
    setPriority(task.priority || 'normal');
    setKind(task.kind || 'other');
    setArea(task.area || '');
    setRecurrence(parsed.recurrence || 'none');
    setPlainNote(parsed.plainNote);
    setChecklist(parsed.checklist || []);
  }, [task, parsed]);
  /* eslint-enable react-hooks/set-state-in-effect */

  if (!task) return null;

  const handleAddSubtask = (e) => {
    e?.preventDefault();
    if (!newSubtask.trim()) return;
    setChecklist([...checklist, { id: `chk-${Date.now()}`, done: false, text: newSubtask.trim() }]);
    setNewSubtask('');
  };

  const handleToggleSubtask = (idx) => {
    setChecklist(checklist.map((item, i) => (i === idx ? { ...item, done: !item.done } : item)));
  };

  const handleRemoveSubtask = (idx) => {
    setChecklist(checklist.filter((_, i) => i !== idx));
  };

  const handleQuickPriority = (newPr) => {
    setPriority(newPr);
    onUpdatePriority?.(task.id, newPr);
  };

  const handleGoogleCal = () => {
    const url = getGoogleCalendarUrl({
      title: title || task.title,
      description: `${isAr ? 'للعميل: ' : 'Client: '}${task.leadName || ''}\n${plainNote || ''}`,
      location: area ? areaLabel(area, allAreas, isAr) : '',
      start: day && time ? `${day}T${time}` : day
    });
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleIcsDownload = () => {
    downloadIcsFile({
      title: title || task.title,
      description: `${isAr ? 'للعميل: ' : 'Client: '}${task.leadName || ''}\n${plainNote || ''}`,
      location: area ? areaLabel(area, allAreas, isAr) : '',
      start: day && time ? `${day}T${time}` : day,
      filename: `task-${task.id}.ics`
    });
  };

  const handleSave = async () => {
    setBusy(true);
    setDateError('');
    const finalNote = formatTaskNote(plainNote, checklist, recurrence);
    const newDueAt = day && time ? `${day}T${time}` : day;
    const patch = editPatch({
      title,
      dueAt: newDueAt,
      priority,
      kind,
      note: finalNote,
      area
    }, Date.now(), task.dueAt);
    if (patch) {
      await onSave(task, patch);
      onClose();
    } else if (day !== dayOnly(task.dueAt) && day < dayKeyFrom(Date.now())) {
      setDateError(isAr ? 'معاد الميعاد لازم يكون النهارده أو بعده' : 'The date must be today or later');
    }
    setBusy(false);
  };

  const hasPhone = Boolean(lead && (lead.phone || lead.whatsapp));

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={isAr ? 'تفاصيل المهمة' : 'Task Details'}
      description={task.leadName ? `${isAr ? 'العميل:' : 'Client:'} ${task.leadName}` : undefined}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: '12px' }}>
          {canDelete(task) && (
            <button
              type="button"
              className="ui-btn ui-btn--ghost ui-btn--sm"
              onClick={() => { onDelete(task); onClose(); }}
              style={{ color: 'var(--ui-danger)' }}
            >
              <Trash2 size={14} aria-hidden="true" /> {isAr ? 'حذف المهمة' : 'Delete'}
            </button>
          )}
          <div style={{ display: 'flex', gap: '8px', marginInlineStart: 'auto' }}>
            <button type="button" className="ui-btn ui-btn--ghost ui-btn--sm" onClick={onClose}>
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button type="button" className="ui-btn ui-btn--primary ui-btn--sm" disabled={busy} onClick={handleSave}>
              {isAr ? 'حفظ التعديلات' : 'Save Changes'}
            </button>
          </div>
        </div>
      }
    >
      <div className="tk-drawer-content">
        {/* Title Field */}
        <div className="tk-drawer-section">
          <label className="tk-drawer-label">{isAr ? 'عنوان المهمة' : 'Task Title'}</label>
          <input
            className="tk-drawer-title-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={140}
            placeholder={isAr ? 'اكتب عنوان المهمة...' : 'Task title...'}
          />
        </div>

        {/* Priority Selector with 1-Click Buttons */}
        <div className="tk-drawer-section">
          <label className="tk-drawer-label">{isAr ? 'درجة الأولوية' : 'Priority Level'}</label>
          <div className="tk-priority-group">
            {PRIORITIES.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`tk-priority-btn is-${p.id} ${priority === p.id ? 'is-active' : ''}`}
                onClick={() => handleQuickPriority(p.id)}
              >
                <span className="tk-priority-dot" />
                <span>{isAr ? p.ar : p.en}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Client Context Box */}
        {lead && (
          <div className="tk-client-context">
            <div className="tk-client-context__top">
              <span className="tk-client-context__name">{lead.name || task.leadName}</span>
              <button
                type="button"
                className="ui-btn ui-btn--ghost ui-btn--xs"
                onClick={() => onOpenLead(lead.id)}
                style={{ color: 'var(--ui-primary)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
              >
                <ExternalLink size={12} /> {isAr ? 'فتح ملف العميل' : 'Open profile'}
              </button>
            </div>
            <div className="tk-client-context__meta">
              {lead.phone && <span>📞 {lead.phone}</span>}
              {lead.area && <span>📍 {lead.area}</span>}
              {lead.budget && <span>💰 {lead.budget}</span>}
              {lead.status && <span>🏷️ {lead.status}</span>}
            </div>
            {hasPhone && (
              <div className="tk-client-context__acts">
                <a
                  className="tk-action-btn is-call"
                  href={`tel:${String(lead.phone || lead.whatsapp).replace(/[^0-9+]/g, '')}`}
                  onClick={() => onCall(lead)}
                  title={isAr ? 'اتصال بالعميل' : 'Call'}
                >
                  <Phone size={14} />
                </a>
                <button
                  type="button"
                  className="tk-action-btn is-wa"
                  onClick={() => onWhatsApp(lead)}
                  title={isAr ? 'مراسلة واتساب' : 'WhatsApp'}
                >
                  <MessageSquare size={14} />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Due Date & Time */}
        <div className="tk-drawer-section">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
            <label className="tk-drawer-label" style={{ margin: 0 }}>{isAr ? 'الميعاد والوقت' : 'Due Date & Time'}</label>
            <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
              {DUE_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="ui-btn ui-btn--ghost ui-btn--xs tk-due-preset-btn"
                  onClick={() => setDay(dueFromPreset(p.id))}
                >
                  {isAr ? p.ar : p.en}
                </button>
              ))}
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            <input
              type="date"
              className="tk-input"
              value={day}
              onChange={(e) => setDay(e.target.value)}
              aria-label={isAr ? 'اليوم' : 'Day'}
            />
            <input
              type="time"
              className="tk-input"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              aria-label={isAr ? 'الساعة' : 'Time'}
            />
          </div>
          {dateError && <p className="tk-date-error">{dateError}</p>}
        </div>

        {/* Calendar Sync (Google & Phone) */}
        {day && (
          <div className="tk-drawer-section">
            <label className="tk-drawer-label">{isAr ? 'مزامنة مع التقويم الشخصي' : 'Calendar Sync'}</label>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="ui-btn ui-btn--secondary ui-btn--xs"
                onClick={handleGoogleCal}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                title={isAr ? 'إضافة إلى تقويم Google' : 'Add to Google Calendar'}
              >
                <Calendar size={13} /> {isAr ? 'تقويم Google' : 'Google Calendar'}
              </button>
              <button
                type="button"
                className="ui-btn ui-btn--secondary ui-btn--xs"
                onClick={handleIcsDownload}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                title={isAr ? 'تنزيل ملف .ics لتقويم الهاتف' : 'Download .ics for Phone'}
              >
                <ExternalLink size={13} /> {isAr ? 'تقويم الهاتف (.ics)' : 'Phone (.ics)'}
              </button>
            </div>
          </div>
        )}

        {/* Kind & Recurrence */}
        <div className="tk-drawer-section">
          <label className="tk-drawer-label">{isAr ? 'النوع والتكرار' : 'Kind & Recurrence'}</label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            <select className="tk-input" value={kind} onChange={(e) => setKind(e.target.value)}>
              {KINDS.map((k) => <option key={k.id} value={k.id}>{isAr ? k.ar : k.en}</option>)}
            </select>
            <select className="tk-input" value={recurrence} onChange={(e) => setRecurrence(e.target.value)}>
              {RECURRENCE_OPTIONS.map((r) => <option key={r.id} value={r.id}>{isAr ? r.ar : r.en}</option>)}
            </select>
          </div>
        </div>

        {/* Area / Geographical Location */}
        <div className="tk-drawer-section">
          <label className="tk-drawer-label">{isAr ? 'المنطقة الجغرافية' : 'Area / Location'}</label>
          <select
            className="tk-input"
            value={area}
            onChange={(e) => setArea(e.target.value)}
            aria-label={isAr ? 'المنطقة' : 'Area'}
          >
            <option value="">{isAr ? 'بدون تحديد منطقة' : 'No area specified'}</option>
            <AreaOptions areas={allAreas} isAr={isAr} />
          </select>
        </div>

        {/* Checklist Subtasks */}
        <div className="tk-checklist">
          <div className="tk-checklist__head">
            <span>{isAr ? 'المهام الفرعية (Checklist)' : 'Subtasks'}</span>
            <span>{checklist.filter((c) => c.done).length} / {checklist.length}</span>
          </div>
          {checklist.length > 0 && (
            <ul className="tk-checklist__items">
              {checklist.map((item, idx) => (
                <li key={item.id || idx} className={`tk-chk-item ${item.done ? 'is-done' : ''}`}>
                  <input
                    type="checkbox"
                    checked={item.done}
                    onChange={() => handleToggleSubtask(idx)}
                    aria-label={item.text}
                  />
                  <span>{item.text}</span>
                  <button type="button" onClick={() => handleRemoveSubtask(idx)} aria-label={isAr ? 'حذف' : 'Remove'}>
                    <X size={12} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="tk-chk-add">
            <input
              type="text"
              value={newSubtask}
              onChange={(e) => setNewSubtask(e.target.value)}
              placeholder={isAr ? '+ أضف بنداً فرعياً...' : '+ Add subtask...'}
              onKeyDown={(e) => { if (e.key === 'Enter') handleAddSubtask(e); }}
            />
            <button type="button" className="ui-btn ui-btn--secondary ui-btn--xs" onClick={handleAddSubtask}>
              {isAr ? 'أضف' : 'Add'}
            </button>
          </div>
        </div>

        {/* Notes */}
        <div className="tk-drawer-section">
          <label className="tk-drawer-label">{isAr ? 'الملاحظات' : 'Notes'}</label>
          <textarea
            className="tk-input tk-textarea"
            rows={3}
            maxLength={1000}
            value={plainNote}
            onChange={(e) => setPlainNote(e.target.value)}
            placeholder={isAr ? 'اكتب ملاحظات تفصيلية للمهمة...' : 'Write notes...'}
          />
        </div>
      </div>
    </Drawer>
  );
}

/**
 * Modern Task Row (Card in List View)
 */
function TaskCard({
  t, lead, isAr, team, onTick, onMove, onUpdatePriority, onOpenDetail, onCall, onWhatsApp,
  isSelected, onToggleSelect, now
}) {
  const done = t.status === 'done';
  const hasPhone = Boolean(lead && (lead.phone || lead.whatsapp));
  const late = daysLate(t, now);
  const parsed = useMemo(() => parseTaskNote(t.note), [t.note]);
  const chkDone = parsed.checklist.filter((c) => c.done).length;

  return (
    <li
      className={`tk-card ${done ? 'is-done' : ''} ${isSelected ? 'is-selected' : ''}`}
      onClick={() => onOpenDetail(t)}
    >
      <div className="tk-card__select" onClick={(e) => e.stopPropagation()}>
        {!done && (
          <input
            type="checkbox"
            className="tk-checkbox"
            checked={isSelected}
            onChange={() => onToggleSelect(t.id)}
            aria-label={isAr ? `تحديد: ${t.title}` : `Select: ${t.title}`}
          />
        )}
      </div>

      {/* Main Content */}
      <div className="tk-card__body">
        <div className="tk-card__header-row">
          <span className="tk-card__title">{t.title}</span>

          {/* 1-Click Interactive Priority Switcher */}
          <PriorityPicker
            priority={t.priority || 'normal'}
            isAr={isAr}
            onSelect={(newPr) => onUpdatePriority(t.id, newPr)}
            disabled={done}
          />
        </div>

        <div className="tk-card__meta-row">
          {/* Due Time */}
          <span className={`tk-meta-pill is-due ${late ? 'is-due-late' : ''}`}>
            <Clock size={11} aria-hidden="true" />
            {late ? (isAr ? `متأخرة ${late === 1 ? 'يوم' : `${late} يوم`}` : `${late}d late`) : dueLabel(t, isAr, now)}
          </span>

          {/* Client Tag */}
          {t.leadName && (
            <span className="tk-meta-pill is-client">
              👤 {t.leadName}
            </span>
          )}

          {/* Area Tag */}
          {t.area && (
            <span className="tk-meta-pill is-area">
              <MapPin size={11} aria-hidden="true" />
              {areaLabel(t.area, allAreas, isAr)}
            </span>
          )}

          {/* Subtasks Progress */}
          {parsed.checklist.length > 0 && (
            <span className="tk-meta-pill">
              <ListChecks size={11} /> {chkDone}/{parsed.checklist.length}
            </span>
          )}

          {/* Recurrence */}
          {parsed.recurrence && parsed.recurrence !== 'none' && (
            <span className="tk-meta-pill">
              <Repeat size={11} />
            </span>
          )}

          {/* Assignee if in Team View */}
          {team && t.assigneeName && (
            <span className="tk-meta-pill" style={{ background: 'var(--ui-primary-tint)', color: 'var(--ui-primary)' }}>
              {t.assigneeName}
            </span>
          )}
        </div>
      </div>

      {/* Actions (Call, WhatsApp, Details) */}
      <div className="tk-card__actions" onClick={(e) => e.stopPropagation()}>
        {hasPhone && !done && (
          <a
            className="tk-action-btn is-call"
            href={`tel:${String(lead.phone || lead.whatsapp).replace(/[^0-9+]/g, '')}`}
            onClick={() => onCall(lead)}
            title={isAr ? `اتصال بـ ${t.leadName || 'العميل'}` : 'Call'}
          >
            <Phone size={14} />
          </a>
        )}
        {hasPhone && !done && (
          <button
            type="button"
            className="tk-action-btn is-wa"
            onClick={() => onWhatsApp(lead)}
            title={isAr ? `واتساب ${t.leadName || 'العميل'}` : 'WhatsApp'}
          >
            <MessageSquare size={14} />
          </button>
        )}
        {!done && (
          <SnoozePicker
            isAr={isAr}
            onSnooze={(days) => onMove(t, days)}
          />
        )}
        <button
          type="button"
          className="tk-card__tick"
          onClick={() => onTick(t)}
          title={done ? (isAr ? 'إعادة فتح' : 'Reopen') : (isAr ? 'تم' : 'Done')}
          aria-label={done ? (isAr ? 'إعادة فتح' : 'Reopen') : (isAr ? 'إنجاز' : 'Done')}
        >
          {done ? <CheckCircle2 size={22} /> : <Circle size={22} />}
        </button>
      </div>
    </li>
  );
}

/**
 * Priority Board (Kanban Columns by Priority)
 * Offers direct visual overview, quick transitions, and drag-and-drop between priority lanes.
 */
function TaskPriorityBoard({ tasks = [], getLead, isAr, onTick, onUpdatePriority, onOpenDetail, onCall, onQuickAdd, now }) {
  const [dragOverCol, setDragOverCol] = useState(null);

  const columns = [
    { id: 'high', title: isAr ? 'عاجلة' : 'High Priority', dotColor: 'var(--ui-danger)' },
    { id: 'normal', title: isAr ? 'عادية' : 'Normal Priority', dotColor: 'var(--ui-info)' },
    { id: 'low', title: isAr ? 'منخفضة' : 'Low Priority', dotColor: 'var(--ui-text-3)' },
    { id: 'done', title: isAr ? 'منجزة' : 'Done', dotColor: 'var(--ui-success)' }
  ];

  const handleDropOnCol = (e, targetColId) => {
    e.preventDefault();
    setDragOverCol(null);
    const taskId = e.dataTransfer.getData('text/plain');
    if (!taskId) return;

    if (targetColId === 'done') {
      const target = tasks.find((t) => t.id === taskId);
      if (target && target.status !== 'done') onTick(target);
    } else {
      onUpdatePriority(taskId, targetColId);
    }
  };

  return (
    <div className="tk-board">
      {columns.map((col) => {
        const colTasks = tasks.filter((t) => {
          if (col.id === 'done') return t.status === 'done';
          return t.status !== 'done' && (t.priority === col.id || (!t.priority && col.id === 'normal'));
        });

        const isOver = dragOverCol === col.id;

        return (
          <div
            key={col.id}
            className={`tk-board-col is-${col.id} ${isOver ? 'is-drag-over' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              if (dragOverCol !== col.id) setDragOverCol(col.id);
            }}
            onDragLeave={() => {
              if (dragOverCol === col.id) setDragOverCol(null);
            }}
            onDrop={(e) => handleDropOnCol(e, col.id)}
          >
            <div className="tk-board-col__head">
              <span className="tk-board-col__title">
                <span className="tk-priority-dot" style={{ background: col.dotColor }} />
                {col.title}
              </span>
              <span className="tk-board-col__count">{colTasks.length}</span>
              {col.id !== 'done' && (
                <button
                  type="button"
                  className="tk-board-col__add-btn"
                  onClick={() => onQuickAdd?.(col.id)}
                  title={isAr ? `إضافة مهمة ${col.title}` : `Add ${col.title} task`}
                  aria-label={isAr ? `إضافة مهمة ${col.title}` : `Add ${col.title} task`}
                >
                  <Plus size={13} />
                </button>
              )}
            </div>

            <div className="tk-board-stack">
              {colTasks.length === 0 ? (
                <div className="tk-board-empty">
                  {isOver ? (isAr ? 'أفلت المهمة هنا' : 'Drop task here') : (isAr ? 'لا توجد مهام' : 'No tasks')}
                </div>
              ) : (
                colTasks.map((t) => {
                  const lead = t.leadId ? getLead(t.leadId) : null;
                  const hasPhone = Boolean(lead && (lead.phone || lead.whatsapp));

                  return (
                    <div
                      key={t.id}
                      className="tk-board-card"
                      draggable={t.status !== 'done'}
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', t.id);
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onClick={() => onOpenDetail(t)}
                    >
                      <div className="tk-board-card__top">
                        <button
                          type="button"
                          className="tk-card__tick"
                          onClick={(e) => { e.stopPropagation(); onTick(t); }}
                          aria-label={isAr ? 'إنجاز' : 'Done'}
                        >
                          {t.status === 'done' ? <CheckCircle2 size={18} /> : <Circle size={18} />}
                        </button>
                        <span className="tk-board-card__title" style={{ textDecoration: t.status === 'done' ? 'line-through' : 'none' }}>
                          {t.title}
                        </span>
                      </div>

                      {t.leadName && (
                        <div className="tk-board-card__lead">
                          👤 {t.leadName}
                        </div>
                      )}

                      {t.area && (
                        <div className="tk-board-card__area">
                          <MapPin size={10} /> {areaLabel(t.area, allAreas, isAr)}
                        </div>
                      )}

                      <div className="tk-board-card__bottom" onClick={(e) => e.stopPropagation()}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          <Clock size={11} /> {dueLabel(t, isAr, now)}
                        </span>

                        {t.status !== 'done' && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <PriorityPicker
                              priority={t.priority || 'normal'}
                              isAr={isAr}
                              onSelect={(newPr) => onUpdatePriority(t.id, newPr)}
                            />
                            {hasPhone && (
                              <button
                                type="button"
                                className="tk-action-btn is-call"
                                style={{ width: 26, height: 26 }}
                                onClick={() => onCall(lead)}
                                title={isAr ? 'اتصال' : 'Call'}
                              >
                                <Phone size={12} />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Task Creation Form (Exported for LeadTasks compatibility)
 */
export function TaskForm({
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
  // defaultPriority/defaultArea/lead only ever change together with this component being remounted
  // (the Add Task modal unmounts its body on close; the drawer's compact form is keyed by lead.id),
  // so the useState initializers above already pick up a fresh value - no sync effect needed.
  // Only shown when the caller didn't already fix the task to one client (e.g. the general «مهامي»
  // add-task form, not a client's own drawer): search a client by name or phone and link the task to them.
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

/**
 * Main Tasks Panel Component
 */
export default function TasksPanel({
  leads = [],
  properties = [],
  members = [],
  me,
  canManage = false,
  lang = 'ar',
  triggerToast,
  onOpenLead,
  onUpdateLead,
  onWhatsApp,
  leadsHasMore = false
}) {
  const isAr = lang === 'ar';
  const { tasks, ready } = useTasks();
  const confirm = useConfirm();

  // Resolve properties catalog (from prop or context fallback)
  let contextProps = [];
  try {
    const ctx = useProperties();
    if (ctx?.properties) contextProps = ctx.properties;
  } catch {
    // optional fallback
  }
  const allProperties = properties && properties.length > 0 ? properties : contextProps;

  // ?sla=1 (the manager push's link) jumps straight to the team's critical-tasks-only view,
  // instead of landing on "مهامي" and leaving the manager to find team view + the red chip themselves
  const wantsSlaDeepLink = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('sla') === '1';

  // View state
  const [view, setView] = useState(wantsSlaDeepLink ? 'team' : 'mine'); // 'mine' | 'assigned' | 'team'
  const [viewMode, setViewMode] = useState('list'); // 'list' | 'board' | 'area'
  const [priorityFilter, setPriorityFilter] = useState(''); // '' | 'high' | 'normal' | 'low'
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [person, setPerson] = useState('');
  const [areaFilter, setAreaFilter] = useState('');
  const [defaultAddPriority, setDefaultAddPriority] = useState('normal');

  // Modals & Drawers
  const [activeTask, setActiveTask] = useState(null); // Task detail drawer
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [flowTask, setFlowTask] = useState(null);
  // What is picked, and for which screen: another tab, view or filter starts empty
  const [selection, setSelection] = useState({ key: '', ids: [] });
  const [showFilters, setShowFilters] = useState(false);
  const [slaOnly, setSlaOnly] = useState(wantsSlaDeepLink);
  const [showAuxTools, setShowAuxTools] = useState(false);

  // Time ticker
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  // Lead mapping & async fetcher (declared early for task enrichment)
  const [extraLeads, setExtraLeads] = useState(new Map());
  const leadById = useMemo(() => new Map(leads.map((l) => [String(l.id), l])), [leads]);
  const getLead = useCallback((id) => {
    if (!id) return null;
    return leadById.get(String(id)) || extraLeads.get(String(id)) || null;
  }, [leadById, extraLeads]);

  useEffect(() => {
    const missingIds = Array.from(
      new Set(
        tasks
          .filter((t) => t.leadId && !leadById.has(String(t.leadId)) && !extraLeads.has(String(t.leadId)))
          .map((t) => String(t.leadId))
      )
    ).slice(0, 50);
    if (missingIds.length === 0) return;
    let cancelled = false;
    Promise.all(missingIds.map((id) => fetchLeadById(id))).then((results) => {
      if (cancelled) return;
      setExtraLeads((prev) => {
        const next = new Map(prev);
        results.forEach((res) => {
          if (res.status === 'ok' && res.lead) next.set(String(res.lead.id), res.lead);
        });
        return next;
      });
    });
    return () => { cancelled = true; };
  }, [tasks, leadById, extraLeads]);

  const scopeUid = view === 'mine' ? me?.uid : undefined;
  const rawMine = useMemo(() => {
    if (view === 'team') return tasks;
    if (view === 'assigned') return assignedByMe(tasks, me?.uid);
    return tasks.filter((t) => t.assigneeUid === me?.uid);
  }, [tasks, view, me?.uid]);

  // Enrich tasks: resolve area from the property, lead inquiry, or listing
  const mine = useMemo(() => {
    return rawMine.map((t) => {
      const resolvedArea = resolveTaskArea(t, { getLead, properties: allProperties, areas: allAreas });
      return resolvedArea ? { ...t, area: resolvedArea } : t;
    });
  }, [rawMine, getLead, allProperties]);

  const shown = useMemo(() => {
    return filterTasks(mine, {
      q,
      kind,
      priority: priorityFilter,
      assignee: view === 'mine' ? '' : person,
      area: areaFilter,
      areas: allAreas
    });
  }, [mine, q, kind, priorityFilter, person, areaFilter, view]);

  const progress = useMemo(() => dayProgress(mine, scopeUid, now), [mine, scopeUid, now]);
  const progressPercent = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;
  // Scoped to `mine` (the active tab - مهامي/كلفت بيها/كل الفريق), same as every count around it
  // (كل الأولويات, عاجلة...). Counting the whole team's `tasks` regardless of tab made this banner
  // contradict the "عاجلة: 0" pill right under it whenever the viewer wasn't on the team-wide tab.
  const slaStatus = useMemo(() => checkSlaEscalations(mine, leads, now), [mine, leads, now]);
  const lateCritical = useMemo(() => new Set(slaStatus.escalatedTasks.filter((t) => t.severity === 'critical').map((t) => t.id)), [slaStatus]);
  // The red chip shows exactly the tasks it counts
  const onlyLate = slaOnly && lateCritical.size > 0;
  const listed = useMemo(() => (onlyLate ? shown.filter((t) => lateCritical.has(t.id)) : shown), [shown, onlyLate, lateCritical]);
  const groups = useMemo(() => groupTasks(listed, now), [listed, now]);
  const areaGroups = useMemo(() => groupTasksByArea(listed, allAreas, { getLead, properties: allProperties, areas: allAreas }), [listed, getLead, allProperties]);

  const screenKey = JSON.stringify([view, viewMode, q, kind, priorityFilter, person, areaFilter, onlyLate]);
  const openIds = useMemo(() => selectableIds(listed), [listed]);
  const selectedIds = selection.key === screenKey ? selection.ids.filter((id) => openIds.includes(id)) : [];
  const setSelectedIds = (next) => setSelection((prev) => ({
    key: screenKey,
    ids: typeof next === 'function' ? next(prev.key === screenKey ? prev.ids : []) : next
  }));
  const activeFilters = [kind, priorityFilter, areaFilter, person].filter(Boolean).length;

  // Priority Update Handler (1-Click or Drawer)
  const handleUpdatePriority = async (taskId, newPriority) => {
    const ok = await updateTask(taskId, {
      priority: newPriority,
      updatedAt: new Date().toISOString()
    });
    if (ok) {
      const prObj = PRIORITIES.find((p) => p.id === newPriority);
      triggerToast?.(isAr ? `تم تعديل الأولوية إلى: ${prObj?.ar || newPriority}` : 'Priority updated', 'success');
      // If active in drawer, update state
      if (activeTask && activeTask.id === taskId) {
        setActiveTask((prev) => ({ ...prev, priority: newPriority }));
      }
    } else {
      triggerToast?.(isAr ? 'تعذر تعديل الأولوية' : 'Could not update priority', 'error');
    }
  };

  // Bulk Selection Handlers
  const handleToggleSelect = (taskId) => {
    setSelectedIds((prev) => (prev.includes(taskId) ? prev.filter((id) => id !== taskId) : [...prev, taskId]));
  };

  const picked = () => mine.filter((t) => selectedIds.includes(t.id));

  /** Writes one patch per task, keeps only the ones that failed selected, and offers to undo the rest */
  const applyMany = async (changes, doneText, undoOf) => {
    const results = await Promise.all(changes.map(({ task, patch }) => updateTask(task.id, patch)));
    const failed = changes.filter((_, i) => !results[i]).map((c) => c.task.id);
    setSelectedIds(failed);
    const moved = changes.filter((_, i) => results[i]);
    if (failed.length) triggerToast?.(isAr ? `${failed.length} مهمة ماتحدّثتش، لسه متحددة` : `${failed.length} tasks were not updated`, 'error');
    if (!moved.length) return;
    triggerToast?.(doneText(moved.length), 'success', undoOf ? {
      onUndo: () => Promise.all(moved.map(({ task }) => updateTask(task.id, { ...undoOf(task), updatedAt: new Date().toISOString() }))),
      undoLabel: isAr ? 'تراجع' : 'Undo',
      duration: 8000
    } : undefined);
  };

  const handleBulkPriority = (newPriority) => applyMany(
    picked().map((task) => ({ task, patch: { priority: newPriority, updatedAt: new Date().toISOString() } })),
    (n) => (isAr ? `اتغيّرت أولوية ${n} مهمة` : `Priority changed for ${n}`),
    (task) => ({ priority: task.priority || 'normal' })
  );

  // A manager's way to resolve a critical/overdue task without waiting for its owner: move it to someone else
  const handleBulkReassign = (uid) => {
    const target = members.find((m) => m.uid === uid);
    if (!target) return;
    applyMany(
      picked().map((task) => ({ task, patch: { assigneeUid: target.uid, assigneeName: target.name || target.email || '', updatedAt: new Date().toISOString() } })),
      (n) => (isAr ? `اتنقلت ${n} مهمة لـ ${target.name || target.email}` : `${n} task(s) reassigned to ${target.name || target.email}`),
      (task) => ({ assigneeUid: task.assigneeUid, assigneeName: task.assigneeName || '' })
    );
  };

  const moveToTomorrow = (tasksToMove) => {
    const { moves, skipped } = toTomorrow(tasksToMove);
    if (!moves.length) {
      triggerToast?.(isAr ? 'المهام المحددة ميعادها بعد النهارده، فضلت زي ما هي' : 'Those are already due later', 'info');
      return undefined;
    }
    const kept = skipped ? (isAr ? `، و${skipped} ميعادها أبعد فضلت` : `, ${skipped} due later kept`) : '';
    return applyMany(moves, (n) => (isAr ? `اتأجّلت ${n} مهمة لبكرة${kept}` : `${n} moved to tomorrow${kept}`), (task) => ({ dueAt: task.dueAt || '' }));
  };

  const handleBulkDone = async () => {
    const list = picked();
    if (!list.length) return;
    const ok = await confirm({
      title: isAr ? `تم إنجاز ${list.length} مهمة؟` : `Mark ${list.length} tasks done?`,
      message: isAr ? 'هتتقفل من غير ما نسجّل نتيجة المكالمة أو الواتساب في ملف العميل.' : 'No call or WhatsApp result will be recorded on the client files.',
      confirmLabel: isAr ? 'اقفلهم' : 'Mark done'
    });
    if (!ok) return;
    const results = await Promise.all(list.map((t) => updateTask(t.id, completion(me))));
    list.forEach((t, i) => { if (results[i]) scheduleNext(t); });
    const failed = list.filter((_, i) => !results[i]).map((t) => t.id);
    setSelectedIds(failed);
    if (failed.length) triggerToast?.(isAr ? `${failed.length} مهمة ماتقفلتش، لسه متحددة` : `${failed.length} tasks were not closed`, 'error');
    else triggerToast?.(isAr ? `اتقفلت ${list.length} مهمة` : `${list.length} tasks done`, 'success');
  };

  // Every edit/delete leaves a trace on the client it is about, instead of disappearing quietly
  const logTaskChange = (task, text) => {
    if (!text || !task?.leadId || !onUpdateLead) return;
    const lead = getLead(task.leadId);
    if (!lead) return;
    onUpdateLead(lead.id, { lastActivityAt: new Date().toISOString(), _logAction: text }, lead.version);
  };

  // A task that is already overdue when someone tries to remove it is archived (kept, marked done-by-archive)
  // instead of hard-deleted, so a critical or late task can never vanish without a trace
  const removeOrArchive = async (t, { quiet = false } = {}) => {
    if (bucketOf(t, now) === 'overdue') {
      const ok = await updateTask(t.id, archiveTaskPatch(t, me, now));
      if (ok && !quiet) logTaskChange(t, `${taskDeleteLogText(t, now)} — اتحفظت كمؤرشفة بدل الحذف لأنها كانت متأخرة`);
      return ok;
    }
    const ok = await removeTask(t.id);
    if (ok && !quiet) logTaskChange(t, taskDeleteLogText(t, now));
    return ok;
  };

  const handleBulkDelete = async () => {
    const selectedTasks = picked();
    const deletable = selectedTasks.filter((t) => canManage || t.createdBy === me?.uid);
    const skipped = selectedTasks.length - deletable.length;
    if (deletable.length === 0) {
      triggerToast?.(isAr ? 'معندكش صلاحية تحذف المهام دي' : "You can't delete these tasks", 'error');
      return;
    }
    const overdueCount = deletable.filter((t) => bucketOf(t, now) === 'overdue').length;
    const ok = await confirm({
      title: isAr ? `حذف ${deletable.length} مهمة؟` : `Delete ${deletable.length} tasks?`,
      message: isAr
        ? `مش هتقدر ترجّع المهام المحذوفة.${overdueCount ? ` ${overdueCount} منها متأخرة وهتتحفظ كمؤرشفة بدل ما تتمسح خالص.` : ''}`
        : 'Deleted tasks cannot be restored.',
      confirmLabel: isAr ? 'احذف' : 'Delete',
      tone: 'danger'
    });
    if (!ok) return;
    const results = await Promise.all(deletable.map((t) => removeOrArchive(t, { quiet: true })));
    const failed = deletable.filter((_, i) => !results[i]).map((t) => t.id);
    // one line per client: several saves to one file at once would clash
    logCancelled(deletable.filter((t, i) => results[i]), getLead, onUpdateLead, me, 'حذف');
    setSelectedIds(failed);
    if (failed.length) {
      triggerToast?.(isAr ? `${failed.length} مهمة ماتحذفتش` : `${failed.length} were not deleted`, 'error');
      return;
    }
    triggerToast?.(
      skipped > 0
        ? (isAr ? `اتحذفت ${deletable.length} مهمة، و${skipped} مش بتاعتك فضلت زي ما هي` : `${deletable.length} deleted, ${skipped} skipped (not yours)`)
        : (isAr ? `تم حذف ${deletable.length} مهمة` : `${deletable.length} tasks deleted`),
      'success'
    );
  };

  // A repeating task makes its next one when it closes
  const scheduleNext = (t) => {
    const parsed = parseTaskNote(t.note);
    if (!parsed.recurrence || parsed.recurrence === 'none') return;
    const nextPayload = buildTask({
      title: t.title,
      note: t.note,
      dueAt: nextRecurringDue(t.dueAt, parsed.recurrence),
      priority: t.priority,
      kind: t.kind,
      lead: t.leadId ? { id: t.leadId, name: t.leadName } : null,
      assignee: { uid: t.assigneeUid, name: t.assigneeName },
      me
    });
    if (nextPayload) addTask(nextPayload);
  };

  // Task Completion
  const tick = async (t) => {
    const done = t.status === 'done';
    const lead = t.leadId ? getLead(t.leadId) : null;
    const needsFlow = !done && lead && onUpdateLead && ['call', 'whatsapp', 'visit'].includes(t.kind);
    if (needsFlow) {
      setFlowTask(t);
      return;
    }
    const ok = await updateTask(t.id, done ? reopening() : completion(me));
    if (!ok) {
      triggerToast?.(isAr ? 'ماتحدّثتش، جرّب تاني' : 'Not updated', 'error');
      return;
    }
    if (!done) {
      scheduleNext(t);
      triggerToast?.(isAr ? 'تم إنجاز المهمة بنجاح' : 'Task completed', 'success');
    }
  };

  const move = async (t, days) => {
    if (!(await updateTask(t.id, { dueAt: snoozed(t, days), updatedAt: new Date().toISOString() }))) {
      triggerToast?.(isAr ? 'ماتأجّلتش' : 'Not moved', 'error');
    }
  };

  const save = async (t, patch) => {
    if (!(await updateTask(t.id, patch))) {
      triggerToast?.(isAr ? 'التعديل ماتحفظش' : 'Not saved', 'error');
    } else {
      logTaskChange(t, taskEditLogText(t, patch, isAr));
      triggerToast?.(isAr ? 'تم حفظ التعديلات' : 'Changes saved', 'success');
    }
  };

  const remove = async (t) => {
    const wasOverdue = bucketOf(t, now) === 'overdue';
    if (!(await removeOrArchive(t))) {
      triggerToast?.(isAr ? 'ماتحذفتش' : 'Not deleted', 'error');
    } else {
      triggerToast?.(
        wasOverdue
          ? (isAr ? 'كانت متأخرة، فاتحفظت كمؤرشفة بدل ما تتمسح' : 'It was overdue, so it was archived instead of deleted')
          : (isAr ? 'تم حذف المهمة' : 'Task deleted'),
        'success'
      );
    }
  };

  const canDelete = (t) => canManage || t.createdBy === me?.uid;

  const openLead = async (id) => {
    const l = getLead(id);
    if (l) {
      onOpenLead?.(l);
      return;
    }
    triggerToast?.(isAr ? 'جاري فتح ملف العميل...' : 'Opening client...', 'info');
    const res = await fetchLeadById(id);
    if (res.status === 'ok' && res.lead) {
      setExtraLeads((prev) => new Map(prev).set(String(id), res.lead));
      onOpenLead?.(res.lead);
    } else {
      triggerToast?.(isAr ? 'تعذر العثور على العميل' : 'Client not found', 'error');
    }
  };

  // All the app knows is that it opened the dialer, not what was said, so an open «اتصال» task due today or
  // earlier is closed on that honest wording rather than a guessed outcome.
  const call = (lead) => {
    auditContactUse(lead, 'call');
    if (!onUpdateLead) return;
    const at = new Date().toISOString();
    const today = dayKeyFrom();
    const dueTask = tasks.find((t) => t.status === 'open' && String(t.leadId) === String(lead.id) && t.kind === 'call' && String(t.dueAt || '').slice(0, 10) <= today);
    const patch = firstContactPatch(lead, at) || { lastActivityAt: at };
    onUpdateLead(lead.id, { ...patch, _logAction: dueTask ? `اتصال بالعميل — اتقفلت مهمة: ${dueTask.title}` : 'اتصال بالعميل' }, lead.version);
    if (dueTask) updateTask(dueTask.id, completion(me));
  };

  const whatsapp = (lead) => { if (onWhatsApp) onWhatsApp(lead); };

  const cardProps = {
    isAr, team: view !== 'mine', me, onTick: tick, onMove: move, onUpdatePriority: handleUpdatePriority,
    onOpenDetail: (item) => setActiveTask(item), onCall: call, onWhatsApp: whatsapp, onToggleSelect: handleToggleSelect, now
  };
  const rows = (list) => (
    <ul className="tk-cards-list">
      {list.map((t) => <TaskCard key={t.id} t={t} lead={t.leadId ? getLead(t.leadId) : null} isSelected={selectedIds.includes(t.id)} {...cardProps} />)}
    </ul>
  );
  const groupBox = (list, name) => {
    const ids = selectableIds(list);
    return <GroupCheck state={pickState(selectedIds, ids)} onChange={() => setSelectedIds((prev) => toggleGroup(prev, ids))} label={isAr ? `تحديد كل ${name}` : `Select all ${name}`} />;
  };
  const allState = pickState(selectedIds, openIds);

  const urgentTasksCount = useMemo(() => mine.filter((t) => t.status !== 'done' && t.priority === 'high').length, [mine]);

  return (
    <div className="tk-panel">
      {/* Flow modal for call/visit completion */}
      {flowTask && getLead(flowTask.leadId) && (
        <TaskDoneFlow
          key={flowTask.id}
          task={flowTask}
          lead={getLead(flowTask.leadId)}
          me={me}
          isAr={isAr}
          onUpdateLead={onUpdateLead}
          triggerToast={triggerToast}
          onClose={() => setFlowTask(null)}
          isManager={canManage}
          canCancel={canDelete(flowTask)}
        />
      )}

      {/* Task Detail Drawer */}
      <TaskDetailDrawer
        open={Boolean(activeTask)}
        onClose={() => setActiveTask(null)}
        task={activeTask}
        lead={activeTask?.leadId ? getLead(activeTask.leadId) : null}
        isAr={isAr}
        onSave={save}
        onDelete={remove}
        onUpdatePriority={handleUpdatePriority}
        onOpenLead={openLead}
        onCall={call}
        onWhatsApp={whatsapp}
        canDelete={canDelete}
      />

      {/* Add Task Modal */}
      <Modal
        open={isAddModalOpen}
        onClose={() => { setIsAddModalOpen(false); setDefaultAddPriority('normal'); }}
        title={isAr ? 'إضافة مهمة جديدة' : 'Add New Task'}
      >
        <TaskForm
          isAr={isAr}
          me={me}
          members={members}
          canAssign={canManage}
          leads={leads}
          defaultPriority={defaultAddPriority}
          triggerToast={triggerToast}
          onAdded={() => { setIsAddModalOpen(false); setDefaultAddPriority('normal'); }}
        />
      </Modal>

      {/* One line: how today is going, what is urgently late, whose tasks, and a new one */}
      <div className="tk-head">
        <h2 className="tk-sr">{view === 'team' ? (isAr ? 'مهام الفريق' : 'Team tasks') : view === 'assigned' ? (isAr ? 'المهام التي كلّفت بها' : 'Tasks I assigned') : (isAr ? 'مهامي' : 'My Tasks')}</h2>
        {progress.total > 0 && (
          <div className="tk-today">
            <span>{progress.done === progress.total
              ? (isAr ? 'خلّصت مهام النهارده 🎉' : 'All done today 🎉')
              : (isAr ? `إنجاز النهارده ${progress.done} من ${progress.total}` : `Today ${progress.done} of ${progress.total}`)}</span>
            <div className="tk-progress-bar-track" role="progressbar" aria-valuenow={progressPercent} aria-valuemin={0} aria-valuemax={100}>
              <div className={`tk-progress-bar-fill ${progress.done === progress.total ? 'is-complete' : ''}`} style={{ width: `${progressPercent}%` }} />
            </div>
          </div>
        )}
        {slaStatus.criticalCount > 0 && (
          <button type="button" className={`tk-late-chip ${onlyLate ? 'is-on' : ''}`} aria-pressed={onlyLate} onClick={() => setSlaOnly((v) => !v)} title={isAr ? 'اعرض المهام دي بس' : 'Show only these'}>
            <ShieldAlert size={15} aria-hidden="true" />
            {isAr ? `${slaStatus.criticalCount} عاجلة متأخرة` : `${slaStatus.criticalCount} urgent and late`}
            {onlyLate && <X size={13} aria-hidden="true" />}
          </button>
        )}
        <div className="tk-head__end">
          {canManage && (
            <div className="tk-view-mode" role="group">
              <button type="button" className={view === 'mine' ? 'is-active' : ''} onClick={() => setView('mine')}>{isAr ? 'مهامي' : 'Mine'}</button>
              <button type="button" className={view === 'assigned' ? 'is-active' : ''} onClick={() => setView('assigned')}><Send size={13} /> {isAr ? 'كلّفت بيها' : 'Assigned'}</button>
              <button type="button" className={view === 'team' ? 'is-active' : ''} onClick={() => setView('team')}><Users size={13} /> {isAr ? 'الفريق' : 'Team'}</button>
            </div>
          )}
          <button
            type="button"
            className="ui-btn ui-btn--primary ui-btn--sm tk-new-task-btn"
            onClick={() => { setDefaultAddPriority('normal'); setIsAddModalOpen(true); }}
            aria-label={isAr ? 'مهمة جديدة' : 'New Task'}
          >
            <Plus size={16} /> <span>{isAr ? 'مهمة جديدة' : 'New Task'}</span>
          </button>
        </div>
      </div>

      <div className="tk-bar">
        <div className="tk-search-box">
          <Search size={15} aria-hidden="true" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={isAr ? 'بحث في المهام أو العملاء...' : 'Search tasks...'} aria-label={isAr ? 'بحث' : 'Search'} />
        </div>
        <div className="tk-view-mode tk-view-mode--shape" role="group" aria-label={isAr ? 'طريقة العرض' : 'View'}>
          {[['list', List, 'قائمة', 'List'], ['board', LayoutGrid, 'أولويات', 'Board'], ['area', MapIcon, 'مناطق', 'Areas']].map(([id, Icon, ar, en]) => (
            <button key={id} type="button" className={viewMode === id ? 'is-active' : ''} aria-pressed={viewMode === id} onClick={() => setViewMode(id)} title={isAr ? ar : en}>
              <Icon size={14} aria-hidden="true" /> <span>{isAr ? ar : en}</span>
            </button>
          ))}
        </div>
        <button type="button" className={`tk-filter-toggle ${activeFilters ? 'is-on' : ''}`} aria-expanded={showFilters} onClick={() => setShowFilters((v) => !v)}>
          <SlidersHorizontal size={14} aria-hidden="true" /> {isAr ? 'فلاتر' : 'Filters'}
          {activeFilters > 0 && <b>{activeFilters}</b>}
        </button>
      </div>

      {showFilters && (
        <div className="tk-filters">
          <div className="tk-filter-tabs">
            {[['', 'كل الأولويات', 'All', mine.filter((t) => t.status !== 'done').length], ['high', 'عاجلة', 'High', urgentTasksCount], ['normal', 'عادية', 'Normal'], ['low', 'منخفضة', 'Low']].map(([id, ar, en, count]) => (
              <button key={id || 'all'} type="button" className={`tk-filter-pill ${id === 'high' ? 'is-danger-tab' : ''} ${priorityFilter === id ? 'is-active' : ''}`} onClick={() => setPriorityFilter(id)}>
                {id && <span className={`tk-priority-dot is-${id}`} />}
                {isAr ? ar : en}
                {count !== undefined && <span className="tk-count-badge">{count}</span>}
              </button>
            ))}
          </div>
          <div className="tk-filter-selects">
            <select className="ui-select tk-select-filter" value={kind} onChange={(e) => setKind(e.target.value)} aria-label={isAr ? 'تصفية بالنوع' : 'Filter by kind'}>
              <option value="">{isAr ? 'كل الأنواع' : 'All kinds'}</option>
              {KINDS.map((k) => <option key={k.id} value={k.id}>{isAr ? k.ar : k.en}</option>)}
            </select>
            <select className="ui-select tk-select-filter" value={areaFilter} onChange={(e) => setAreaFilter(e.target.value)} aria-label={isAr ? 'تصفية بالمنطقة' : 'Filter by area'}>
              <option value="">{isAr ? 'كل المناطق' : 'All areas'}</option>
              <AreaOptions areas={allAreas} isAr={isAr} />
            </select>
            {view !== 'mine' && members.length > 0 && (
              <select className="ui-select tk-select-filter" value={person} onChange={(e) => setPerson(e.target.value)} aria-label={isAr ? 'تصفية بالمسؤول' : 'Filter by assignee'}>
                <option value="">{isAr ? 'كل المسؤولين' : 'All assignees'}</option>
                {members.filter((m) => m.uid).map((m) => <option key={m.uid} value={m.uid}>{m.name || m.email || m.uid}</option>)}
              </select>
            )}
            {(q || activeFilters > 0) && (
              <button type="button" className="tk-clear-filters-btn" onClick={() => { setQ(''); setKind(''); setPriorityFilter(''); setAreaFilter(''); setPerson(''); }}>
                <X size={13} /> {isAr ? 'إلغاء الفلاتر' : 'Clear'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Select everything on screen; with a selection this line holds what can be done to it, and stays in view */}
      {ready && viewMode !== 'board' && openIds.length > 0 && (
        <div className={`tk-select-row ${selectedIds.length ? 'is-picking' : ''}`}>
          <label>
            <GroupCheck state={allState} onChange={() => setSelectedIds(allState === 'all' ? [] : openIds)} label={isAr ? 'تحديد كل المهام' : 'Select all tasks'} />
            <span>{selectedIds.length
              ? (isAr ? `محدد ${selectedIds.length} من ${openIds.length}` : `${selectedIds.length} of ${openIds.length} selected`)
              : (isAr ? `تحديد الكل (${openIds.length})` : `Select all (${openIds.length})`)}</span>
          </label>
          {selectedIds.length > 0 && (
            <div className="tk-bulk-actions">
              <button type="button" className="tk-bulk-btn is-primary" onClick={handleBulkDone}><Check size={14} aria-hidden="true" /> {isAr ? 'تم' : 'Done'}</button>
              <button type="button" className="tk-bulk-btn" onClick={() => moveToTomorrow(picked())}><CalendarClock size={14} aria-hidden="true" /> {isAr ? 'لبكرة' : 'Tomorrow'}</button>
              <select className="ui-select tk-bulk-btn" value="" onChange={(e) => e.target.value && handleBulkPriority(e.target.value)} aria-label={isAr ? 'تغيير الأولوية' : 'Set priority'}>
                <option value="">{isAr ? 'الأولوية…' : 'Priority…'}</option>
                {PRIORITIES.map((p) => <option key={p.id} value={p.id}>{isAr ? p.ar : p.en}</option>)}
              </select>
              {canManage && members.length > 0 && (
                <select className="ui-select tk-bulk-btn" value="" onChange={(e) => e.target.value && handleBulkReassign(e.target.value)} aria-label={isAr ? 'إعادة تكليف' : 'Reassign'}>
                  <option value="">{isAr ? 'إعادة تكليف لـ…' : 'Reassign to…'}</option>
                  {members.filter((m) => m.uid).map((m) => <option key={m.uid} value={m.uid}>{m.name || m.email || m.uid}</option>)}
                </select>
              )}
              <button type="button" className="tk-bulk-btn is-danger" onClick={handleBulkDelete}><Trash2 size={14} aria-hidden="true" /> {isAr ? 'حذف' : 'Delete'}</button>
              <button type="button" className="tk-bulk-cancel" onClick={() => setSelectedIds([])} aria-label={isAr ? 'إلغاء التحديد' : 'Clear selection'}><X size={16} aria-hidden="true" /></button>
            </div>
          )}
        </div>
      )}

      {/* Main Content: List View, Priority Board, or Area View */}
      {!ready ? (
        <div style={{ textAlign: 'center', padding: '40px', color: 'var(--ui-text-3)' }}>
          {isAr ? 'جاري تحميل المهام...' : 'Loading tasks...'}
        </div>
      ) : viewMode === 'board' ? (
        /* ================= PRIORITY BOARD (KANBAN) ================= */
        <TaskPriorityBoard
          tasks={listed}
          getLead={getLead}
          isAr={isAr}
          onTick={tick}
          onUpdatePriority={handleUpdatePriority}
          onOpenDetail={(t) => setActiveTask(t)}
          onCall={call}
          onWhatsApp={whatsapp}
          onQuickAdd={(priority) => {
            setDefaultAddPriority(priority);
            setIsAddModalOpen(true);
          }}
          now={now}
        />
      ) : viewMode === 'area' ? (
        <div className="tk-sections">
          {[...areaGroups.groups.map((g) => ({ id: g.areaId, name: areaLabel(g.areaId, allAreas, isAr), list: g.tasks })),
            ...(areaGroups.none.length ? [{ id: 'none', name: isAr ? 'من غير منطقة محددة' : 'No specified area', list: areaGroups.none }] : [])].map((g) => (
            <section key={g.id} className="tk-list-section">
              <div className="tk-section-header">
                <h3>
                  {selectableIds(g.list).length > 0 && groupBox(g.list, g.name)}
                  <span>{g.name}</span>
                  <span className="tk-section-badge">{g.list.length}</span>
                </h3>
              </div>
              {rows(g.list)}
            </section>
          ))}
          {listed.length === 0 && <div className="tk-empty">{isAr ? 'لا توجد مهام تطابق البحث أو الفلاتر المحددة.' : 'No tasks match criteria.'}</div>}
        </div>
      ) : (
        <div className="tk-sections">
          {SECTIONS.map((sec) => {
            const secTasks = groups[sec.id] || [];
            if (secTasks.length === 0) return null;
            return (
              <section key={sec.id} className="tk-list-section">
                <div className={`tk-section-header is-${sec.id}`}>
                  <h3>
                    {groupBox(secTasks, isAr ? sec.ar : sec.en)}
                    <span>{isAr ? sec.ar : sec.en}</span>
                    <span className="tk-section-badge">{secTasks.length}</span>
                  </h3>
                  {sec.id === 'overdue' && secTasks.length > 1 && (
                    <button type="button" className="ui-btn ui-btn--ghost ui-btn--xs tk-postpone-all-btn" onClick={() => moveToTomorrow(secTasks)}>
                      <CalendarClock size={12} /> {isAr ? 'تأجيل المتأخر للغد' : 'Postpone all'}
                    </button>
                  )}
                </div>
                {rows(secTasks)}
              </section>
            );
          })}

          {groups.done.length > 0 && (
            <section className="tk-list-section">
              <div className="tk-section-header">
                <h3>
                  <span>{isAr ? 'المهام المنجزة' : 'Completed Tasks'}</span>
                  <span className="tk-section-badge">{groups.done.length}</span>
                </h3>
              </div>
              {rows(groups.done.slice(0, 10))}
            </section>
          )}

          {listed.length === 0 && <div className="tk-empty">{isAr ? 'لا توجد مهام تطابق البحث أو الفلاتر المحددة.' : 'No tasks match criteria.'}</div>}
        </div>
      )}

      {/* Auxiliary Tools: Goals and Silent Leads (Clean Collapsible Accordion at bottom) */}
      <div className="tk-tools-accordion tk-tools-accordion--spaced">
        <button
          type="button"
          className="tk-tools-accordion__toggle"
          onClick={() => setShowAuxTools((v) => !v)}
          aria-expanded={showAuxTools}
        >
          <span>📊 {isAr ? 'أدائي وأهدافي والمتابعات المتأخرة' : 'My activity, goals and quiet clients'}</span>
          <ChevronDown
            size={16}
            style={{ transform: showAuxTools ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}
          />
        </button>
        {showAuxTools && (
          <div className="tk-tools-accordion__body">
            <MyActivity leads={leads} me={me} lang={lang} partial={leadsHasMore} />
            <MyGoals leads={leads} uid={me?.uid} lang={lang} />
            <SilentLeads
              leads={leads}
              tasks={tasks}
              uid={view === 'mine' ? me?.uid : ''}
              me={me}
              isAr={isAr}
              onCall={call}
              onWhatsApp={whatsapp}
              onOpenLead={onOpenLead}
              triggerToast={triggerToast}
            />
          </div>
        )}
      </div>
    </div>
  );
}
