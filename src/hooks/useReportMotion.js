import { useLayoutEffect } from 'react';
import { reducedMotion, useCardLight } from './useCardLight';

// The moving parts of the reports hub that CSS cannot do alone (report-motion.css draws them).
const CARDS = '.xs-card, .ui-kpi, .pr-card, .rd-card, .rd-kpi, .rd-score__item, .rd-alert, .dpm-card, .ar-person, .gl-card, .pdr-card, .yp-kpi-card, .yp-panel, .yp-q-card';
const CHARTS = '.ui-bars, .ui-meter, .ui-ring, .ui-cols, .ui-chart, .ui-donut, .ui-stack, .xs-funnel, .pr-funnel, .gl-bar, .yp-gauge-svg, .yp-mini-bar, .yp-ring, .yp-pfunnel, .yp-chart-svg';

/**
 * bodyRef: the open report; view: changes when another report, or the other side of it, opens. Cards get their turn (--rise) in reading order, a chart
 * below the fold waits (data-wait) and is drawn when it is reached, and the card under the mouse knows where the light is (--mx, --my).
 */
export function useReportMotion(bodyRef, view) {
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body || reducedMotion() || !window.IntersectionObserver) return undefined;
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

  useCardLight(bodyRef, CARDS);
}
