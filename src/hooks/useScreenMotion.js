import { useLayoutEffect } from 'react';
import { reducedMotion, useCardLight } from './useCardLight';

// The entrance of every CRM screen (components/crm/crm-motion.css draws it). It plays once, when a screen opens, on marks this
// hook puts and takes away, so a saved change, a filter, a moved deal or a live update never replays it.
// The reports hub has its own (useReportMotion).

// Cards the light under the mouse follows. The same list is in crm-motion.css
const CARDS = '.ui-card, .crm-kpi, .crm-stat-card, .crm-metric-card-executive, .smh__kpi, .crm-auto-kpi, .crm-auto-card, .tm-card, .dvp-card, .agent-rank-card, .ai-card, .dm-card';
// What comes in one after the other. Each line is a kind: it plays when it first shows, for lists that arrive after the page
const KINDS = [
  ...CARDS.split(', '),
  '.clt-row', '.crm-inbox__list > *', '.tk-card', '.kanban-stage-column', '.smh__list > *', '.crm-prow',
  '.vw-todo', '.vw-day', '.vw-strip', '.vw-agenda > *', '.cxi-card', '.cxi-row', '.ad-row', '.tc-item', '.al-row',
  '.backup-history-row', '.crm-alerts-box', '.crm-ss__item', '.crm-card', '.ce-card', '.crm-modern-table tbody > tr', '.admin-table tbody > tr'
];
const ITEMS = KINDS.join(', ');
const CHARTS = '.ui-bars, .ui-meter, .ui-ring, .ui-cols, .ui-chart, .ui-donut, .ui-stack, .ui-spark, .xs-funnel, .pr-funnel, .ai-bars, .ai-daychart';
const LOADING = '.ui-skeleton, .clt-loading, .crm-system-subtab-loading';
const SKIP = '.pr-hub, .crm-notices, [role="dialog"], [aria-modal="true"], .crm-modal-overlay';
const WAIT_FOR_DATA = 10000; // a list that takes longer than this just appears
const ENTER_MS = 1600; // longer than the last card's turn, so the mark never outlives what it plays
const DRAW_MS = 2600;

const inView = (el) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.top < window.innerHeight && r.bottom > 0 && r.left < window.innerWidth && r.right > 0;
};
// offsetParent is null for what is hidden, and for floating parts (chat button, toasts), which stay as they are
const shown = (el) => el.offsetParent && !el.matches(SKIP);

// The parts of a page that hold no card or row of their own (its header, its filters, a form), in reading order with those that are
function partsOf(el, depth = 0, out = []) {
  const children = [...el.children].filter(shown);
  for (const child of children) {
    if (child.matches(ITEMS)) out.push(child);
    else if (child.querySelector(ITEMS) || (depth < 4 && children.length === 1 && child.children.length > 0)) {
      if (child.tagName !== 'TABLE' && depth < 6) partsOf(child, depth + 1, out);
      else out.push(...child.querySelectorAll(ITEMS));
    } else out.push(child);
  }
  return out;
}

/** ref: the content area; view: changes when another screen opens */
export function useScreenMotion(ref, view) {
  useCardLight(ref, CARDS);

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || reducedMotion() || !window.IntersectionObserver) return undefined;
    const timers = [];
    const marked = new Set();
    const played = new Set();
    const mark = (el, name, ms) => {
      el.setAttribute(name, '');
      marked.add(el);
      if (ms) timers.push(setTimeout(() => el.removeAttribute(name), ms));
    };
    const reached = new IntersectionObserver((entries) => entries.forEach(({ target, isIntersecting }) => {
      if (!isIntersecting) return;
      reached.unobserve(target);
      target.removeAttribute('data-wait');
      timers.push(setTimeout(() => target.removeAttribute('data-draw'), DRAW_MS));
    }), { threshold: 0.15 });
    // What was already on the page when this view opened (a sub-menu, the frame around the tabs) does not move again
    const old = root.motionSeen || new WeakSet();
    root.motionSeen = old;

    const play = () => {
      const parts = partsOf(root).filter((el) => !old.has(el));
      const kindOf = (el) => KINDS.find((k) => el.matches(k)) || (el.querySelector(LOADING) || el.matches(LOADING) ? '' : 'part');
      const fresh = parts.filter((el) => { const k = kindOf(el); return k && !played.has(k); });
      fresh.forEach((el) => played.add(kindOf(el)));
      parts.forEach((el) => { if (kindOf(el)) old.add(el); });
      fresh.filter(inView).forEach((el, i) => { el.style.setProperty('--rise', String(Math.min(i, 8))); mark(el, 'data-enter', ENTER_MS); });
      root.querySelectorAll(CHARTS).forEach((chart) => {
        if (old.has(chart) || chart.closest(SKIP) || chart.parentElement.closest(CHARTS)) return;
        old.add(chart);
        mark(chart, 'data-draw');
        if (!inView(chart)) mark(chart, 'data-wait');
        reached.observe(chart);
      });
    };
    play();
    const late = new MutationObserver(play);
    late.observe(root, { childList: true, subtree: true });
    timers.push(setTimeout(() => late.disconnect(), WAIT_FOR_DATA));
    return () => {
      late.disconnect();
      reached.disconnect();
      timers.forEach(clearTimeout);
      marked.forEach((el) => ['data-enter', 'data-draw', 'data-wait'].forEach((a) => el.removeAttribute(a)));
    };
  }, [ref, view]);
}
