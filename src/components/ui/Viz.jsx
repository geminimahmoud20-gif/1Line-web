import { useState } from 'react';
import { cx } from './cx';
import RollingText from './RollingText';
import { niceMax, fmt } from '../../utils/chartMath';

// Small visuals for dashboards, drawn from the design tokens (colour through .ui-tone-*), no chart library.
// The widths and heights are data, so they are the only inline styles here.

const clamp = (n) => Math.max(0, Math.min(100, Number(n) || 0));

/** A progress bar. value/max → fill; `over` (value past max) shows the overflow in the danger tone. */
export function Meter({ value = 0, max = 100, tone = 'info', label, valueText, size = 'md', className }) {
  const pct = max > 0 ? (value / max) * 100 : 0;
  const t = pct > 100 ? 'danger' : tone;
  return (
    <div className={cx('ui-meter', `ui-meter--${size}`, `ui-tone-${t}`, className)}>
      {(label || valueText) && (
        <span className="ui-meter__head">
          {label && <span className="ui-meter__label">{label}</span>}
          {valueText && <span className="ui-meter__value">{valueText}</span>}
        </span>
      )}
      <span className="ui-meter__track" role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-label={typeof label === 'string' ? label : undefined}>
        <span className="ui-meter__fill" style={{ width: `${clamp(pct)}%` }} />
      </span>
    </div>
  );
}

/** A ring that fills to `value` percent, with a big number in the middle */
export function RingGauge({ value, tone = 'info', size = 88, center, caption }) {
  const R = 40;
  const C = 2 * Math.PI * R;
  const v = value === null || value === undefined ? 0 : clamp(value);
  return (
    <div className={cx('ui-ring', `ui-tone-${tone}`)} style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
        <circle className="ui-ring__track" cx="50" cy="50" r={R} />
        <circle className="ui-ring__fill" cx="50" cy="50" r={R} strokeDasharray={`${(v / 100) * C} ${C}`} transform="rotate(-90 50 50)" />
      </svg>
      <span className="ui-ring__center">
        <strong>{typeof (center ?? '') === 'string' ? <RollingText text={center ?? (value === null || value === undefined ? '—' : `${Math.round(value)}%`)} /> : center}</strong>
        {caption && <small>{caption}</small>}
      </span>
    </div>
  );
}

/** One bar split into parts: [{ id, value, tone, label }] (a stage's on-time and late clients) */
export function StackBar({ parts = [], total, ariaLabel }) {
  const sum = total ?? parts.reduce((n, p) => n + (p.value || 0), 0);
  return (
    <span className="ui-stack" role="img" aria-label={ariaLabel}>
      {sum > 0 && parts.filter((p) => p.value > 0).map((p) => (
        <span key={p.id} className={cx('ui-stack__part', `ui-tone-${p.tone || 'info'}`)} style={{ width: `${(p.value / sum) * 100}%` }} title={p.label ? `${p.label}: ${fmt(p.value)}` : undefined} />
      ))}
    </span>
  );
}

/**
 * Vertical bars, one per label (months). series: [{ id, label, values: number[], tone }] side by side;
 * time runs left to right, also on an Arabic page. `targets` draws a pale bar behind each column (the plan),
 * and with onSelect(index) each column is a button that reads its numbers out on hover or focus and opens them.
 */
export function ColumnChart({ series = [], labels = [], height = 180, ariaLabel, valueText = fmt, targets, targetLabel = '', onSelect, hint = '' }) {
  const [at, setAt] = useState(null);
  const top = Math.max(0, ...series.flatMap((s) => s.values), ...(targets || []));
  // a finer ceiling than niceMax for the tall plan chart, so 214K does not sit under 500K
  const unit = 10 ** Math.floor(Math.log10(top || 1));
  const max = onSelect && top > 0 ? [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((k) => k * unit >= top) * unit : niceMax(top);
  const pct = (v) => `${v > 0 ? Math.max(2, (v / max) * 100) : 0}%`;
  const say = (i) => [labels[i], ...series.map((s) => `${s.label} ${valueText(s.values[i] || 0)}`), targets && `${targetLabel} ${valueText(targets[i] || 0)}`].filter(Boolean).join(' · ');
  const Group = onSelect ? 'button' : 'div';
  return (
    <figure className="ui-cols">
      <ul className="ui-chart__legend">
        {series.map((s) => (
          <li key={s.id} className={`ui-tone-${s.tone || 'info'}`}>
            <span className="ui-chart__swatch" aria-hidden="true" />
            <span className="ui-chart__legend-label">{s.label}</span>
          </li>
        ))}
        {targets && (
          <li>
            <span className="ui-chart__swatch ui-cols__swatch--target" aria-hidden="true" />
            <span className="ui-chart__legend-label">{targetLabel}</span>
          </li>
        )}
      </ul>
      <div className="ui-cols__plot" dir="ltr" role={onSelect ? 'group' : 'img'} aria-label={ariaLabel} style={{ height }}>
        <span className="ui-cols__ymax">{valueText(max)}</span>
        {labels.map((label, i) => (
          <Group
            className="ui-cols__group"
            key={label}
            {...(onSelect ? { type: 'button', 'aria-label': say(i), onClick: () => onSelect(i), onPointerEnter: () => setAt(i), onPointerLeave: () => setAt(null), onFocus: () => setAt(i), onBlur: () => setAt(null) } : {})}
          >
            <span className="ui-cols__bars">
              {targets && targets[i] > 0 && <span className="ui-cols__target" style={{ height: pct(targets[i]) }} title={`${targetLabel} · ${label}: ${valueText(targets[i])}`} />}
              {series.map((s) => {
                const v = s.values[i] || 0;
                return (
                  <span key={s.id} className={cx('ui-cols__bar', `ui-tone-${s.tone || 'info'}`)} style={{ height: pct(v) }} title={onSelect ? undefined : `${s.label} · ${label}: ${valueText(v)}`}>
                    {v > 0 && <span className="ui-cols__tip">{valueText(v)}</span>}
                  </span>
                );
              })}
            </span>
            <span className="ui-cols__label">{label}</span>
          </Group>
        ))}
      </div>
      {onSelect && <p className="ui-chart__say" aria-hidden="true">{at !== null ? say(at) : hint || '\u00A0'}</p>}
    </figure>
  );
}

/** A coloured round icon for a tile or a list row */
export function IconBadge({ icon, tone = 'info', size = 'md' }) {
  return <span className={cx('ui-iconbadge', `ui-iconbadge--${size}`, `ui-tone-${tone}`)} aria-hidden="true">{icon}</span>;
}
