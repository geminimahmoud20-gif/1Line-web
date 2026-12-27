import { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import {
  CheckCircle2, Circle, Clock, Trash2, Plus, Users, ListChecks, ChevronDown, Phone,
  MessageSquare, Search, CalendarClock, X, Send, Repeat, ShieldAlert,
  Check, List, LayoutGrid, ExternalLink, Calendar,
  MapPin, Map as MapIcon
} from 'lucide-react';
import { useTasks } from '../../hooks/useTasks';
import { addTask, updateTask, removeTask, fetchLeadById } from '../../firebaseLazy';
import {
  PRIORITIES, KINDS, DUE_PRESETS, TEMPLATES, SNOOZE_OPTIONS, RECURRENCE_OPTIONS, kindNeedsLead,
  buildTask, editPatch, taskProblem, groupTasks, groupTasksByArea, resolveTaskArea, dayProgress, filterTasks,
  dueFromPreset, dayKeyFrom, snoozed, pushAllPatch, completion, reopening, dueLabel,
  assignedByMe,
  daysLate, parseTaskNote, formatTaskNote, nextRecurringDue, checkSlaEscalations
} from '../../utils/tasks';
import { firstContactPatch, quickLeadSearch } from '../../utils/crmLeadViews';
import { auditContactUse } from '../../utils/contactAudit';
import { getAreas } from '../../utils/areasData';
import { shortAreaName } from '../../utils/areaLookup';
import AreaOptions from '../common/AreaOptions';
import { getGoogleCalendarUrl, downloadIcsFile } from '../../utils/calendarHelper';
import { useProperties } from '../../context/PropertiesContext';
import { MyGoals } from './GoalsPanel';
import SilentLeads from './SilentLeads';
import TaskDoneFlow from './TaskDoneFlow';
import Drawer from '../ui/Drawer';
import Modal from '../ui/Modal';
import { PageHeader, useConfirm } from '../ui';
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
    const finalNote = formatTaskNote(plainNote, checklist, recurrence);
    const patch = editPatch({
      title,
      dueAt: day && time ? `${day}T${time}` : day,
      priority,
      kind,
      note: finalNote,
      area
    });
    if (patch) {
      await onSave(task, patch);
      onClose();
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
      {/* Checkbox for Bulk Actions */}
      <div className="tk-card__select" onClick={(e) => e.stopPropagation()}>
        <input
          type="checkbox"
          className="tk-checkbox"
          checked={isSelected}
          onChange={() => onToggleSelect(t.id)}
          aria-label={isAr ? 'تحديد' : 'Select'}
        />
      </div>

      {/* Done Tick Button */}
      <button
        type="button"
        className="tk-card__tick"
        onClick={(e) => { e.stopPropagation(); onTick(t); }}
        aria-label={done ? (isAr ? 'إعادة فتح' : 'Reopen') : (isAr ? 'إنجاز' : 'Done')}
      >
        {done ? <CheckCircle2 size={22} /> : <Circle size={22} />}
      </button>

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
  lead = null, leads = [], onAdded, triggerToast, compact = false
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
  const [showNote, setShowNote] = useState(false);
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
    setTitle(''); setTime(''); setPriority('normal'); setArea(''); setRecurrence('none'); setNote(''); setShowNote(false);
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
    <form className="tk-form" onSubmit={submit}>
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
        <select className="tk-input" value={priority} onChange={(e) => setPriority(e.target.value)} aria-label={isAr ? 'الأولوية' : 'Priority'}>
          {PRIORITIES.map((p) => <option key={p.id} value={p.id}>{isAr ? p.ar : p.en}</option>)}
        </select>
        <select className="tk-input" value={kind} onChange={(e) => setKind(e.target.value)} aria-label={isAr ? 'النوع' : 'Kind'}>
          {KINDS.map((k) => <option key={k.id} value={k.id}>{isAr ? k.ar : k.en}</option>)}
        </select>
        <select className="tk-input" value={area} onChange={(e) => setArea(e.target.value)} aria-label={isAr ? 'المنطقة' : 'Area'}>
          <option value="">{isAr ? 'المنطقة (اختياري)' : 'Area (optional)'}</option>
          <AreaOptions areas={allAreas} isAr={isAr} />
        </select>
        <select className="tk-input" value={recurrence} onChange={(e) => setRecurrence(e.target.value)} aria-label={isAr ? 'التكرار' : 'Recurrence'}>
          {RECURRENCE_OPTIONS.map((r) => <option key={r.id} value={r.id}>{isAr ? r.ar : r.en}</option>)}
        </select>
        {canAssign && members.length > 0 && (
          <select className="tk-input" value={assigneeUid} onChange={(e) => setAssigneeUid(e.target.value)} aria-label={isAr ? 'المسؤول' : 'Assign to'}>
            <option value="">{isAr ? 'ليا أنا' : 'Me'}</option>
            {members.filter((m) => m.uid).map((m) => <option key={m.uid} value={m.uid}>{m.name || m.email || m.uid}</option>)}
          </select>
        )}
      </div>
      {showNote ? (
        <textarea className="tk-input tk-textarea" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder={isAr ? 'ملاحظة (اختياري)' : 'Note (optional)'} aria-label={isAr ? 'ملاحظة' : 'Note'} />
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
  onWhatsApp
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

  // View state
  const [view, setView] = useState('mine'); // 'mine' | 'assigned' | 'team'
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
  const [selectedIds, setSelectedIds] = useState([]);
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

  const groups = useMemo(() => groupTasks(shown, now), [shown, now]);
  const areaGroups = useMemo(() => groupTasksByArea(shown, allAreas, { getLead, properties: allProperties, areas: allAreas }), [shown, getLead, allProperties]);
  const progress = useMemo(() => dayProgress(mine, scopeUid, now), [mine, scopeUid, now]);
  const progressPercent = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;
  // Scoped to `mine` (the active tab - مهامي/كلفت بيها/كل الفريق), same as every count around it
  // (كل الأولويات, عاجلة...). Counting the whole team's `tasks` regardless of tab made this banner
  // contradict the "عاجلة: 0" pill right under it whenever the viewer wasn't on the team-wide tab.
  const slaStatus = useMemo(() => checkSlaEscalations(mine, leads, now), [mine, leads, now]);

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

  const handleBulkPriority = async (newPriority) => {
    if (selectedIds.length === 0) return;
    const updates = selectedIds.map((id) => updateTask(id, { priority: newPriority, updatedAt: new Date().toISOString() }));
    const results = await Promise.all(updates);
    if (results.every(Boolean)) {
      triggerToast?.(isAr ? `تم تعيين أولوية ${selectedIds.length} مهام بنجاح` : 'Priorities updated', 'success');
      setSelectedIds([]);
    } else {
      triggerToast?.(isAr ? 'حدث خطأ في تحديث بعض المهام' : 'Error updating some tasks', 'error');
    }
  };

  const handleBulkSnooze = async (days = 1) => {
    if (selectedIds.length === 0) return;
    const tasksToSnooze = mine.filter((t) => selectedIds.includes(t.id));
    const updates = tasksToSnooze.map((t) => updateTask(t.id, { dueAt: snoozed(t, days), updatedAt: new Date().toISOString() }));
    const results = await Promise.all(updates);
    if (results.every(Boolean)) {
      triggerToast?.(isAr ? `تم تأجيل ${selectedIds.length} مهام` : 'Tasks snoozed', 'success');
      setSelectedIds([]);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    const selectedTasks = mine.filter((t) => selectedIds.includes(t.id));
    const deletable = selectedTasks.filter((t) => canManage || t.createdBy === me?.uid);
    const skipped = selectedTasks.length - deletable.length;
    if (deletable.length === 0) {
      triggerToast?.(isAr ? 'معندكش صلاحية تحذف المهام دي' : "You can't delete these tasks", 'error');
      return;
    }
    const ok = await confirm({
      title: isAr ? `حذف ${deletable.length} مهمة؟` : `Delete ${deletable.length} tasks?`,
      message: isAr ? 'مش هتقدر ترجّع المهام المحذوفة.' : 'Deleted tasks cannot be restored.',
      confirmLabel: isAr ? 'احذف' : 'Delete',
      tone: 'danger'
    });
    if (!ok) return;
    const results = await Promise.all(deletable.map((t) => removeTask(t.id)));
    if (results.every(Boolean)) {
      triggerToast?.(
        skipped > 0
          ? (isAr ? `اتحذفت ${deletable.length} مهمة، و${skipped} مش بتاعتك فضلت زي ما هي` : `${deletable.length} deleted, ${skipped} skipped (not yours)`)
          : (isAr ? `تم حذف ${deletable.length} مهمة` : `${deletable.length} tasks deleted`),
        'success'
      );
      setSelectedIds([]);
    } else {
      triggerToast?.(isAr ? 'حصل خطأ وبعض المهام ماتحذفتش' : 'Error deleting some tasks', 'error');
    }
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
      const parsed = parseTaskNote(t.note);
      if (parsed.recurrence && parsed.recurrence !== 'none') {
        const nextDue = nextRecurringDue(t.dueAt, parsed.recurrence);
        const nextPayload = buildTask({
          title: t.title,
          note: t.note,
          dueAt: nextDue,
          priority: t.priority,
          kind: t.kind,
          lead: t.leadId ? { id: t.leadId, name: t.leadName } : null,
          assignee: { uid: t.assigneeUid, name: t.assigneeName },
          me
        });
        if (nextPayload) addTask(nextPayload);
      }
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
      triggerToast?.(isAr ? 'تم حفظ التعديلات' : 'Changes saved', 'success');
    }
  };

  const remove = async (t) => {
    if (!(await removeTask(t.id))) {
      triggerToast?.(isAr ? 'ماتحذفتش' : 'Not deleted', 'error');
    } else {
      triggerToast?.(isAr ? 'تم حذف المهمة' : 'Task deleted', 'success');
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

  const urgentTasksCount = useMemo(() => mine.filter((t) => t.status !== 'done' && t.priority === 'high').length, [mine]);

  return (
    <div className="crm-table-container tk-panel">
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

      {/* Top Header & View Modes */}
      <PageHeader
        title={view === 'team' ? (isAr ? 'مهام الفريق' : 'Team tasks') : view === 'assigned' ? (isAr ? 'المهام التي كلّفت بها' : 'Tasks I assigned') : (isAr ? 'إدارة المهام اليومية' : 'My Tasks')}
        description={isAr ? 'متابعة وإنجاز مهام المبيعات مع مرونة تامة في تحديد الأولويات' : 'Sales task management with 1-click priority switching'}
        actions={
          <div className="tk-header-actions">
            {canManage && (
              <div className="tk-view-mode" role="group">
                <button type="button" className={view === 'mine' ? 'is-active' : ''} onClick={() => setView('mine')}>{isAr ? 'مهامي' : 'Mine'}</button>
                <button type="button" className={view === 'assigned' ? 'is-active' : ''} onClick={() => setView('assigned')}><Send size={13} /> {isAr ? 'كلّفت بيها' : 'Assigned'}</button>
                <button type="button" className={view === 'team' ? 'is-active' : ''} onClick={() => setView('team')}><Users size={13} /> {isAr ? 'كل الفريق' : 'Team'}</button>
              </div>
            )}
            <button
              type="button"
              className="ui-btn ui-btn--primary ui-btn--sm tk-new-task-btn"
              onClick={() => { setDefaultAddPriority('normal'); setIsAddModalOpen(true); }}
            >
              <Plus size={16} /> {isAr ? 'مهمة جديدة' : 'New Task'}
            </button>
          </div>
        }
      />

      {/* Daily Progress Motivator */}
      {progress.total > 0 && (
        <div className="tk-progress-bar-wrap">
          <div className="tk-progress-bar-head">
            <span>
              {isAr ? '🎯 إنجاز مهام اليوم:' : '🎯 Today\'s Task Progress:'} {progress.done} {isAr ? 'من' : 'of'} {progress.total} {isAr ? 'مهمة' : 'tasks'} ({progressPercent}%)
            </span>
            {progress.done === progress.total && (
              <span className="tk-progress-bar-done-note">
                {isAr ? '🎉 ممتاز! تم إنجاز كل مهام اليوم' : '🎉 Outstanding! All done for today'}
              </span>
            )}
          </div>
          <div className="tk-progress-bar-track">
            <div
              className={`tk-progress-bar-fill ${progress.done === progress.total ? 'is-complete' : ''}`}
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
      )}

      {/* SLA Alert Banner if critical */}
      {slaStatus.criticalCount > 0 && (
        <div className="tk-sla-alert">
          <ShieldAlert size={22} className="tk-sla-alert__icon" aria-hidden="true" />
          <div className="tk-sla-alert__text">
            <strong>{isAr ? `تنبيه تصعيد إداري (SLA): ${slaStatus.criticalCount} مهام عاجلة متأخرة` : `SLA Alert: ${slaStatus.criticalCount} overdue critical tasks`}</strong>
          </div>
        </div>
      )}

      {/* Modern Toolbar (View Switcher + Fast Filters) */}
      <div className="tk-toolbar">
        <div className="tk-toolbar__left">
          {/* List vs Priority Board vs Area Switcher */}
          <div className="tk-view-mode">
            <button
              type="button"
              className={viewMode === 'list' ? 'is-active' : ''}
              onClick={() => setViewMode('list')}
            >
              <List size={14} /> {isAr ? 'عرض القائمة' : 'List View'}
            </button>
            <button
              type="button"
              className={viewMode === 'board' ? 'is-active' : ''}
              onClick={() => setViewMode('board')}
            >
              <LayoutGrid size={14} /> {isAr ? 'لوحة الأولويات' : 'Priority Board'}
            </button>
            <button
              type="button"
              className={viewMode === 'area' ? 'is-active' : ''}
              onClick={() => setViewMode('area')}
            >
              <MapIcon size={14} /> {isAr ? 'بالمناطق' : 'By Area'}
            </button>
          </div>

          {/* Quick Priority Filter Pills */}
          <div className="tk-filter-tabs">
            <button
              type="button"
              className={`tk-filter-pill ${!priorityFilter ? 'is-active' : ''}`}
              onClick={() => setPriorityFilter('')}
            >
              {isAr ? 'كل الأولويات' : 'All'}
              <span className="tk-count-badge">{mine.filter((t) => t.status !== 'done').length}</span>
            </button>
            <button
              type="button"
              className={`tk-filter-pill is-danger-tab ${priorityFilter === 'high' ? 'is-active' : ''}`}
              onClick={() => setPriorityFilter(priorityFilter === 'high' ? '' : 'high')}
            >
              <span className="tk-priority-dot is-high" />
              {isAr ? 'عاجلة' : 'High'}
              <span className="tk-count-badge">{urgentTasksCount}</span>
            </button>
            <button
              type="button"
              className={`tk-filter-pill ${priorityFilter === 'normal' ? 'is-active' : ''}`}
              onClick={() => setPriorityFilter(priorityFilter === 'normal' ? '' : 'normal')}
            >
              <span className="tk-priority-dot is-normal" />
              {isAr ? 'عادية' : 'Normal'}
            </button>
            <button
              type="button"
              className={`tk-filter-pill ${priorityFilter === 'low' ? 'is-active' : ''}`}
              onClick={() => setPriorityFilter(priorityFilter === 'low' ? '' : 'low')}
            >
              <span className="tk-priority-dot is-low" />
              {isAr ? 'منخفضة' : 'Low'}
            </button>
          </div>
        </div>

        <div className="tk-toolbar__right">
          {/* Dropdown Filters: Kind, Area, Member */}
          <div className="tk-filter-selects">
            <select
              className="tk-select-filter"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
              aria-label={isAr ? 'تصفية بالنوع' : 'Filter by kind'}
            >
              <option value="">{isAr ? 'كل الأنواع' : 'All kinds'}</option>
              {KINDS.map((k) => (
                <option key={k.id} value={k.id}>{isAr ? k.ar : k.en}</option>
              ))}
            </select>

            <select
              className="tk-select-filter"
              value={areaFilter}
              onChange={(e) => setAreaFilter(e.target.value)}
              aria-label={isAr ? 'تصفية بالمنطقة' : 'Filter by area'}
            >
              <option value="">{isAr ? 'كل المناطق' : 'All areas'}</option>
              <AreaOptions areas={allAreas} isAr={isAr} />
            </select>

            {view !== 'mine' && members.length > 0 && (
              <select
                className="tk-select-filter"
                value={person}
                onChange={(e) => setPerson(e.target.value)}
                aria-label={isAr ? 'تصفية بالمسؤول' : 'Filter by assignee'}
              >
                <option value="">{isAr ? 'كل المسؤولين' : 'All assignees'}</option>
                {members.filter((m) => m.uid).map((m) => (
                  <option key={m.uid} value={m.uid}>{m.name || m.email || m.uid}</option>
                ))}
              </select>
            )}

            {/* Clear Filters Button */}
            {(q || kind || priorityFilter || areaFilter || person) && (
              <button
                type="button"
                className="tk-clear-filters-btn"
                onClick={() => {
                  setQ('');
                  setKind('');
                  setPriorityFilter('');
                  setAreaFilter('');
                  setPerson('');
                }}
                title={isAr ? 'إلغاء كل الفلاتر' : 'Clear all filters'}
              >
                <X size={13} /> {isAr ? 'إلغاء الفلاتر' : 'Clear'}
              </button>
            )}
          </div>

          {/* Search Box */}
          <div className="tk-search-box">
            <Search size={14} />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={isAr ? 'بحث في المهام أو العملاء...' : 'Search tasks...'}
            />
            {q && <button type="button" onClick={() => setQ('')} style={{ border: 0, background: 'none', cursor: 'pointer' }}><X size={12} /></button>}
          </div>
        </div>
      </div>

      {/* Main Content: List View, Priority Board, or Area View */}
      {!ready ? (
        <div style={{ textAlign: 'center', padding: '40px', color: 'var(--ui-text-3)' }}>
          {isAr ? 'جاري تحميل المهام...' : 'Loading tasks...'}
        </div>
      ) : viewMode === 'board' ? (
        /* ================= PRIORITY BOARD (KANBAN) ================= */
        <TaskPriorityBoard
          tasks={shown}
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
        /* ================= GEOGRAPHICAL AREA VIEW ================= */
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {areaGroups.groups.map((g) => {
            const areaName = areaLabel(g.areaId, allAreas, isAr);
            return (
              <section key={g.areaId} className="tk-list-section">
                <div className="tk-section-header">
                  <h3>
                    <MapPin size={16} aria-hidden="true" style={{ color: 'var(--ui-primary)' }} />
                    <span>{areaName}</span>
                    <span className="tk-section-badge">{g.tasks.length}</span>
                  </h3>
                </div>
                <ul className="tk-cards-list">
                  {g.tasks.map((t) => (
                    <TaskCard
                      key={t.id}
                      t={t}
                      lead={t.leadId ? getLead(t.leadId) : null}
                      isAr={isAr}
                      team={view !== 'mine'}
                      me={me}
                      onTick={tick}
                      onMove={move}
                      onUpdatePriority={handleUpdatePriority}
                      onOpenDetail={(item) => setActiveTask(item)}
                      onCall={call}
                      onWhatsApp={whatsapp}
                      isSelected={selectedIds.includes(t.id)}
                      onToggleSelect={handleToggleSelect}
                      now={now}
                    />
                  ))}
                </ul>
              </section>
            );
          })}
          {areaGroups.none.length > 0 && (
            <section className="tk-list-section">
              <div className="tk-section-header">
                <h3>
                  <span>{isAr ? 'من غير منطقة محددة' : 'No specified area'}</span>
                  <span className="tk-section-badge">{areaGroups.none.length}</span>
                </h3>
              </div>
              <ul className="tk-cards-list">
                {areaGroups.none.map((t) => (
                  <TaskCard
                    key={t.id}
                    t={t}
                    lead={t.leadId ? getLead(t.leadId) : null}
                    isAr={isAr}
                    team={view !== 'mine'}
                    me={me}
                    onTick={tick}
                    onMove={move}
                    onUpdatePriority={handleUpdatePriority}
                    onOpenDetail={(item) => setActiveTask(item)}
                    onCall={call}
                    onWhatsApp={whatsapp}
                    isSelected={selectedIds.includes(t.id)}
                    onToggleSelect={handleToggleSelect}
                    now={now}
                  />
                ))}
              </ul>
            </section>
          )}
          {shown.length === 0 && (
            <div className="tk-empty">
              {isAr ? 'لا توجد مهام تطابق البحث أو الفلاتر المحددة.' : 'No tasks match criteria.'}
            </div>
          )}
        </div>
      ) : (
        /* ================= MODERN LIST VIEW ================= */
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {SECTIONS.map((sec) => {
            const secTasks = groups[sec.id] || [];
            if (secTasks.length === 0) return null;

            return (
              <section key={sec.id} className="tk-list-section">
                <div className={`tk-section-header is-${sec.id}`}>
                  <h3>
                    <span>{isAr ? sec.ar : sec.en}</span>
                    <span className="tk-section-badge">{secTasks.length}</span>
                  </h3>
                  {sec.id === 'overdue' && secTasks.length > 1 && (
                    <button
                      type="button"
                      className="ui-btn ui-btn--ghost ui-btn--xs tk-postpone-all-btn"
                      onClick={async () => {
                        const results = await Promise.all(secTasks.map((t) => updateTask(t.id, pushAllPatch(t))));
                        triggerToast?.(
                          results.every(Boolean) ? (isAr ? 'تم تأجيل المهام المتأخرة للغد' : 'Moved to tomorrow') : (isAr ? 'بعض المهام ماتأجّلتش' : 'Some were not moved'),
                          results.every(Boolean) ? 'success' : 'error'
                        );
                      }}
                    >
                      <CalendarClock size={12} /> {isAr ? 'تأجيل المتأخر للغد' : 'Postpone all'}
                    </button>
                  )}
                </div>

                <ul className="tk-cards-list">
                  {secTasks.map((t) => (
                    <TaskCard
                      key={t.id}
                      t={t}
                      lead={t.leadId ? getLead(t.leadId) : null}
                      isAr={isAr}
                      team={view !== 'mine'}
                      me={me}
                      onTick={tick}
                      onMove={move}
                      onUpdatePriority={handleUpdatePriority}
                      onOpenDetail={(item) => setActiveTask(item)}
                      onCall={call}
                      onWhatsApp={whatsapp}
                      isSelected={selectedIds.includes(t.id)}
                      onToggleSelect={handleToggleSelect}
                      now={now}
                    />
                  ))}
                </ul>
              </section>
            );
          })}

          {/* Completed Section (Collapsible) */}
          {groups.done.length > 0 && (
            <div style={{ marginTop: '12px' }}>
              <div className="tk-section-header">
                <h3>
                  <span>{isAr ? 'المهام المنجزة' : 'Completed Tasks'}</span>
                  <span className="tk-section-badge">{groups.done.length}</span>
                </h3>
              </div>
              <ul className="tk-cards-list">
                {groups.done.slice(0, 10).map((t) => (
                  <TaskCard
                    key={t.id}
                    t={t}
                    lead={t.leadId ? getLead(t.leadId) : null}
                    isAr={isAr}
                    team={view !== 'mine'}
                    me={me}
                    onTick={tick}
                    onMove={move}
                    onUpdatePriority={handleUpdatePriority}
                    onOpenDetail={(item) => setActiveTask(item)}
                    onCall={call}
                    onWhatsApp={whatsapp}
                    isSelected={selectedIds.includes(t.id)}
                    onToggleSelect={handleToggleSelect}
                    now={now}
                  />
                ))}
              </ul>
            </div>
          )}

          {shown.length === 0 && (
            <div className="tk-empty">
              {isAr ? 'لا توجد مهام تطابق البحث أو الفلاتر المحددة.' : 'No tasks match criteria.'}
            </div>
          )}
        </div>
      )}

      {/* Floating Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="tk-bulk-bar">
          <span className="tk-bulk-count">
            {isAr ? `تم تحديد ${selectedIds.length} مهام` : `${selectedIds.length} selected`}
          </span>
          <span className="tk-bulk-label">{isAr ? 'الأولوية:' : 'Priority:'}</span>
          <div className="tk-bulk-actions">
            <button
              type="button"
              className="tk-bulk-btn is-high"
              onClick={() => handleBulkPriority('high')}
            >
              🔴 {isAr ? 'عاجلة' : 'High'}
            </button>
            <button
              type="button"
              className="tk-bulk-btn is-normal"
              onClick={() => handleBulkPriority('normal')}
            >
              🔵 {isAr ? 'عادية' : 'Normal'}
            </button>
            <button
              type="button"
              className="tk-bulk-btn is-low"
              onClick={() => handleBulkPriority('low')}
            >
              ⚪ {isAr ? 'منخفضة' : 'Low'}
            </button>
            <button
              type="button"
              className="tk-bulk-btn"
              onClick={() => handleBulkSnooze(1)}
            >
              <CalendarClock size={13} /> {isAr ? 'تأجيل لبكرة' : 'Tomorrow'}
            </button>
            <button
              type="button"
              className="tk-bulk-btn is-danger"
              onClick={handleBulkDelete}
            >
              <Trash2 size={13} /> {isAr ? 'حذف' : 'Delete'}
            </button>
          </div>
          <button
            type="button"
            className="tk-bulk-cancel"
            onClick={() => setSelectedIds([])}
            title={isAr ? 'إلغاء التحديد' : 'Cancel'}
          >
            <X size={16} />
          </button>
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
          <span>📊 {isAr ? 'أدوات مساعدة: أهداف الشهر والمتابعات المتأخرة' : 'Auxiliary Tools: Goals & Inactive Leads'}</span>
          <ChevronDown
            size={16}
            style={{ transform: showAuxTools ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}
          />
        </button>
        {showAuxTools && (
          <div className="tk-tools-accordion__body">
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
