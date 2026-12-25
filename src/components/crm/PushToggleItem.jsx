import { useEffect, useState } from 'react';
import { BellOff, BellRing } from 'lucide-react';
import { pushReminderState, enablePushReminders, disablePushReminders } from '../../firebaseLazy';

/** «إشعارات الجهاز ده» in the account menu: every team member turns their own phone alerts on or off here */
export default function PushToggleItem({ isAr = true, profile = {}, triggerToast }) {
  const L = (ar, en) => (isAr ? ar : en);
  const [state, setState] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    pushReminderState().then((s) => { if (alive) setState(s); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  if (!state) return null;
  if (state !== 'on' && state !== 'off') {
    const why = {
      denied: L('الإشعارات مقفولة من إعدادات المتصفح', 'Notifications are blocked in the browser settings'),
      unsupported: L('إشعارات الآيفون: ثبّت الـCRM على الشاشة الرئيسية الأول', 'On iPhone, add the CRM to the Home Screen first'),
      unavailable: L('إشعارات الموبايل لسه بتتجهّز', 'Phone alerts are not ready yet')
    }[state];
    return <div className="crm-user-menu__info"><BellOff size={16} aria-hidden="true" /><span>{why}</span></div>;
  }

  const on = state === 'on';
  const flip = async () => {
    setBusy(true);
    const ok = on ? await disablePushReminders() : (await enablePushReminders(profile)).ok;
    setState(await pushReminderState());
    setBusy(false);
    if (!ok) triggerToast?.(L('ماقدرناش نغيّرها دلوقتي. جرّب تاني بعد شوية.', 'Could not change it now. Try again shortly.'), 'error');
    else triggerToast?.(on ? L('الإشعارات اتقفلت على الجهاز ده', 'Alerts are off on this device') : L('الإشعارات اشتغلت على الجهاز ده', 'Alerts are on for this device'), 'success');
  };
  return (
    <button type="button" role="menuitemcheckbox" aria-checked={on} className="crm-user-menu__item" onClick={flip} disabled={busy}>
      {on ? <BellRing size={16} aria-hidden="true" /> : <BellOff size={16} aria-hidden="true" />}
      <span>{busy ? L('ثواني…', 'One moment…') : on ? L('إشعارات الجهاز ده شغّالة · اقفلها', 'Alerts on this device: on · Turn off') : L('شغّل إشعارات الجهاز ده', 'Turn on alerts on this device')}</span>
    </button>
  );
}
