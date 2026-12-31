import { useEffect, useRef, useState } from 'react';
import { m } from 'motion/react';
import { MoreHorizontal } from 'lucide-react';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { Modal, motionPresets } from '../ui';

const SHOWN = 4;
const SLIDE = { duration: motionPresets.DUR.slow, ease: motionPresets.EASE_OUT };

/**
 * The report sections. A wide screen shows them all; a phone shows four and «المزيد», and an open section that is not one
 * of the first four takes the last place, so where you are is always on screen.
 */
export default function ReportTabs({ tabs, value, onChange, isAr = true }) {
  const L = (ar, en) => (isAr ? ar : en);
  const narrow = useMediaQuery('(max-width: 899px)');
  const [more, setMore] = useState(false);
  const refs = useRef({});
  const moved = useRef(false);
  const first = tabs.slice(0, SHOWN);
  const shown = !narrow ? tabs : first.some((t) => t.id === value) ? first : [...tabs.slice(0, SHOWN - 1), tabs.find((t) => t.id === value)];

  // Arrow keys move the focus along with the open tab; a click leaves it where it is
  useEffect(() => { if (moved.current) { moved.current = false; refs.current[value]?.focus(); } }, [value]);
  const onKey = (e) => {
    const step = { ArrowLeft: isAr ? 1 : -1, ArrowRight: isAr ? -1 : 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const i = shown.findIndex((t) => t.id === value);
    moved.current = true;
    onChange(shown[(i + step + shown.length) % shown.length].id);
  };
  const pick = (id) => { setMore(false); onChange(id); };

  return (
    <div className="pr-tabs-wrap">
      <div className="pr-tabs" role="tablist" aria-label={L('أقسام التقارير', 'Report sections')} onKeyDown={onKey}>
        {shown.map((t) => {
          const Icon = t.icon;
          const on = t.id === value;
          return (
            <button key={t.id} ref={(el) => { refs.current[t.id] = el; }} id={`pr-tab-${t.id}`} type="button" role="tab" aria-selected={on} aria-controls={on ? `pr-panel-${t.id}` : undefined} tabIndex={on ? 0 : -1} title={L(t.ar, t.en)} className={on ? 'is-on' : ''} onClick={() => onChange(t.id)}>
              {on && <m.i layoutId="pr-tabs-pill" className="pr-tabs__pill" transition={SLIDE} aria-hidden="true" />}
              <Icon size={16} aria-hidden="true" />
              <span>{L(t.short_ar || t.ar, t.short_en || t.en)}</span>
            </button>
          );
        })}
      </div>
      {narrow && (
        <button type="button" className="pr-tabs__more" aria-haspopup="dialog" onClick={() => setMore(true)}>
          <MoreHorizontal size={16} aria-hidden="true" />
          <span>{L('المزيد', 'More')}</span>
        </button>
      )}
      <Modal open={more} onClose={() => setMore(false)} title={L('كل التقارير', 'All reports')} closeLabel={L('إغلاق', 'Close')}>
        <ul className="pr-menu">
          {tabs.map((t) => {
            const Icon = t.icon;
            return (
              <li key={t.id}>
                <button type="button" aria-current={t.id === value ? 'page' : undefined} onClick={() => pick(t.id)}>
                  <Icon size={20} aria-hidden="true" />
                  <span><b>{L(t.ar, t.en)}</b><small>{L(t.q_ar, t.q_en)}</small></span>
                </button>
              </li>
            );
          })}
        </ul>
      </Modal>
    </div>
  );
}
