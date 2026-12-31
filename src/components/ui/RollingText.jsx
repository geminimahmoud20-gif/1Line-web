import { useLayoutEffect, useRef } from 'react';
import { cx } from './cx';
import { rollCells, rollStrip } from '../../utils/rollDigits';

const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';

function roll(el, from, to) {
  const layer = document.createElement('span');
  layer.className = 'ui-roll__layer';
  layer.setAttribute('aria-hidden', 'true');
  const running = rollCells(from, to).map((cell, i) => {
    const col = document.createElement('i');
    layer.append(col);
    if (cell.from === cell.to) { col.dataset.strip = cell.to; return null; }
    const { digits, up } = rollStrip(cell);
    col.dataset.strip = digits.join('\n');
    const end = `translateY(${-((digits.length - 1) / digits.length) * 100}%)`;
    const frames = up ? ['translateY(0)', end] : [end, 'translateY(0)'];
    return col.animate({ transform: frames }, { duration: 750 + i * 45, easing: EASE, fill: 'both' });
  }).filter(Boolean);
  if (!running.length) return () => {};
  el.append(layer);
  el.classList.add('is-rolling');
  const stop = () => { layer.remove(); el.classList.remove('is-rolling'); };
  Promise.all(running.map((a) => a.finished)).then(stop, () => {});
  return () => { running.forEach((a) => a.cancel()); stop(); };
}

/**
 * A figure whose digits roll to their new value, like a counter. The span always holds the final text: the moving
 * digits are drawn over it by CSS (attr), so an export, a print or a screen reader never meets a half-way number.
 */
export default function RollingText({ text: value, className }) {
  const text = String(value ?? '');
  const ref = useRef(null);
  const shown = useRef('');
  useLayoutEffect(() => {
    const el = ref.current;
    const still = !el.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (still || !window.IntersectionObserver) { shown.current = text; return undefined; }
    let stop = () => {};
    const start = () => { stop = roll(el, shown.current, text); shown.current = text; };
    const box = el.getBoundingClientRect();
    if (box.height > 0 && box.top < window.innerHeight && box.bottom > 0) { start(); return () => stop(); }
    // Below the fold, or in a closed part: it rolls when it is first seen
    const seen = new IntersectionObserver(([e]) => { if (e.isIntersecting) { seen.disconnect(); start(); } });
    seen.observe(el);
    return () => { seen.disconnect(); stop(); };
  }, [text]);
  return <span ref={ref} className={cx('ui-num ui-roll', className)}>{text}</span>;
}
