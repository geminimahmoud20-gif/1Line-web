import { useEffect, useSyncExternalStore } from 'react';
import { countLeads } from '../firebaseLazy';
import { bucketsFrom, moveBuckets, totalsOf } from '../utils/leadCounts';

const EVERY_MS = 30 * 60 * 1000;
const RETRY_MS = 5 * 60 * 1000;
// One count for the whole CRM, so the menu and the clients screen can never show two different totals
let current = { key: '', buckets: null, seen: new Map(), at: 0, tried: 0 };
let totals = null;
let latest = [];
const listeners = new Set();
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const snapshot = () => totals;
const publish = () => {
  const next = totalsOf(current.buckets);
  if (JSON.stringify(next) === JSON.stringify(totals)) return;
  totals = next;
  listeners.forEach((fn) => fn());
};
const follow = (leads) => {
  if (!current.buckets) return;
  current.buckets = moveBuckets(current.buckets, current.seen, leads, current.at);
  publish();
};

/** { open, lost, won, inactive, archived } over every client, or null until counted (or when all of them are loaded) */
export const useLeadCounts = () => useSyncExternalStore(subscribe, snapshot, snapshot);

/** Runs once, in the CRM shell. `desk` limits it to a salesperson's own queue; nothing is asked while every client is loaded */
export function useLeadCountsSync(leads, { enabled, desk = '' }) {
  const key = enabled ? `on:${desk}` : '';
  useEffect(() => {
    if (current.key !== key) {
      current = { key, buckets: null, seen: new Map(), at: 0, tried: 0 };
      publish();
    }
    if (!key) return undefined;
    let alive = true;
    const count = async () => {
      const now = Date.now();
      if (document.hidden || now - current.at < EVERY_MS || now - current.tried < RETRY_MS) return;
      current.tried = now;
      const res = await countLeads(desk).catch(() => null);
      if (!alive || !res?.ok || current.key !== key) return;
      current = { key, buckets: bucketsFrom(res), seen: new Map(), at: now, tried: 0 };
      follow(latest);
    };
    count();
    const t = setInterval(count, 60 * 1000);
    return () => { alive = false; clearInterval(t); };
  }, [key, desk]);
  useEffect(() => { latest = leads; follow(leads); }, [leads]);
}
