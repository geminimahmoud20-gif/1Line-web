// The CRM's own files (page, scripts, styles, fonts) saved by the service worker, so /crm opens without internet.
// public/sw.js does the saving from /crm-offline.json (scripts/vite-crm-offline.mjs); this asks for it once the CRM is
// idle, and tells the CRM whether the device is ready.
import { isOfflineReady } from './offlineSession.js';

let state = 'unknown'; // 'unknown' | 'ready' | 'reload' (opened from the site, so the data is not kept yet) | 'failed'
const listeners = new Set();
const set = (next) => { if (next !== state) { state = next; listeners.forEach((l) => l()); } };
export const offlineShellState = () => state;
export const subscribeOfflineShell = (l) => { listeners.add(l); return () => listeners.delete(l); };

const START_AFTER_MS = 6000;

/** Returns a cleanup that cancels a start still waiting */
export function prepareOfflineCrm() {
  if (import.meta.env?.DEV || typeof navigator === 'undefined' || !navigator.serviceWorker) return undefined;
  let cancelled = false;
  const run = async () => {
    if (cancelled) return;
    try {
      const reg = await navigator.serviceWorker.ready;
      const channel = new MessageChannel();
      channel.port1.onmessage = (e) => set(!e.data?.ok ? 'failed' : isOfflineReady() ? 'ready' : 'reload');
      reg.active?.postMessage({ type: 'oneline_crm_offline' }, [channel.port2]);
      // Ask the browser not to clear the saved clients and unsent changes when the phone runs low on space
      navigator.storage?.persist?.().catch(() => {});
    } catch { set('failed'); }
  };
  const timer = setTimeout(run, START_AFTER_MS);
  window.addEventListener('online', run);
  return () => { cancelled = true; clearTimeout(timer); window.removeEventListener('online', run); };
}
