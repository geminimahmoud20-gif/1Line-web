import { useSyncExternalStore } from 'react';

const watch = (l) => {
  window.addEventListener('online', l);
  window.addEventListener('offline', l);
  return () => { window.removeEventListener('online', l); window.removeEventListener('offline', l); };
};

/** Whether the device has a connection now */
export const useOnline = () => useSyncExternalStore(watch, () => navigator.onLine !== false, () => true);
