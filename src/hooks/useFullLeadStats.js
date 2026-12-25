import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadAllLeadsForStats, loadLeadChangesSince } from '../firebaseLazy';
import { STATS_TICK_MS, CHANGE_OVERLAP_MS, newestChangeMs, mergeLeadChanges, nextStatsRead } from '../utils/leadStatsSync';

/**
 * Dashboard totals over EVERY lead the account may read, not just the newest ones loaded live.
 * Only fetches when the live list is a partial window (`hasMore`); the loaded leads stay the
 * fresher copy for the ones both lists hold. After the first full read, refreshes read only
 * the leads that changed (see utils/leadStatsSync). Returns { leads, coverage, refresh }.
 * refresh() reads again now and resolves to { ok }. Null when the live list already holds everyone: it updates by itself.
 */
export default function useFullLeadStats(liveLeads, { enabled, hasMore }) {
  const [state, setState] = useState({ leads: null, truncated: false, loading: false, failed: false, at: 0 });
  const [tick, setTick] = useState(0);
  // Survives tab switches: coming back to the dashboard continues from what was read
  const sync = useRef({ leads: null, scoped: false, fullAt: 0, truncated: false, at: 0 });
  const asked = useRef([]); // refresh() calls waiting for the next read

  useEffect(() => {
    const answer = (ok) => { asked.current.splice(0).forEach((done) => done({ ok })); };
    if (!enabled || !hasMore) { answer(true); return undefined; }
    let cancelled = false;
    const s = sync.current;
    const due = nextStatsRead({ hasData: Boolean(s.leads), scoped: s.scoped, fullAt: s.fullAt, now: Date.now() });
    const step = due === 'wait' && asked.current.length ? 'full' : due;
    const publish = (failed = false) => {
      if (cancelled) return;
      setState({ leads: s.leads, truncated: s.truncated, loading: false, failed, at: s.at });
      answer(!failed);
    };
    const full = () => {
      setState((prev) => ({ ...prev, loading: true }));
      return loadAllLeadsForStats().then((res) => {
        if (res.ok || res.leads.length) {
          Object.assign(s, { leads: res.leads, scoped: Boolean(res.scoped), fullAt: Date.now(), truncated: res.truncated, at: Date.now() });
        }
        publish(!res.ok);
      });
    };
    if (step === 'full') full();
    else if (step === 'changes') {
      loadLeadChangesSince(newestChangeMs(s.leads) - CHANGE_OVERLAP_MS).then((res) => {
        if (cancelled) return;
        if (!res.ok || res.truncated) { full(); return; }
        s.leads = mergeLeadChanges(s.leads, res.leads);
        s.at = Date.now();
        publish();
      });
    } else publish();
    const t = setTimeout(() => setTick((n) => n + 1), STATS_TICK_MS);
    return () => { cancelled = true; clearTimeout(t); };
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
