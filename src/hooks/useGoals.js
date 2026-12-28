import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { loadGoals, saveGoals } from '../firebaseLazy';
import { normalizeGoals } from '../utils/goals';

// One copy of the goals for every screen: the monthly goals, the year plan and the daily target share one
// document, so a screen saving from an older copy of its own would wipe what another just saved.
// loaded: the server (or this device's saved copy) answered. Until then nothing is saved over what is there
let state = { goals: normalizeGoals(null), ready: false, loaded: false };
const listeners = new Set();
const set = (next) => { state = next; listeners.forEach((l) => l()); };
const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };
let loading = null;
const load = () => {
  loading ||= loadGoals()
    .then((g) => set(g ? { goals: normalizeGoals(g), ready: true, loaded: true } : { ...state, ready: true }))
    .catch(() => set({ ...state, ready: true }))
    .finally(() => { loading = null; });
};

/** The saved goals ({ team, people }); save(goals, uid) → true when written */
export function useGoals() {
  const value = useSyncExternalStore(subscribe, () => state, () => state);
  // Read again when a screen opens: another device may have changed them
  useEffect(() => { load(); }, []);
  const save = useCallback(async (next, uid) => {
    if (!state.loaded) return false;
    const clean = normalizeGoals(next);
    const ok = await saveGoals(clean, uid);
    if (ok) set({ goals: clean, ready: true, loaded: true });
    return ok;
  }, []);
  return { ...value, save };
}
