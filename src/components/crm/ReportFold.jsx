import { ChevronDown } from 'lucide-react';

/** A part of a report that starts closed. Its content is in the page all the same, so it is exported and printed. */
export default function ReportFold({ title, note, badge = null, children }) {
  return (
    <details className="xs-card pr-collapse">
      <summary className="pr-collapse__sum">
        <span>{title} {note && <small>{note}</small>}</span>
        {badge}
        <ChevronDown size={20} aria-hidden="true" className="pr-collapse__arrow" />
      </summary>
      <div className="pr-collapse__body">{children}</div>
    </details>
  );
}
