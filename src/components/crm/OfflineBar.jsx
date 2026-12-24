import { useEffect, useState, useSyncExternalStore } from 'react';
import { AlertTriangle, CloudUpload, WifiOff } from 'lucide-react';
import { settleQueuedWrites } from '../../firebaseLazy';
import { entryLabel, isQuiet, readJournal, removeEntries, subscribeJournal } from '../../utils/syncJournal';
import './alert-health-banner.css';
import './offline-bar.css';

const watchOnline = (l) => {
  window.addEventListener('online', l);
  window.addEventListener('offline', l);
  return () => { window.removeEventListener('online', l); window.removeEventListener('offline', l); };
};
const CHECK_MS = 60 * 1000;
const STUCK_MS = 45 * 1000;
const SHOWN = 6;
const time = (at) => new Date(at).toLocaleString('ar-EG-u-nu-latn', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Top of the CRM: working without internet, changes waiting to upload, and changes the server refused */
export default function OfflineBar({ isAr = true }) {
  const online = useSyncExternalStore(watchOnline, () => navigator.onLine !== false, () => true);
  const journal = useSyncExternalStore(subscribeJournal, readJournal, readJournal);
  const [open, setOpen] = useState(false);
  const shown = journal.filter((e) => !isQuiet(e));
  const waiting = shown.filter((e) => e.state === 'queued');
  const refused = shown.filter((e) => e.state === 'rejected');
  // A page that opened offline may never get the site check (App Check) it needs to send: a reload gets it.
  // Nothing is lost meanwhile, the changes stay on the device.
  const [stuck, setStuck] = useState(false);
  const uploading = online && waiting.length > 0;
  useEffect(() => {
    if (!uploading) return undefined;
    const timer = setTimeout(setStuck, STUCK_MS, true);
    return () => { clearTimeout(timer); setStuck(false); };
  }, [uploading]);
  const anyQueued = journal.some((e) => e.state === 'queued');

  // Changes left by a page that was closed: confirm them once the connection is back
  useEffect(() => {
    if (!online || !anyQueued) return undefined;
    settleQueuedWrites().catch(() => {});
    const timer = setInterval(() => settleQueuedWrites().catch(() => {}), CHECK_MS);
    return () => clearInterval(timer);
  }, [online, anyQueued]);

  const n = waiting.length;
  const count = isAr ? (n === 1 ? 'تعديل واحد' : n === 2 ? 'تعديلين' : n <= 10 ? `${n} تعديلات` : `${n} تعديل`) : `${n} change${n === 1 ? '' : 's'}`;
  return (
    <>
      {refused.length > 0 && (
        <div className="crm-alert-health" role="alert">
          <AlertTriangle size={18} aria-hidden="true" />
          <div className="offline-bar__body">
            <p>{isAr ? 'فيه شغل اتعمل من غير إنترنت وما اتسجلش على السيرفر. راجعه وسجّله تاني:' : 'Work done offline was not saved on the server. Check it and enter it again:'}</p>
            <ul className="offline-bar__list">
              {refused.map((e) => <li key={e.id}>{entryLabel(e)} <span>{time(e.at)}</span></li>)}
            </ul>
          </div>
          <div className="crm-alert-health__actions">
            <button type="button" className="ui-btn ui-btn--secondary ui-btn--sm" onClick={() => removeEntries(refused.map((e) => e.id))}>{isAr ? 'راجعتهم' : 'Done'}</button>
          </div>
        </div>
      )}
      {(!online || n > 0) && (
        <div className="crm-alert-health crm-alert-health--info" role="status">
          {online ? <CloudUpload size={18} aria-hidden="true" /> : <WifiOff size={18} aria-hidden="true" />}
          <div className="offline-bar__body">
            <p>
              {online
                ? (isAr ? `${count} لسه بيترفع للسيرفر.` : `${count} still uploading.`)
                : (isAr ? 'شغال من غير إنترنت على آخر بيانات اتحمّلت.' : 'Working offline with the last data loaded.')}
              {!online && n > 0 && (isAr ? ` ${count} على الجهاز وهيترفع أول ما النت يرجع.` : ` ${count} on this device, uploading once you are back online.`)}
            </p>
            {open && n > 0 && (
              <ul className="offline-bar__list">
                {waiting.slice(-SHOWN).reverse().map((e) => <li key={e.id}>{entryLabel(e)} <span>{time(e.at)}</span></li>)}
                {n > SHOWN && <li>{isAr ? `و${n - SHOWN} كمان` : `and ${n - SHOWN} more`}</li>}
              </ul>
            )}
          </div>
          {n > 0 && (
            <div className="crm-alert-health__actions">
              {stuck && (
                <button type="button" className="ui-btn ui-btn--primary ui-btn--sm" onClick={() => window.location.reload()}>
                  {isAr ? 'حدّث الصفحة علشان يترفعوا' : 'Reload to finish uploading'}
                </button>
              )}
              <button type="button" className="ui-btn ui-btn--secondary ui-btn--sm" aria-expanded={open} onClick={() => setOpen(!open)}>
                {open ? (isAr ? 'إخفاء' : 'Hide') : (isAr ? 'شوفهم' : 'Show')}
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
