import { useEffect, useState, useRef } from 'react';
import { ChevronDown, Check, CalendarClock } from 'lucide-react';
import { PRIORITIES, SNOOZE_OPTIONS } from '../../../utils/tasks';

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
