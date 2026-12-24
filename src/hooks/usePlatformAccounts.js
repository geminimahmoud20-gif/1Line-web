import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { listPlatformAccounts, loadClientDownloads } from '../firebaseLazy';
import { useAuth } from '../context/AuthContext';
import { indexAccounts } from '../utils/platformAccounts';

// The site's accounts, read once per CRM session and shared by every screen (each account is a database read,
// and the daily allowance is limited). Nothing loads until a screen that needs it asks with `enabled`.
const EMPTY = { status: 'idle', accounts: [], downloads: null, truncated: false, error: '', at: 0 };
let state = EMPTY;
let owner = '';
let pending = null;
const listeners = new Set();
const set = (next) => { state = next; listeners.forEach((fn) => fn()); };
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const read = () => state;

function load(uid, fresh = false) {
  // Another person signed in on this browser: nothing of the previous list stays
  if (owner !== uid) { owner = uid; pending = null; state = EMPTY; }
  if (pending) return pending;
  if (!fresh && state.status !== 'idle') return Promise.resolve();
  set({ ...state, status: 'loading', error: '' });
  const run = Promise.all([
    listPlatformAccounts({ fresh }).catch(() => ({ ok: false, error: 'error' })),
    loadClientDownloads().catch(() => null)
  ]).then(([res, downloads]) => {
    if (owner !== uid) return;
    pending = null;
    // A failed refresh keeps the list already on screen, and says it failed
    if (!res?.ok) set({ ...state, status: 'error', error: res?.error || 'error', downloads: downloads || state.downloads });
    else set({ status: 'ready', accounts: res.accounts, downloads, truncated: Boolean(res.truncated), error: '', at: Date.now() });
  });
  pending = run;
  return run;
}

/** { status, accounts, downloads, truncated, error, index, complete, refresh }. `index` is null until a list is in */
export default function usePlatformAccounts(enabled = false) {
  const { currentUser } = useAuth();
  const uid = currentUser?.uid || '';
  const snap = useSyncExternalStore(subscribe, read, read);
  useEffect(() => { if (enabled && uid) load(uid); }, [enabled, uid]);
  const mine = enabled && owner === uid ? snap : EMPTY;
  const index = useMemo(() => (mine.at ? indexAccounts(mine.accounts) : null), [mine.at, mine.accounts]);
  const refresh = useCallback(() => (uid ? load(uid, true) : Promise.resolve()), [uid]);
  return { ...mine, index, complete: Boolean(mine.at) && !mine.truncated, refresh };
}
