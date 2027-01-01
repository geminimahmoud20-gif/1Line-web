import { useCallback, useEffect, useState } from 'react';
import { MessageSquare, X } from 'lucide-react';
import { firstContactPatch } from '../../utils/crmLeadViews';
import { completion } from '../../utils/tasks';
import { readPendingCall } from '../../utils/pendingCall';
import { readPendingWhatsApp, clearPendingWhatsApp } from '../../utils/pendingWhatsApp';
import { updateTask } from '../../firebaseLazy';
import './call-outcome.css';

// A chat open beside the CRM (split screen) never hides it, so the question also comes by itself after this long
const ASK_ANYWAY_MS = 20_000;

/**
 * «بعتّ الرسالة؟» after a WhatsApp chat was opened from the board. Opening WhatsApp proves nothing, so only «أيوه»
 * records the contact and closes the WhatsApp task that was due.
 */
export default function WhatsAppSentPrompt({ leads = [], onUpdateLead, me, isAr = true, enabled = true }) {
  const [pending, setPending] = useState(null);

  const check = useCallback((minAge = 1500) => {
    if (!enabled || document.visibilityState === 'hidden' || readPendingCall()) return;
    const due = readPendingWhatsApp().find((p) => Date.now() - p.at >= minAge);
    setPending((cur) => cur || due || null);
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
  const close = () => { clearPendingWhatsApp(pending.id); setPending(null); };
  const sent = async () => {
    const at = new Date().toISOString();
    const lead = leads.find((l) => String(l.id) === pending.id);
    const { task } = pending;
    close();
    const saved = await onUpdateLead?.(pending.id, {
      ...(lead ? firstContactPatch(lead, at) || { lastActivityAt: at } : { lastContactedAt: at, lastActivityAt: at }),
      _logAction: task ? `اتبعتت رسالة واتساب — اتقفلت مهمة: ${task.title}` : 'اتبعتت رسالة واتساب'
    });
    if (task && saved !== false) updateTask(task.id, completion(me));
  };

  return (
    <div className="co-sheet" role="dialog" aria-label={isAr ? 'رسالة الواتساب' : 'WhatsApp message'}>
      <div className="co-sheet__head">
        <MessageSquare size={18} aria-hidden="true" />
        <strong>{isAr ? `بعتّ الرسالة لـ ${pending.name || 'العميل'}؟` : `Did you send the message to ${pending.name || 'the client'}?`}</strong>
        <button type="button" className="co-x" onClick={close} aria-label={isAr ? 'تجاهل' : 'Dismiss'}><X size={18} aria-hidden="true" /></button>
      </div>
      <div className="co-choices">
        <button type="button" className="co-btn co-btn--answered" onClick={sent}>{isAr ? 'أيوه، اتبعتت' : 'Yes, sent'}</button>
        <button type="button" className="co-btn" onClick={close}>{isAr ? 'لأ، ما بعتّش' : 'No'}</button>
      </div>
    </div>
  );
}
