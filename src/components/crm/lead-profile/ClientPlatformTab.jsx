import { useState } from 'react';
import { Eye, Heart } from 'lucide-react';
import { Badge, Button } from '../../ui';
import ClientRequestsCard from './ClientRequestsCard';
import ClientJourney from '../client-file/ClientJourney';
import ClientEvents from '../ClientEvents';
import { isListedOnSite } from '../../../utils/crmLeadViews';
import { shortMoney } from '../../../utils/pipelineCards';
import './client-360.css';

const EVENTS = 12;

/** «طلباته ونشاطه»: every request under the number, the listings the client opened, then all of it by date */
export default function ClientPlatformTab({ lead, isAr, allLeads, activity, insights, loading, properties }) {
  const L = (ar, en) => (isAr ? ar : en);
  const [all, setAll] = useState(false);
  const events = activity?.events || [];
  const viewed = insights?.viewed.slice(0, 6) || [];
  return (
    <div className="crm-ld__stack">
      <ClientRequestsCard lead={lead} allLeads={allLeads} isAr={isAr} loading={loading} />

      {viewed.length > 0 && (
        <section className="crm-ld__block" aria-labelledby="c360-viewed">
          <h3 id="c360-viewed" className="crm-ld__h">{L('العقارات اللي شدّته', 'Listings that held their attention')}</h3>
          <ul className="c360-listings">
            {viewed.map((v) => (
              <li key={v.id}>
                <span className="c360-listings__t">{v.title}</span>
                {v.price > 0 && <span>{shortMoney(v.price, isAr)}</span>}
                {v.saved && <Badge tone="danger" icon={<Heart size={12} aria-hidden="true" />}>{L('حفظه', 'Saved')}</Badge>}
                {v.views > 0 && <Badge icon={<Eye size={12} aria-hidden="true" />}>{L(v.views === 1 ? 'فتحه مرة' : `فتحه ${v.views} مرات`, `${v.views} views`)}</Badge>}
                {v.listing && !isListedOnSite(v.listing) && <Badge tone="warning">{L('مش متاح دلوقتي', 'Not available')}</Badge>}
                {v.listing && <a href={`/properties/${encodeURIComponent(v.id)}`} target="_blank" rel="noopener noreferrer">{L('افتحه', 'Open')}</a>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="crm-ld__block" aria-labelledby="c360-events">
        <h3 id="c360-events" className="crm-ld__h">{L('كل حركاته بالترتيب', 'Everything by date')}</h3>
        {events.length === 0
          ? <p className="crm-ld__hint">{L('مفيش حركة متسجلة للعميل ده على المنصة.', 'No activity recorded.')}</p>
          : <ClientEvents events={all ? events : events.slice(0, EVENTS)} leads={activity.leads} currentId={lead.id} />}
        {events.length > EVENTS && <Button size="sm" variant="ghost" onClick={() => setAll((v) => !v)}>{all ? L('أقل', 'Less') : L(`الكل (${events.length})`, `All (${events.length})`)}</Button>}
      </section>

      {lead.analyticsVisitorId && (
        <details className="crm-ld__block crm-ld__fold">
          <summary className="crm-ld__fold-sum">{L('تحليل زياراته بالتفصيل', 'Visit analytics')}</summary>
          <ClientJourney lead={lead} properties={properties} isAr={isAr} />
        </details>
      )}
    </div>
  );
}
