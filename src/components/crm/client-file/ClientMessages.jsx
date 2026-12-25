import { useEffect, useState } from 'react';
import { Check, FileText, Image as ImageIcon, MapPin, MessageCircle, Mic, RotateCw, Video } from 'lucide-react';
import { loadLeadMessages } from '../../../firebaseLazy';
import { awaitingReplyMs, toMs } from '../../../utils/crmLeadViews';
import { Button, Skeleton } from '../../ui';
import { waitText } from '../leadCells';
import './client-messages.css';

const MEDIA = {
  image: { Icon: ImageIcon, ar: 'صورة', en: 'Photo' },
  video: { Icon: Video, ar: 'فيديو', en: 'Video' },
  document: { Icon: FileText, ar: 'ملف', en: 'File' },
  audio: { Icon: Mic, ar: 'رسالة صوتية', en: 'Voice message' },
  location: { Icon: MapPin, ar: 'موقع على الخريطة', en: 'Location' }
};
const locale = (isAr) => (isAr ? 'ar-EG-u-nu-latn' : 'en-GB');
const clock = (ms, isAr) => (ms ? new Date(ms).toLocaleTimeString(locale(isAr), { hour: '2-digit', minute: '2-digit' }) : '');
const dayOf = (ms, isAr) => (ms ? new Date(ms).toLocaleDateString(locale(isAr), { weekday: 'long', day: 'numeric', month: 'short', ...(new Date(ms).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) }) : '');

/** What the client wrote on the company's WhatsApp. Replies typed on the phone are not known here, and it says so */
export default function ClientMessages({ lead, isAr, waHref, onReply, onReplied }) {
  const L = (ar, en) => (isAr ? ar : en);
  const [now] = useState(() => Date.now());
  const [state, setState] = useState({ key: '', ok: false, messages: [], more: false });
  const [tries, setTries] = useState(0);
  const ids = [lead.id, ...(Array.isArray(lead.mergedFrom) ? lead.mergedFrom : [])].map(String).join('|');
  const latest = toMs(lead.lastWhatsAppAt);
  // A new message changes the client's record, which reads the conversation again
  const key = `${ids}|${latest}|${tries}`;
  useEffect(() => {
    let live = true;
    loadLeadMessages(ids.split('|'))
      .catch(() => ({ ok: false, reason: 'error', messages: [] }))
      .then((res) => { if (live) setState({ key, ...res }); });
    return () => { live = false; };
  }, [key, ids]);

  const loading = state.key !== key && !state.messages.length;
  // Messages from before the conversation was kept: only the last one is on the client's record
  const messages = state.messages.length || !lead.lastWhatsAppMessage || loading
    ? state.messages
    : [{ id: 'last', text: lead.lastWhatsAppMessage, type: 'text', at: latest }];
  const older = Math.max(0, (Number(lead.whatsappMessages) || 0) - messages.length);
  const waiting = awaitingReplyMs(lead, now);

  return (
    <section className="crm-ld__block" aria-labelledby="cf-wa">
      <h3 id="cf-wa" className="crm-ld__h">{L('رسايل العميل على واتساب', 'Client’s WhatsApp messages')}</h3>
      <div className="cwa-bar">
        <p className={waiting ? 'is-waiting' : ''}>{waiting ? L(`مستني ردك من ${waitText(waiting, true)}`, `Waiting for a reply for ${waitText(waiting, false)}`) : L('مفيش رسالة مستنية رد', 'Nothing waiting for a reply')}</p>
        {waHref && <a className="ui-btn ui-btn--primary ui-btn--sm" href={waHref} target="_blank" rel="noopener noreferrer" onClick={onReply}><MessageCircle size={16} aria-hidden="true" />{L('رد في واتساب', 'Reply in WhatsApp')}</a>}
        {waiting > 0 && <Button size="sm" variant="secondary" icon={<Check size={16} aria-hidden="true" />} onClick={onReplied}>{L('رديت عليه', 'Already replied')}</Button>}
      </div>

      {loading && <div className="cwa-list" aria-busy="true"><Skeleton height={48} width="70%" /><Skeleton height={48} width="55%" /></div>}
      {!loading && !state.ok && state.reason !== 'forbidden' && (
        <p className="crm-ld__hint cwa-fail">{L('معرفناش نجيب الرسايل.', 'Could not load the messages.')} <Button size="sm" variant="ghost" icon={<RotateCw size={16} aria-hidden="true" />} onClick={() => setTries((n) => n + 1)}>{L('جرّب تاني', 'Try again')}</Button></p>
      )}
      {!loading && (state.more || older > 0) && (
        <p className="crm-ld__hint">{state.more ? L('دي أحدث الرسايل.', 'These are the newest messages.') : L(`فيه رسايل أقدم (${older}) مش ظاهرة هنا. تلاقيها في واتساب نفسه.`, `${older} older messages are only in WhatsApp itself.`)}</p>
      )}
      {!loading && messages.length === 0 && state.ok && <p className="crm-ld__hint">{L('لسه مفيش رسايل.', 'No messages yet.')}</p>}

      {messages.length > 0 && (
        <ol className="cwa-list">
          {messages.map((m, i) => {
            const day = dayOf(m.at, isAr);
            const media = MEDIA[m.type];
            const caption = media && /^\[.*\]$/.test(m.text || '') ? '' : m.text;
            return (
              <li key={m.id}>
                {day !== dayOf(messages[i - 1]?.at, isAr) && <span className="cwa-day">{day}</span>}
                <div className="cwa-msg">
                  {media && <span className="cwa-media"><media.Icon size={16} aria-hidden="true" />{L(media.ar, media.en)}</span>}
                  {caption && <p dir="auto">{caption}</p>}
                  <time dateTime={m.at ? new Date(m.at).toISOString() : undefined}>{clock(m.at, isAr)}</time>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <p className="crm-ld__hint">{L('هنا كلام العميل بس. الرد بيتكتب من تطبيق واتساب ومش بيظهر هنا، والصور والملفات بتتفتح من هناك.', 'Only what the client wrote. Replies are typed in WhatsApp and do not show here; open photos and files there.')}</p>
    </section>
  );
}
