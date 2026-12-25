import './performance-report.css';

/** A number inside a table or a sentence that opens the list behind it; zero has nothing to open, so it stays text */
export default function ReportNumber({ n = 0, label, onOpen, children }) {
  const text = children ?? Number(n || 0).toLocaleString('en-US');
  if (!onOpen || !(n > 0)) return text;
  return <button type="button" className="pr-cell" aria-label={label ? `${label}: ${n}` : undefined} onClick={onOpen}>{text}</button>;
}
