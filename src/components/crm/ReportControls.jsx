import { useEffect, useRef, useState } from 'react';
import { PRESETS, COMPARES, dayOf, rangeText } from '../../utils/reportPeriods';

/** Period chips, custom dates and the comparison choice, shared by every report tab. State lives in the hub. */
export default function ReportControls({ ctl, range, prevRange, now, isAr, showCompare = true }) {
  const L = (ar, en) => (isAr ? ar : en);
  const { preset, setPreset, setCustom, mode, setMode } = ctl;

  // The chip row scrolls horizontally with no visible scrollbar; when every preset doesn't fit
  // (narrow phones, or a long list), a faded edge hints there's more to scroll to — but only the
  // edge that actually hides a chip right now, not both edges just because the row overflows.
  // `scrollLeft` starts at 0 and grows toward the reading-end side in every evergreen browser,
  // positive in LTR and negative in RTL, so Math.abs() reads as a 0..max distance either way.
  const chipsRef = useRef(null);
  const [fadeLeft, setFadeLeft] = useState(false);
  const [fadeRight, setFadeRight] = useState(false);
  useEffect(() => {
    const el = chipsRef.current;
    if (!el) return undefined;
    const check = () => {
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 1) { setFadeLeft(false); setFadeRight(false); return; }
      const pos = Math.min(max, Math.abs(el.scrollLeft));
      const canScrollToStart = pos > 1;
      const canScrollToEnd = pos < max - 1;
      if (isAr) { setFadeRight(canScrollToStart); setFadeLeft(canScrollToEnd); }
      else { setFadeLeft(canScrollToStart); setFadeRight(canScrollToEnd); }
    };
    check();
    el.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    return () => { el.removeEventListener('scroll', check); window.removeEventListener('resize', check); };
  }, [isAr]);

  return (
    <div className="pr-controls">
      <div ref={chipsRef} className={`pr-chips${fadeLeft ? ' fade-left' : ''}${fadeRight ? ' fade-right' : ''}`} role="group" aria-label={L('الفترة', 'Period')}>
        {PRESETS.map((p) => (
          <button key={p.id} type="button" className={preset === p.id ? 'is-on' : ''} aria-pressed={preset === p.id} onClick={() => setPreset(p.id)}>{isAr ? p.ar : p.en}</button>
        ))}
      </div>
      {preset === 'custom' && (
        <div className="pr-custom">
          <label><span>{L('من', 'From')}</span><input type="date" value={range.from} max={dayOf(now)} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value, to: c.to || range.to }))} /></label>
          <label><span>{L('إلى', 'To')}</span><input type="date" value={range.to} max={dayOf(now)} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value, from: c.from || range.from }))} /></label>
        </div>
      )}
      {showCompare && (
        <label className="pr-compare"><span>{L('قارن بـ', 'Compare with')}</span>
          <select value={mode} onChange={(e) => setMode(e.target.value)}>{COMPARES.map((c) => <option key={c.id} value={c.id}>{isAr ? c.ar : c.en}</option>)}</select>
        </label>
      )}
      <p className="pr-range"><b>{rangeText(range)}</b> ({range.days} {L('يوم', 'days')}){prevRange && <> · {L('مقابل', 'vs')} <b>{rangeText(prevRange)}</b></>}{prevRange?.until && <> · {L('اليوم لسه ماخلصش، فالمقارنة لحد نفس الساعة', 'Today is not over: compared up to the same time')}</>}</p>
    </div>
  );
}
