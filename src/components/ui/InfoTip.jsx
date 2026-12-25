import { useState } from 'react';
import { Info } from 'lucide-react';
import Modal from './Modal';
import { cx } from './cx';

// A small «i» that says in a line how a number is counted. It opens a sheet, not a hover bubble, so it works by touch too.
export default function InfoTip({ title, text, label, closeLabel = 'إغلاق', className }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={cx('ui-info', className)} aria-label={label || `${title}: إزاي بيتحسب؟`} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Info size={16} aria-hidden="true" />
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={title} size="sm" closeLabel={closeLabel}>
        <p className="ui-info__text">{text}</p>
      </Modal>
    </>
  );
}
