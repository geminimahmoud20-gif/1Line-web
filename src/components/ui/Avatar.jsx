import { cx } from './cx';

const initials = (name = '') => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('') || '؟';

const TONES = ['info', 'violet', 'teal', 'rose', 'warning', 'success'];
// The same name always gets the same colour
const toneOf = (name = '') => TONES[[...name.trim()].reduce((n, ch) => (n * 31 + ch.codePointAt(0)) % 997, 7) % TONES.length];

/** `toned`: a colour of its own per name, so people are told apart at a glance in a list */
export function Avatar({ name, src, size = 'md', toned = false, className }) {
  return (
    <span className={cx('ui-avatar', size !== 'md' && `ui-avatar--${size}`, toned && `ui-avatar--toned ui-tone-${toneOf(name)}`, className)} aria-hidden={name ? undefined : true} title={name}>
      {src ? <img src={src} alt={name || ''} /> : initials(name)}
    </span>
  );
}

// Text label shown above its child on hover and keyboard focus. Prefer IconButton's own label for icon buttons.
export function Tooltip({ content, children }) {
  return (
    <span className="ui-tip">
      {children}
      <span className="ui-tip__bubble" role="tooltip">{content}</span>
    </span>
  );
}
