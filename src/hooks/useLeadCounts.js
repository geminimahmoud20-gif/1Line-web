import { useEffect, useSyncExternalStore } from 'react';
import { countLeads } from '../firebaseLazy';
import { isSignupOnly } from '../utils/crmLeadViews';
import { bucketsFrom, moveBuckets, totalsOf, parseSaved } from '../utils/leadCounts';

const EVERY_MS = 30 * 60 * 1000;
const RETRY_MS = 5 * 60 * 1000;
// One count for the whole CRM, so the menu and the clients screen can never show two different totals
// countedAt: when the buckets were counted. at: when this visit counted (0 = not yet, so it asks)
let current = { key: '', buckets: null, countedAt: 0, seen: new Map(), at: 0, tried: 0 };
let totals = null;
let latest = [];
// The last count is kept on the device, so opening the CRM (or a count that fails) shows it and not the loaded part
const storeKey = (key) => `oneline_crm_lead_counts:${key}`;
const saved = (key) => { try { return parseSaved(localStorage.getItem(storeKey(key))); } catch { return null; } };
const save = (key, buckets, countedAt) => { try { localStorage.setItem(storeKey(key), JSON.stringify({ buckets, countedAt })); } catch { /* this visit only */ } };
const listeners = new Set();
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const snapshot = () => totals;
// Bare sign-ups among the loaded clients: the server's count holds them, but they are not in the list (isSignupOnly)
let signups = 0;
const publish = () => {
  const counted = totalsOf(current.buckets);
  const next = counted && signups ? { ...counted, open: Math.max(0, counted.open - signups) } : counted;
  if (JSON.stringify(next) === JSON.stringify(totals)) return;
  totals = next;
  listeners.forEach((fn) => fn());
};
const follow = (leads) => {
  signups = leads.filter((l) => !l.isArchived && l.status !== 'lost' && isSignupOnly(l)).length;
  if (!current.buckets) return;
  current.buckets = moveBuckets(current.buckets, current.seen, leads, current.countedAt);
  publish();
};

/** { open, lost, won, inactive, archived } over every client, or null until first counted on this device (or when all of them are loaded) */
export const useLeadCounts = () => useSyncExternalStore(subscribe, snapshot, snapshot);

/** Runs once, in the CRM shell. `desk` limits it to a salesperson's own queue; nothing is asked while every client is loaded */
export function useLeadCountsSync(leads, { enabled, uid = '', desk = '' }) {
  const key = enabled ? `${uid}:${desk}` : '';
  useEffect(() => {
    if (current.key !== key) {
      const last = key ? saved(key) : null;
      current = { key, buckets: last?.buckets || null, countedAt: last?.countedAt || 0, seen: new Map(), at: 0, tried: 0 };
      publish();
      follow(latest);
    }
    if (!key) return undefined;
    let alive = true;
    const count = async () => {
      const now = Date.now();
      if (document.hidden || now - current.at < EVERY_MS || now - current.tried < RETRY_MS) return;
      current.tried = now;
      const res = await countLeads(desk).catch(() => null);
      if (!alive || !res?.ok || current.key !== key) return;
      const buckets = bucketsFrom(res);
      save(key, buckets, now);
      current = { key, buckets, countedAt: now, seen: new Map(), at: now, tried: 0 };
      follow(latest);
    };
    count();
    const t = setInterval(count, 60 * 1000);
    return () => { alive = false; clearInterval(t); };
  }, [key, desk]);
  useEffect(() => { latest = leads; follow(leads); }, [leads]);
}
