import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { countLeadsForStats, loadAllLeadsForStats, loadKeptLeadsForStats, loadLeadChangesSince } from '../firebaseLazy';
import { STATS_TICK_MS, CHANGE_OVERLAP_MS, checkCount, newestChangeMs, mergeLeadChanges, nextStatsRead, parseSync, syncKey } from '../utils/leadStatsSync';

const online = () => navigator.onLine !== false;

/**
 * Dashboard totals over EVERY lead the account may read, not just the newest ones loaded live.
 * Only fetches when the live list is a partial window (`hasMore`); the loaded leads stay the
 * fresher copy for the ones both lists hold. It opens from this device's copy and reads only the
 * leads that changed, while the page is on screen (see utils/leadStatsSync). Returns { leads, coverage, refresh }.
 * refresh() reads again now and resolves to { ok }. Null when the live list already holds everyone: it updates by itself.
 */
export default function useFullLeadStats(liveLeads, { enabled, hasMore }) {
  const [state, setState] = useState({ leads: null, truncated: false, loading: false, failed: false, at: 0 });
  const [tick, setTick] = useState(0);
  // Survives tab switches: coming back to the dashboard continues from what was read
  const sync = useRef({ leads: null, key: '', since: 0, noIndex: false, fullAt: 0, truncated: false, at: 0, busy: false, again: false });
  const asked = useRef([]); // refresh() calls waiting for the next read

  useEffect(() => {
    const answer = (ok) => { asked.current.splice(0).forEach((done) => done({ ok })); };
    if (!enabled || !hasMore) { answer(true); return undefined; }
    let cancelled = false;
    const s = sync.current;
    const publish = (failed = false) => {
      if (cancelled) return;
      setState({ leads: s.leads, truncated: s.truncated, loading: false, failed, at: s.at });
      answer(!failed);
    };
    const remember = () => {
      s.at = Date.now();
      s.since = Math.max(s.since, newestChangeMs(s.leads));
      if (!s.key || s.truncated) return;
      try { localStorage.setItem(syncKey(s.key), JSON.stringify({ since: s.since, fullAt: s.fullAt })); } catch { /* this visit only */ }
    };
    const full = async () => {
      if (!cancelled) setState((prev) => ({ ...prev, loading: true }));
      const res = await loadAllLeadsForStats();
      if (res.ok) {
        Object.assign(s, { leads: res.leads, truncated: res.truncated, since: 0, fullAt: Date.now() });
        remember();
      } else if (!s.leads && res.leads.length) Object.assign(s, { leads: res.leads, truncated: true });
      publish(!res.ok);
    };
    // `fresh`: the first read of this visit, on top of the device's copy
    const changes = async (fresh = false) => {
      const res = await loadLeadChangesSince(s.since - CHANGE_OVERLAP_MS);
      if (res.noIndex) {
        s.noIndex = true;
        if (fresh) await full(); else publish();
        return;
      }
      if (res.truncated) { await full(); return; }
      // Could not be asked (the connection, the day's reads used up): keep what is held, the next tick tries again
      if (!res.ok) { publish(true); return; }
      s.leads = mergeLeadChanges(s.leads, res.leads);
      remember();
      const count = await countLeadsForStats();
      if (checkCount({ held: s.leads.length, count, fullAt: s.fullAt, fresh, now: Date.now() }) === 'full') await full();
      else publish();
    };
    const read = async () => {
      if (!s.leads) {
        const kept = await loadKeptLeadsForStats();
        s.key = kept.key;
        let last = null;
        try { last = parseSync(localStorage.getItem(syncKey(s.key))); } catch { /* read them all */ }
        if (kept.leads.length && (last || !online())) {
          Object.assign(s, { leads: kept.leads, truncated: false, ...(last || {}) });
          if (!online()) { publish(true); return; }
          await changes(true);
          return;
        }
      }
      const due = nextStatsRead({ hasData: Boolean(s.leads), noIndex: s.noIndex, fullAt: s.fullAt, now: Date.now() });
      const step = due === 'wait' && asked.current.length ? 'full' : due;
      if (step === 'full') await full();
      else if (step === 'changes') await changes();
      else publish();
    };
    const run = async () => {
      if (s.busy) { s.again = true; return; }
      s.busy = true;
      try { await read(); } finally {
        s.busy = false;
        // The screen moved on while this was reading: the next effect shows what came
        if (s.again) { s.again = false; setTick((n) => n + 1); }
      }
    };
    // Nobody is looking, or no internet: nothing is read until that changes
    const looking = () => !document.hidden && online();
    if (looking() || !s.leads || asked.current.length) run();
    const t = setInterval(() => { if (looking()) setTick((n) => n + 1); }, STATS_TICK_MS);
    const back = () => { if (looking() && Date.now() - s.at >= STATS_TICK_MS) setTick((n) => n + 1); };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('online', back);
    return () => {
      cancelled = true;
      clearInterval(t);
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('online', back);
    };
  }, [enabled, hasMore, tick]);

  const refresh = useCallback(() => new Promise((done) => {
    asked.current.push(done);
    setTick((n) => n + 1);
  }), []);

  const stats = useMemo(() => {
    if (!hasMore || !state.leads) {
      // null: the server has not said yet whether the live list is everyone, so it is not called complete
      const waiting = hasMore === null && navigator.onLine !== false;
      return { leads: liveLeads, coverage: { complete: hasMore === false, loading: waiting || Boolean(hasMore && !state.failed), failed: state.failed, count: liveLeads.length } };
    }
    const byId = new Map(state.leads.map((l) => [String(l.id), l]));
    liveLeads.forEach((l) => byId.set(String(l.id), { ...byId.get(String(l.id)), ...l }));
    const all = [...byId.values()];
    return { leads: all, coverage: { complete: !state.truncated, loading: state.loading, failed: state.failed, count: all.length, at: state.at } };
  }, [liveLeads, hasMore, state]);
  return { ...stats, refresh: hasMore ? refresh : null };
}
