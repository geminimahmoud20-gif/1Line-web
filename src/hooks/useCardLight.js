import { useEffect } from 'react';

export const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Tells the card under the mouse where the light is (--mx, --my); components/crm/crm-motion.css draws it */
export function useCardLight(ref, cards) {
  useEffect(() => {
    const body = ref.current;
    if (!body || reducedMotion() || !window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return undefined;
    let frame = 0;
    const move = (e) => {
      const card = e.target.closest?.(cards);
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
  }, [ref, cards]);
}
