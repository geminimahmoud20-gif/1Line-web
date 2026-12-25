import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { countText, listSize } from '../../utils/sideReport';
import { STAGE_NAMES } from '../../utils/stages';
import { Button, Drawer, EmptyState } from '../ui';

const PAGE = 100;

function Rows({ group, leads, onPick, isAr }) {
  const L = (ar, en) => (isAr ? ar : en);
  const [shown, setShown] = useState(PAGE);
  const nobody = L('من غير مسؤول', 'No owner');
  const Go = isAr ? ChevronLeft : ChevronRight;
  const rows = group.tasks
    ? group.tasks.map((t) => {
      const lead = leads.find((l) => String(l.id) === String(t.leadId));
      return { id: t.id, name: t.title || lead?.name || L('مهمة', 'Task'), sub: [lead?.name, t.assigneeName || nobody, String(t.dueAt || '').replace('T', ' ')], lead };
    })
    : group.leads.map((l) => ({ id: l.id, name: l.name || L('عميل بدون اسم', 'Unnamed'), sub: [STAGE_NAMES[l.status]?.[isAr ? 'ar' : 'en'], l.ownerName || l.claimedBy || nobody], lead: l }));
  if (!rows.length) return <EmptyState title={L('مفيش عملاء هنا', 'No clients here')} />;
  return (
    <>
      <ul className="xs-list">
        {rows.slice(0, shown).map((r) => (
          <li key={r.id}>
            <button type="button" disabled={!r.lead} onClick={() => onPick(r.lead)}>
              <span><b>{r.name}</b><small>{r.sub.filter(Boolean).join(' · ')}</small></span>
              {r.lead && <Go size={16} aria-hidden="true" />}
            </button>
          </li>
        ))}
      </ul>
      {rows.length > shown && <Button variant="secondary" block onClick={() => setShown((n) => n + PAGE)}>{L(`اعرض أكتر (باقي ${rows.length - shown})`, `Show more (${rows.length - shown} left)`)}</Button>}
    </>
  );
}

/** The clients or tasks behind a number. list: { title, groups: [{ title?, leads | tasks }] } from useReportList */
export default function ReportListDrawer({ list, leads = [], onClose, onOpenLead, isAr = true }) {
  const L = (ar, en) => (isAr ? ar : en);
  const [last, setLast] = useState(list);
  if (list && list !== last) setLast(list); // keep the content while the drawer slides away
  const groups = last?.groups || [];
  const size = (g) => countText(listSize(g), isAr, g.tasks ? 'task' : 'lead');
  return (
    <Drawer open={Boolean(list)} onClose={onClose} title={last?.title || ''} description={groups.length === 1 ? size(groups[0]) : undefined} closeLabel={L('إغلاق', 'Close')}>
      {groups.map((g) => (
        <section key={g.title || 'one'} className="pr-list-group">
          {groups.length > 1 && <h3 className="xs-h">{g.title} <small>{size(g)}</small></h3>}
          <Rows key={last.title} group={g} leads={leads} isAr={isAr} onPick={(l) => { onClose(); onOpenLead?.(l); }} />
        </section>
      ))}
    </Drawer>
  );
}
