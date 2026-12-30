import { useState } from 'react';
import { CalendarDays, Check, ChevronDown, GitCompareArrows } from 'lucide-react';
import { PRESETS, COMPARES, dayOf, rangeText } from '../../utils/reportPeriods';
import { Button, Input, Modal } from '../ui';

/**
 * The period and what it is compared with, on one line that stays at the top while the report scrolls. Each opens its choices
 * (a bottom sheet on phones). Shared by every report tab; the state lives in the hub.
 */
export default function ReportControls({ ctl, range, prevRange, now, isAr, inline = false }) {
  const L = (ar, en) => (isAr ? ar : en);
  const { preset, setPreset, custom, setCustom, mode, setMode } = ctl;
  const [open, setOpen] = useState(null); // 'period' | 'compare'
  const [draft, setDraft] = useState(null); // custom dates being picked: applied together, not one by one
  const today = dayOf(now);
  const periodName = PRESETS.find((p) => p.id === preset) || PRESETS[3];
  const compareName = COMPARES.find((c) => c.id === mode) || COMPARES[0];
  const close = () => { setOpen(null); setDraft(null); };
  const pickPeriod = (id) => {
    if (id === 'custom') { setDraft(preset === 'custom' && custom.from ? custom : { from: range.from, to: range.to }); return; }
    setPreset(id);
    close();
  };
  const applyDates = (e) => {
    e.preventDefault();
    setCustom(draft);
    setPreset('custom');
    close();
  };
  const sameHour = L('اليوم لسه ماخلصش، فالمقارنة لحد نفس الساعة', 'Today is not over: compared up to the same time');
  const option = (key, on, name, note, pick) => (
    <li key={key}>
      <button type="button" aria-pressed={on} onClick={pick}>
        <span><b>{name}</b>{note && <small>{note}</small>}</span>
        {on && <Check size={20} aria-hidden="true" />}
      </button>
    </li>
  );

  return (
    <div className={inline ? 'pr-filter pr-filter--inline' : 'pr-filter'}>
      <div className="pr-filter__line" role="group" aria-label={L('الفترة والمقارنة', 'Period and comparison')}>
        <button type="button" className="pr-filter__btn" aria-haspopup="dialog" onClick={() => setOpen('period')}>
          <CalendarDays size={15} aria-hidden="true" />
          <span>{preset === 'custom' ? rangeText(range, isAr) : L(periodName.ar, periodName.en)}</span>
          <ChevronDown size={15} aria-hidden="true" />
        </button>
        <button type="button" className="pr-filter__btn" aria-haspopup="dialog" onClick={() => setOpen('compare')}>
          <GitCompareArrows size={15} aria-hidden="true" />
          <span>{L(compareName.short_ar, compareName.short_en)}</span>
          <ChevronDown size={15} aria-hidden="true" />
        </button>
      </div>
      {!inline && <p className="pr-range"><b>{rangeText(range, isAr)}</b> ({range.days} {L('يوم', 'days')}){prevRange && <span className="pr-range__vs"> · {L('مقابل', 'vs')} <b>{rangeText(prevRange, isAr)}</b>{prevRange.until && <> · {sameHour}</>}</span>}</p>}

      <Modal open={open === 'period'} onClose={close} title={L('الفترة', 'Period')} size="sm" closeLabel={L('إغلاق', 'Close')}>
        {draft ? (
          <form className="pr-dates" onSubmit={applyDates}>
            <Input type="date" label={L('من', 'From')} value={draft.from} max={today} required onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))} />
            <Input type="date" label={L('إلى', 'To')} value={draft.to} max={today} required onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))} />
            <Button type="submit" block>{L('اعرض الفترة دي', 'Show this period')}</Button>
            <Button variant="ghost" block onClick={() => setDraft(null)}>{L('رجوع', 'Back')}</Button>
          </form>
        ) : (
          <ul className="pr-menu">
            {PRESETS.map((p) => option(p.id, preset === p.id, L(p.ar, p.en), preset === p.id ? rangeText(range, isAr) : '', () => pickPeriod(p.id)))}
          </ul>
        )}
      </Modal>
      <Modal open={open === 'compare'} onClose={close} title={L('قارن بـ', 'Compare with')} size="sm" closeLabel={L('إغلاق', 'Close')}>
        <ul className="pr-menu">
          {COMPARES.map((c) => option(c.id, mode === c.id, L(c.ar, c.en), mode === c.id && prevRange ? `${rangeText(prevRange, isAr)}${prevRange.until ? ` · ${sameHour}` : ''}` : '', () => { setMode(c.id); close(); }))}
        </ul>
      </Modal>
    </div>
  );
}
