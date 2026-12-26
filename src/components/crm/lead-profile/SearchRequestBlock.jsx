import { useMemo, useState } from 'react';
import { CheckCircle2, Send, UserSearch } from 'lucide-react';
import { Badge, Button } from '../../ui';
import { useTeamDirectory } from '../../../hooks/useTeamDirectory';
import { addTaskWithId, sendNote, updateTask } from '../../../firebaseLazy';
import { completion } from '../../../utils/tasks';
import { buildSearch, closeSearchPatch, searchersOf, searchState } from '../../../utils/searchRequest';

/** Asks a colleague to find listings for this client: who was asked, until when, and closing it */
export default function SearchRequestBlock({ lead, request, areas, found, canEdit = true, isAr, onUpdateLead, triggerToast }) {
  const L = (ar, en) => (isAr ? ar : en);
  const { self, people } = useTeamDirectory();
  const searchers = useMemo(() => searchersOf(people, self?.uid), [people, self?.uid]);
  const [picked, setPicked] = useState('');
  const [busy, setBusy] = useState(false);
  const [now] = useState(() => Date.now());
  const state = searchState(lead, now);
  const to = searchers.find((p) => p.uid === picked) || searchers[0] || null;
  const mayWrite = Boolean(onUpdateLead) && canEdit;
  // Someone who can't edit the client (the listings manager) still reads what he was asked to find
  if (!mayWrite && !state.sent) return null;

  const send = async () => {
    if (busy || !to || !self?.uid) return;
    setBusy(true);
    try {
      const s = buildSearch({ lead, request, areas, found, to, me: self });
      // The colleague first: a request nobody was told about must not show as open
      if (!s.mentions?.length || !(await sendNote(s.note, s.mentions))) {
        triggerToast?.(L('ماوصلش للزميل، جرّب تاني', 'Not sent, try again'), 'error');
        return;
      }
      if (s.task) addTaskWithId(s.taskId, s.task).catch(() => {});
      if ((await onUpdateLead(lead.id, s.patch, lead.version)) === false) return;
      triggerToast?.(L(`طلب البحث وصل ${to.name}، قدامكم 7 أيام`, `Sent to ${to.name} (7 days)`), 'success');
    } finally {
      setBusy(false);
    }
  };

  const close = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if ((await onUpdateLead(lead.id, closeSearchPatch(lead, self), lead.version)) === false) return;
      if (lead.searchRequest?.taskId && (lead.searchRequest.openedBy === self?.uid || self?.canManage)) updateTask(lead.searchRequest.taskId, completion(self)).catch(() => {});
      triggerToast?.(L('طلب البحث اتقفل', 'Search closed'), 'success');
    } finally {
      setBusy(false);
    }
  };

  if (state.sent) {
    return (
      <div className="crm-ld__search">
        <p className="crm-ld__hint">
          <UserSearch size={16} aria-hidden="true" />{' '}
          {L(`طلب البحث عند ${state.to}`, `Search is with ${state.to}`)}{' '}
          <Badge tone={state.late ? 'danger' : 'info'}>
            {state.late ? L('عدّى ميعاده', 'Overdue') : L(state.daysLeft === 1 ? 'باقي يوم' : state.daysLeft === 2 ? 'باقي يومين' : `باقي ${state.daysLeft} أيام`, `${state.daysLeft} days left`)}
          </Badge>
        </p>
        {lead.searchRequest.wanted && <p className="crm-ld__hint">{lead.searchRequest.wanted}</p>}
        {mayWrite && <Button variant="secondary" size="sm" icon={<CheckCircle2 size={16} aria-hidden="true" />} disabled={busy} onClick={close}>{L('اقفل طلب البحث', 'Close search')}</Button>}
      </div>
    );
  }

  return (
    <div className="crm-ld__search">
      <p className="crm-ld__hint">
        {state.open
          ? L('فيه طلب بحث قديم مفتوح، بس ماوصلش لحد. ابعته لزميل يدوّر.', 'An old search is open but reached nobody. Send it to a colleague.')
          : L('اطلب من زميل يدوّر على عقارات للعميل ده خلال 7 أيام.', 'Ask a colleague to find listings within 7 days.')}
      </p>
      {to ? (
        <>
          <label className="crm-ld__search-to">
            <span>{L('مين يدوّر؟', 'Who searches?')}</span>
            <select value={to.uid} onChange={(e) => setPicked(e.target.value)}>
              {searchers.map((p) => <option key={p.uid} value={p.uid}>{p.name}</option>)}
            </select>
          </label>
          <div className="crm-ld__row">
            <Button size="sm" icon={<Send size={16} aria-hidden="true" />} disabled={busy} onClick={send}>{busy ? L('بيتبعت…', 'Sending…') : L('ابعت طلب البحث', 'Send search request')}</Button>
            {state.open && <Button variant="ghost" size="sm" disabled={busy} onClick={close}>{L('اقفله', 'Close it')}</Button>}
          </div>
        </>
      ) : (
        <div className="crm-ld__row">
          <p className="crm-ld__hint">{L('مفيش زميل فتح النظام لسه علشان يتبعتله.', 'No colleague has opened the CRM yet.')}</p>
          {state.open && <Button variant="ghost" size="sm" disabled={busy} onClick={close}>{L('اقفله', 'Close it')}</Button>}
        </div>
      )}
    </div>
  );
}
