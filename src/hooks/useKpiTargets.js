import { useCallback, useEffect, useState } from 'react';
import { loadKpiTargets, saveKpiTargets } from '../firebaseLazy';
import { normalizeKpiTargets } from '../utils/kpiTargets';

/** The saved KPI conversion-target overrides ({ buyer, seller }), loaded once; save(targets, uid) → true when written */
export function useKpiTargets() {
  const [state, setState] = useState({ overrides: normalizeKpiTargets(null), ready: false });
  useEffect(() => {
    let alive = true;
    loadKpiTargets().then((t) => { if (alive) setState({ overrides: normalizeKpiTargets(t), ready: true }); }).catch(() => alive && setState((s) => ({ ...s, ready: true })));
    return () => { alive = false; };
  }, []);
  const save = useCallback(async (next, uid) => {
    const clean = normalizeKpiTargets(next);
    const ok = await saveKpiTargets(clean, uid);
    if (ok) setState({ overrides: clean, ready: true });
    return ok;
  }, []);
  return { ...state, save };
}
