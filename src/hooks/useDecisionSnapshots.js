import { useCallback, useEffect, useState } from 'react';
import { loadDecisionSnapshots, saveDecisionSnapshot } from '../firebaseLazy';

/** The last 14 days of decision-pipeline snapshots, loaded once; save(dateKey, data, uid) → true when written */
export function useDecisionSnapshots(days = 14) {
  const [state, setState] = useState({ snapshots: [], ready: false });
  useEffect(() => {
    let alive = true;
    loadDecisionSnapshots(days).then((list) => { if (alive) setState({ snapshots: list, ready: true }); }).catch(() => alive && setState((s) => ({ ...s, ready: true })));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const save = useCallback(async (dateKey, data, uid) => {
    const ok = await saveDecisionSnapshot(dateKey, data, uid);
    if (ok) setState((s) => ({ snapshots: [...s.snapshots.filter((sn) => sn.dateKey !== dateKey), { ...data, dateKey }], ready: true }));
    return ok;
  }, []);
  return { ...state, save };
}
