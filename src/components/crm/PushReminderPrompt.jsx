import { useEffect, useState } from 'react';
import { BellRing, X } from 'lucide-react';
import { pushReminderState, enablePushReminders } from '../../firebaseLazy';
import './alert-health-banner.css';

const DISMISS_KEY = 'crm_push_prompt_dismissed';
const ASK_AGAIN_MS = 14 * 24 * 60 * 60 * 1000;
// The time it was closed. (It used to be «1», closed for good: that reads as long ago, so it is offered once more.)
const read = () => { try { return Date.now() - (Number(localStorage.getItem(DISMISS_KEY)) || 0) < ASK_AGAIN_MS; } catch { return false; } };

/**
 * Offers the phone reminder (late replies, follow-ups due) to a team member on this device.
 * Shown only when the device can get it and the hourly job has published its key. Closed, it comes back after two weeks;
 * the account menu has the same switch at any time (PushToggleItem).
 */
export default function PushReminderPrompt({ manager = false, name = '', isAr = true }) {
  const L = (ar, en) => (isAr ? ar : en);
  const [state, setState] = useState('');
  const [dismissed, setDismissed] = useState(read);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    let alive = true;
    const load = () => { pushReminderState().then((s) => { if (alive) setState(s); }).catch(() => {}); };
    load();
    window.addEventListener('oneline_push_changed', load);
    return () => { alive = false; window.removeEventListener('oneline_push_changed', load); };
  }, []);

  if (dismissed || state !== 'off') return null;

  const turnOn = async () => {
    setBusy(true);
    const r = await enablePushReminders({ manager, name });
    setBusy(false);
    if (r.ok) setState('on');
    else setMsg(r.error === 'denied' ? L('الإشعارات مقفولة للموقع. افتحها من إعدادات المتصفح وجرّب تاني.', 'Notifications are blocked for this site. Allow them in the browser settings and try again.') : L('مقدرناش نفعّلها دلوقتي. جرّب تاني بعد شوية.', 'Could not turn them on now. Try again shortly.'));
  };
  const hide = () => { try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* this visit only */ } setDismissed(true); };

  return (
    <div className="crm-alert-health crm-alert-health--info" role="region" aria-label={L('إشعارات الموبايل', 'Phone alerts')}>
      <BellRing size={18} aria-hidden="true" />
      <p>{msg || L('شغّل الإشعارات على موبايلك: هيوصلك كل عميل جديد ليك، والعملاء المستنيين ردّك والمتابعات، حتى والـCRM مقفول.', 'Turn on alerts on your phone: each new client of yours, clients waiting for you and follow-ups, even with the CRM closed.')}</p>
      <button type="button" className="ui-btn ui-btn--secondary ui-btn--sm" onClick={turnOn} disabled={busy}>{busy ? L('ثواني…', 'One moment…') : L('شغّل الإشعارات', 'Turn on alerts')}</button>
      <button type="button" className="crm-alert-health__x" aria-label={L('إخفاء', 'Hide')} onClick={hide}><X size={16} /></button>
    </div>
  );
}
