import { useCallback, useEffect, useState } from 'react';
import { MessageSquare, X } from 'lucide-react';
import { completion } from '../../utils/tasks';
import { readPendingCall } from '../../utils/pendingCall';
import { readPendingWhatsApp, clearPendingWhatsApp, sentPatch, WHATSAPP_SENT } from '../../utils/pendingWhatsApp';
import { fetchLeadById, updateTask } from '../../firebaseLazy';
import './call-outcome.css';

// A chat open beside the CRM (split screen) never hides it, so the question also comes by itself after this long
const ASK_ANYWAY_MS = 20_000;
// A form being filled is not covered by a question. The client's file is: the question sits above it
const formOpen = () => Boolean(document.querySelector('.ui-overlay:not(.ui-overlay--drawer)'));

/**
 * «بعتّ الرسالة؟» after WhatsApp was opened from any CRM screen. Opening it proves nothing, so only «أيوه» records
 * the contact, what was sent, and closes the WhatsApp task that was due.
 */
export default function WhatsAppSentPrompt({ leads = [], onUpdateLead, me, isAr = true, enabled = true }) {
  const [pending, setPending] = useState(null);
  const [state, setState] = useState('');

  const check = useCallback((minAge = 1500) => {
    if (!enabled || document.visibilityState === 'hidden') return;
    const all = readPendingWhatsApp();
    const due = readPendingCall() || formOpen() ? null : all.find((p) => Date.now() - p.at >= minAge);
    // One answered elsewhere (another tab, the client's file) is not asked about any more
    setPending((cur) => (cur && all.find((p) => p.key === cur.key)) || due || null);
  }, [enabled]);

  useEffect(() => {
    const back = () => check();
    const first = setTimeout(back, 0);
    const t = setInterval(() => check(ASK_ANYWAY_MS), 2000);
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);
    return () => { clearTimeout(first); clearInterval(t); document.removeEventListener('visibilitychange', back); window.removeEventListener('focus', back); };
  }, [check]);

  if (!pending) return null;
  // The next message waiting, if any, is asked about right away
  const close = () => { clearPendingWhatsApp(pending.key); setState(''); setPending(readPendingWhatsApp()[0] || null); };
  const sent = async () => {
    setState('busy');
    // A client outside the loaded list is read first: their history is added to, never replaced
    const lead = leads.find((l) => String(l.id) === pending.id) || (await fetchLeadById(pending.id).catch(() => null))?.lead;
    if (!lead || !onUpdateLead) { setState('failed'); return; }
    const saved = await onUpdateLead(pending.id, sentPatch(pending, lead, me), lead.version);
    if (saved === false) { setState('failed'); return; }
    if (pending.task) updateTask(pending.task.id, completion(me));
    close();
    if (pending.next) window.dispatchEvent(new CustomEvent(WHATSAPP_SENT, { detail: { id: pending.id } }));
  };
  const name = pending.name || (isAr ? 'العميل' : 'the client');

  return (
    <div className="co-sheet" role="dialog" aria-label={isAr ? 'رسالة الواتساب' : 'WhatsApp message'}>
      <div className="co-sheet__head">
        <MessageSquare size={18} aria-hidden="true" />
        <strong>{isAr ? `بعتّ ${pending.what || 'الرسالة'} لـ ${name}؟` : `Did you send ${pending.what || 'the message'} to ${name}?`}</strong>
        <button type="button" className="co-x" onClick={close} aria-label={isAr ? 'تجاهل' : 'Dismiss'}><X size={18} aria-hidden="true" /></button>
      </div>
      {state === 'failed' && <p className="co-sheet__error" role="alert">{isAr ? 'ما اتسجّلتش. اتأكد من النت وجرّب تاني.' : 'Not saved. Check the connection and try again.'}</p>}
      <div className="co-choices">
        <button type="button" className="co-btn co-btn--answered" onClick={sent} disabled={state === 'busy'}>{isAr ? 'أيوه، اتبعتت' : 'Yes, sent'}</button>
        <button type="button" className="co-btn" onClick={close} disabled={state === 'busy'}>{isAr ? 'لأ، ما بعتّش' : 'No'}</button>
      </div>
    </div>
  );
}
