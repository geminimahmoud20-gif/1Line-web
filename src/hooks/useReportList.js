import { useState } from 'react';
import { listBehind } from '../utils/sideReport';

/** The list a report number opened. open(scope, what, title); show(title, leads); openGroups(scope, title, [{ ...what, title }]) */
export function useReportList() {
  const [list, setList] = useState(null);
  return {
    list,
    close: () => setList(null),
    open: (scope, what, title) => setList({ title, groups: [listBehind(what, scope)] }),
    show: (title, leads) => setList({ title, groups: [{ leads }] }),
    openGroups: (scope, title, parts) => setList({ title, groups: parts.map((p) => ({ title: p.title, ...listBehind(p, scope) })) })
  };
}
