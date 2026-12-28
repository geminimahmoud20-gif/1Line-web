import { useEffect, useSyncExternalStore } from 'react';
import { subscribeToTasks } from '../firebaseLazy';

// One subscription for the whole CRM (the sidebar badge, the tasks tab and a client's drawer read the same
// list): a salesperson gets the tasks assigned to them, a manager the whole team's.
// synced: the server confirmed the list. Until then it is this device's saved copy, which may miss tasks already done.
let state = { tasks: [], ready: false, synced: false };
// Automatic follow-ups made for people who turned out to be bare sign-ups: not shown (they are left as they are)
let hidden = new Set();
let loaded = [];
const shown = (tasks) => (hidden.size ? tasks.filter((t) => !(String(t.id).startsWith('cad-') && hidden.has(String(t.leadId)))) : tasks);
export function setHiddenTaskLeads(ids = []) {
  if (ids.length === hidden.size && ids.every((id) => hidden.has(id))) return;
  hidden = new Set(ids);
  set({ ...state, tasks: shown(loaded) });
}
const listeners = new Set();
let stop = null;
let current = '';

const set = (next) => { state = next; listeners.forEach((l) => l()); };
const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };

function start(uid, all) {
  const key = uid ? `${uid}|${all ? 1 : 0}` : '';
  if (key === current) return;
  if (stop) { stop(); stop = null; }
  current = key;
  loaded = [];
  set({ tasks: [], ready: false, synced: false });
  if (key) stop = subscribeToTasks({ uid, all }, (tasks, meta) => { loaded = tasks; set({ tasks: shown(tasks), ready: true, synced: state.synced || meta?.fromCache === false }); });
}

/** Call once, high in the CRM: keeps the shared list in step with the signed-in person */
export function useTasksSync(uid, all = false) {
  useEffect(() => {
    start(uid, all);
    return () => { if (stop) { stop(); stop = null; } current = ''; };
  }, [uid, all]);
}

/** { tasks, ready, synced } from the shared subscription */
export const useTasks = () => useSyncExternalStore(subscribe, () => state, () => state);
