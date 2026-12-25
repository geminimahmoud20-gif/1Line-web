import { REPORT_SIDES } from '../../utils/reportSides';
import { SegmentedControl } from '../ui';

/**
 * One side at a time, buyers or owners, instead of two long reports under each other. The other side stays in the page,
 * hidden, so an export or a print still has both. counts: { buyer, seller } urgent things waiting, shown on the switch.
 */
export default function SideReports({ side, onSide, isAr = true, counts = {}, children }) {
  const name = (s) => (isAr ? s.ar : s.en);
  const options = REPORT_SIDES.map((s) => ({
    value: s.id,
    label: (
      <>
        {name(s)}
        {counts[s.id] > 0 && <span className="pr-urgent">{counts[s.id]} {isAr ? 'عاجل' : 'urgent'}</span>}
      </>
    )
  }));
  return (
    <>
      <SegmentedControl className="pr-seg" label={isAr ? 'نوع العميل' : 'Client side'} value={side} onChange={onSide} options={options} />
      {REPORT_SIDES.map((s) => (
        <section key={s.id} className="pr-side" data-side={name(s)} aria-label={name(s)} hidden={s.id !== side}>
          <h2 className="pr-side__title">{name(s)}</h2>
          {children(s)}
        </section>
      ))}
    </>
  );
}
