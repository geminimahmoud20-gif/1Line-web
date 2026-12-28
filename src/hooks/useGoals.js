import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { loadGoals, saveGoals } from '../firebaseLazy';
import { normalizeGoals } from '../utils/goals';

// One copy of the goals for every screen: the monthly goals, the year plan and the daily target share one
// document, so a screen saving from an older copy of its own would wipe what another just saved.
let state = { goals: normalizeGoals(null), ready: false };
const listeners = new Set();
const set = (next) => { state = next; listeners.forEach((l) => l()); };
const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };
let loading = null;
const load = () => {
  loading ||= loadGoals()
    .then((g) => set({ goals: normalizeGoals(g), ready: true }))
    .catch(() => set({ ...state, ready: true }))
    .finally(() => { loading = null; });
};

/** The saved goals ({ team, people }); save(goals, uid) → true when written */
export function useGoals() {
  const value = useSyncExternalStore(subscribe, () => state, () => state);
  // Read again when a screen opens: another device may have changed them
  useEffect(() => { load(); }, []);
  const save = useCallback(async (next, uid) => {
    const clean = normalizeGoals(next);
    const ok = await saveGoals(clean, uid);
    if (ok) set({ goals: clean, ready: true });
    return ok;
  }, []);
  return { ...value, save };
}
