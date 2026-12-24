import { Layers } from 'lucide-react';
import { clientFileSummary } from '../../../utils/clientFile';
import { Badge } from '../../ui';

const fmtDay = (ms, isAr) => (ms ? new Date(ms).toLocaleDateString(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

/** «كل طلبات العميل»: every request under the same number. `allLeads` already holds the older ones (hooks/useClientHistory) */
export default function ClientRequestsCard({ lead, allLeads = [], isAr, loading = false }) {
  const s = clientFileSummary(lead, allLeads, isAr);
  if (!s.others.length && !loading) return null;
  const L = (ar, en) => (isAr ? ar : en);
  const open = (id) => {
    const target = allLeads.find((l) => String(l.id) === String(id));
    window.dispatchEvent(new CustomEvent('oneline_open_lead', { detail: { leadId: id, lead: target } }));
  };

  return (
    <section className="crm-ld__block crm-ld__client-reqs" aria-labelledby="crm-ld-reqs">
      <div className="crm-ld__block-head">
        <h3 id="crm-ld-reqs" className="crm-ld__h">
          <Layers size={16} aria-hidden="true" />
          {L('كل طلبات العميل', 'All requests from this client')}
        </h3>
        {loading && <Badge tone="neutral">{L('بندوّر على القديم…', 'Checking...')}</Badge>}
      </div>
      <p className="crm-ld__hint">
        {L(`${s.total} طلبات بنفس الرقم`, `${s.total} requests under this phone`)}
        {s.open > 0 && ` · ${L(`${s.open} مفتوح`, `${s.open} open`)}`}
      </p>
      <ul className="crm-ld__reqs">
        {s.others.map((o) => (
          <li key={o.id} className={`crm-ld__req${o.archived ? ' is-archived' : ''}`}>
            <div>
              <strong>{o.kind}</strong>
              <small>{[o.source, o.stage, fmtDay(o.createdMs, isAr), o.owner].filter(Boolean).join(' · ')}{o.archived ? ` · ${L('مؤرشف', 'archived')}` : ''}</small>
            </div>
            <button type="button" className="ui-btn ui-btn--secondary ui-btn--sm" onClick={() => open(o.id)}>{L('افتح', 'Open')}</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
