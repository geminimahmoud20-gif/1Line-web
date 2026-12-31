import { useEffect, useLayoutEffect } from 'react';

// The moving parts of the reports hub that CSS cannot do alone (report-motion.css draws them).
const CARDS = '.xs-card, .ui-kpi, .pr-card, .rd-card, .rd-kpi, .rd-score__item, .rd-alert, .dpm-card, .ar-person, .gl-card, .pdr-card, .yp-kpi-card, .yp-panel, .yp-q-card';
const CHARTS = '.ui-bars, .ui-meter, .ui-ring, .ui-cols, .ui-chart, .ui-donut, .ui-stack, .xs-funnel, .pr-funnel, .gl-bar, .yp-gauge-svg, .yp-mini-bar, .yp-ring, .yp-pfunnel, .yp-chart-svg';
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * bodyRef: the open report; view: changes when another report, or the other side of it, opens. Cards get their turn (--rise) in reading order, a chart
 * below the fold waits (data-wait) and is drawn when it is reached, and the card under the mouse knows where the light is (--mx, --my).
 */
export function useReportMotion(bodyRef, view) {
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body || reduced() || !window.IntersectionObserver) return undefined;
    const fold = window.innerHeight;
    [...body.querySelectorAll(CARDS)].filter((card) => card.offsetParent).forEach((card, i) => card.style.setProperty('--rise', String(Math.min(i, 8))));
    const seen = new IntersectionObserver((entries) => entries.forEach((e) => {
      if (!e.isIntersecting) return;
      delete e.target.dataset.wait;
      seen.unobserve(e.target);
    }), { threshold: 0.15 });
    const waiting = [...body.querySelectorAll(CHARTS)].filter((c) => { const r = c.getBoundingClientRect(); return r.height > 0 && r.top > fold; });
    waiting.forEach((c) => { c.dataset.wait = ''; seen.observe(c); });
    return () => { seen.disconnect(); waiting.forEach((c) => { delete c.dataset.wait; }); };
  }, [bodyRef, view]);

  useEffect(() => {
    const body = bodyRef.current;
    if (!body || reduced() || !window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return undefined;
    let frame = 0;
    const move = (e) => {
      const card = e.target.closest?.(CARDS);
      if (!card || frame) return;
      const { clientX, clientY } = e;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const r = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${Math.round(clientX - r.left)}px`);
        card.style.setProperty('--my', `${Math.round(clientY - r.top)}px`);
      });
    };
    body.addEventListener('pointermove', move, { passive: true });
    return () => { cancelAnimationFrame(frame); body.removeEventListener('pointermove', move); };
  }, [bodyRef]);
}
