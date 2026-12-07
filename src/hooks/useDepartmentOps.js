import { useCallback, useEffect, useState } from 'react';
import { loadDepartmentOps, saveDepartmentOps } from '../firebaseLazy';

/** The saved department ops config ({ departments }), loaded once; save(departments, uid) → true when written */
export function useDepartmentOps() {
  const [state, setState] = useState({ ops: null, ready: false });
  useEffect(() => {
    let alive = true;
    loadDepartmentOps().then((o) => { if (alive) setState({ ops: o, ready: true }); }).catch(() => alive && setState((s) => ({ ...s, ready: true })));
    return () => { alive = false; };
  }, []);
  const save = useCallback(async (departments, uid) => {
    const ok = await saveDepartmentOps(departments, uid);
    if (ok) setState({ ops: { departments }, ready: true });
    return ok;
  }, []);
  return { ...state, save };
}
