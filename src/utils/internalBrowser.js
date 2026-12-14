// The company's own browsers: a browser that opened the CRM, or that was opened with ?internal=1
// (clear it with ?internal=0), is the team's. Its visits never reach GA4 or the Meta Pixel, and
// any visitor analytics it generates are counted apart — one flag, read by analytics.js and by
// metaPixel.js, so every send path (including the very first page view) honours it the same way.

const isBrowser = typeof window !== 'undefined';
const safe = (fn, fallback) => { try { return fn(); } catch { return fallback; } };
const isStaffPage = () => isBrowser && window.location.pathname.startsWith('/crm');

const INTERNAL_KEY = 'oneline_internal';
export const isInternalBrowser = () => isBrowser && safe(() => localStorage.getItem(INTERNAL_KEY) === '1', false);
export const setInternalBrowser = (on) => safe(() => (on ? localStorage.setItem(INTERNAL_KEY, '1') : localStorage.removeItem(INTERNAL_KEY)));

if (isBrowser) {
  safe(() => {
    const q = new URLSearchParams(window.location.search).get('internal');
    if (q === '1') setInternalBrowser(true);
    else if (q === '0') setInternalBrowser(false);
    else if (isStaffPage()) setInternalBrowser(true);
  });
}
