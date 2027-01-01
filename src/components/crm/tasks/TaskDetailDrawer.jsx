import { useEffect, useMemo, useState } from 'react';
import { Trash2, ExternalLink, Phone, MessageSquare, Calendar, X } from 'lucide-react';
import {
  PRIORITIES, KINDS, DUE_PRESETS, RECURRENCE_OPTIONS,
  editPatch, dueFromPreset, dayKeyFrom, parseTaskNote, formatTaskNote
} from '../../../utils/tasks';
import { getAreas } from '../../../utils/areasData';
import { shortAreaName } from '../../../utils/areaLookup';
import { getGoogleCalendarUrl, downloadIcsFile } from '../../../utils/calendarHelper';
import AreaOptions from '../../common/AreaOptions';
import Drawer from '../../ui/Drawer';

const dayOnly = (v) => String(v || '').slice(0, 10);
const timeOnly = (v) => (String(v || '').length > 10 ? String(v).slice(11, 16) : '');
const allAreas = getAreas();
const areaLabel = (id, areas, isAr) => shortAreaName(areas.find((a) => a.id === id), areas, isAr) || id;

/**
 * Modern Task Detail Drawer
 * Opens smoothly on the side to show full task context, client details, notes, subtasks and priority editor.
 */
export default function TaskDetailDrawer({
  open,
  onClose,
  task,
  lead,
  isAr,
  onSave,
  onDelete,
  onUpdatePriority,
  onOpenLead,
  onCall,
  onWhatsApp,
  canDelete
}) {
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
