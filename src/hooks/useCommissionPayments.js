import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { loadCommissionPayments, saveCommissionPayment, voidCommissionPayment } from '../firebaseLazy';

// One copy for every screen of this session: the client's file, the team page and the money report agree
const FRESH_MS = 5 * 60 * 1000;
let state = { payments: [], status: 'idle', at: 0 }; // idle | loading | ready | failed
const listeners = new Set();
const set = (next) => { state = { ...state, ...next }; listeners.forEach((fn) => fn()); };
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const snapshot = () => state;

const load = () => {
  if (state.status === 'loading') return;
  set({ status: 'loading' });
  loadCommissionPayments()
    .then((res) => set(res?.ok ? { payments: res.payments, status: 'ready', at: Date.now() } : { status: 'failed', at: 0 }))
    .catch(() => set({ status: 'failed', at: 0 }));
};

/** { payments, ready, failed, add(id, record), undo(id, name) }. `enabled` is false for whoever may not see finance: nothing is read */
export default function useCommissionPayments(enabled) {
  const { payments, status } = useSyncExternalStore(subscribe, snapshot, snapshot);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (enabled && Date.now() - state.at > FRESH_MS) load(); }, [enabled]);

  const add = useCallback(async (id, record) => {
    setBusy(true);
    const res = await saveCommissionPayment(id, record).catch(() => ({ ok: false, reason: 'error' }));
    if (res.ok) set({ payments: [...state.payments.filter((p) => p.id !== id), { ...record, id }] });
    setBusy(false);
    return res;
  }, []);
  const undo = useCallback(async (id, byName) => {
    setBusy(true);
    const res = await voidCommissionPayment(id, byName).catch(() => ({ ok: false, reason: 'error' }));
    if (res.ok) set({ payments: state.payments.map((p) => (p.id === id ? { ...p, voidedAt: Date.now(), voidedByName: byName } : p)) });
    setBusy(false);
    return res;
  }, []);
  return { payments: enabled ? payments : [], ready: enabled && status === 'ready', failed: enabled && status === 'failed', busy, add, undo };
}
