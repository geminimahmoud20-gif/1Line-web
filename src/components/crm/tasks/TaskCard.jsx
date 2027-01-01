import { useMemo } from 'react';
import { Clock, MapPin, ListChecks, Repeat, Phone, MessageSquare, CheckCircle2, Circle } from 'lucide-react';
import { daysLate, parseTaskNote, dueLabel } from '../../../utils/tasks';
import { getAreas } from '../../../utils/areasData';
import { shortAreaName } from '../../../utils/areaLookup';
import { PriorityPicker, SnoozePicker } from './TaskPickers';

const allAreas = getAreas();
const areaLabel = (id, areas, isAr) => shortAreaName(areas.find((a) => a.id === id), areas, isAr) || id;

/**
 * Modern Task Row (Card in List View)
 */
export default function TaskCard({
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
