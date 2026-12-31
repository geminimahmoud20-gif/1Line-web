// Small presentational pieces of the visitor analytics dashboard (theme tokens only).
import { card, LEVEL_STYLE } from './analyticsStyles';
import { RollingText } from '../../ui';
import './analytics-bits.css';


export function Section({ title, hint, children, style }) {
  return (
    <section className="ai-card" style={{ ...card, ...style }}>
      <h3 style={{ margin: 0, fontSize: 'var(--crm-text-md)', color: 'var(--crm-ink)' }}>{title}</h3>
      {hint && <p style={{ margin: '4px 0 12px', fontSize: 'var(--crm-text-xs)', color: 'var(--crm-muted)', lineHeight: 1.6 }}>{hint}</p>}
      {!hint && <div style={{ height: '10px' }} />}
      {children}
    </section>
  );
}

// Beyond this, the previous period was too small for the % to mean anything (e.g. 1 → 35 reads as "+3400%")
const DELTA_CAP = 300;

/** `delta`: % change vs the previous period. undefined = no comparison; null = nothing to compare against. */
export function Kpi({ label, value, sub, tone = 'info', delta, isAr = true }) {
  const capped = typeof delta === 'number' && Math.abs(delta) > DELTA_CAP;
  const deltaNode = delta === undefined ? null : (
    <span
      className={`ai-kpi-delta${delta > 0 ? ' up' : delta < 0 ? ' down' : ''}`}
      title={isAr ? 'مقارنة بنفس عدد الأيام قبل الفترة دي' : 'vs the same number of days before this period'}
    >
      {delta === null ? (isAr ? 'جديد' : 'new') : capped ? `${delta > 0 ? '+' : '-'}${DELTA_CAP}%+` : `${delta > 0 ? '+' : ''}${delta}%`}
    </span>
  );
  return (
    <div className="ai-card" style={{ ...card, padding: '14px 16px' }}>
      <div className="ai-kpi-head">
        <div style={{ fontSize: 'var(--crm-text-xs)', color: 'var(--crm-muted)', fontWeight: 600 }}>{label}</div>
        {deltaNode}
      </div>
      <div style={{ fontSize: 'var(--crm-text-xl)', fontWeight: 800, color: `var(--crm-${tone})`, margin: '4px 0 2px', fontVariantNumeric: 'tabular-nums' }}>{/^[\d.,%]+$/.test(value) ? <RollingText text={value} /> : value}</div>
      {sub && <div style={{ fontSize: 'var(--crm-text-xs)', color: 'var(--crm-faint)' }}>{sub}</div>}
    </div>
  );
}

/** Horizontal bars: rows = [{ key, label, value, sub? }] */
export function BarList({ rows, tone = 'info', empty, format = (v) => v.toLocaleString('en-US') }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.some((r) => r.value > 0)) {
    return <p style={{ margin: 0, fontSize: 'var(--crm-text-sm)', color: 'var(--crm-faint)' }}>{empty}</p>;
  }
  return (
    <div className="ai-bars" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {rows.map((r) => (
        <div key={r.key}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', fontSize: 'var(--crm-text-sm)', color: 'var(--crm-body)' }}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label}</span>
            <strong style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--crm-ink)' }}>{format(r.value)}{r.sub ? <span style={{ color: 'var(--crm-faint)', fontWeight: 500 }}> {r.sub}</span> : null}</strong>
          </div>
          <div style={{ height: '6px', background: 'var(--crm-subtle)', borderRadius: '4px', marginTop: '4px', overflow: 'hidden' }}>
            <div className="ai-bars__fill" style={{ width: `${(r.value / max) * 100}%`, height: '100%', background: `var(--crm-${tone}-solid, var(--crm-${tone}))`, borderRadius: '4px' }} />
          </div>
        </div>
      ))}
    </div>
  );
}

// 'YYYY-MM-DD' → 'DD/MM', read left-to-right even inside Arabic text
const shortDay = (day) => { const [, m, d] = day.split('-'); return `${d}/${m}`; };

/** Daily columns: days = [{ day, value, mark }] (mark = leads that day). Oldest day first, always left-to-right. */
export function DayColumns({ days, isAr }) {
  const max = Math.max(1, ...days.map((d) => d.value));
  const yTicks = [max, Math.round(max / 2), 0];
  // Label every day when there's room (7/30-day views); sample for longer ranges so labels don't overlap
  const labelEvery = days.length <= 10 ? 1 : Math.max(1, Math.ceil(days.length / 10));

  return (
    <div className="ai-daychart">
      <div className="ai-daychart-yaxis">
        {yTicks.map((v, i) => <span key={i}>{v.toLocaleString('en-US')}</span>)}
      </div>
      <div className="ai-daychart-body">
        <div className="ai-daychart-row" role="img" aria-label={isAr ? 'الزيارات اليومية' : 'Daily visits'}>
          {days.map((d) => (
            <div key={d.day} className="ai-daychart-col"
              title={`${shortDay(d.day)} — ${isAr ? 'زيارات' : 'visits'} ${d.value}${d.mark ? ` • ${isAr ? 'طلبات' : 'leads'} ${d.mark}` : ''}`}>
              <div className="ai-daychart-bar" style={{ height: `${Math.max(2, (d.value / max) * 85)}%`, opacity: d.value ? 1 : 0.25 }}>
                {d.mark > 0 && <span className="ai-daychart-mark" />}
              </div>
            </div>
          ))}
        </div>
        <div className="ai-daychart-labels">
          {days.map((d, i) => (
            <div key={d.day} className="ai-daychart-label">
              {(i === 0 || i === days.length - 1 || i % labelEvery === 0) ? shortDay(d.day) : ''}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}


export function LevelBadge({ level, score, isAr }) {
  const s = LEVEL_STYLE[level] || LEVEL_STYLE.cold;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '2px 8px', borderRadius: '999px', fontSize: 'var(--crm-text-xs)', fontWeight: 700, background: `var(--crm-${s.tone}-soft)`, color: `var(--crm-${s.tone})`, whiteSpace: 'nowrap' }}>
      {isAr ? s.ar : s.en}{typeof score === 'number' ? ` • ${score}` : ''}
    </span>
  );
}
