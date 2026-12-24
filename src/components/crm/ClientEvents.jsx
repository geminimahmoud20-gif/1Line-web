import { Inbox, UserPlus, Megaphone, Download, Eye, Heart, Scale, Calculator, MessageCircle } from 'lucide-react';
import { Badge, Button } from '../ui';
import { dealStageName } from '../../utils/dealStages';
import './platform-accounts.css';

const ICONS = { signup: UserPlus, request: Inbox, demand: Megaphone, download: Download, view: Eye, favorite: Heart, compare: Scale, calculator: Calculator, whatsapp: MessageCircle };
const openFile = (lead) => window.dispatchEvent(new CustomEvent('oneline_open_lead', { detail: { leadId: lead.id, lead } }));
const day = (ms) => new Date(ms).toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'short', year: 'numeric' });

/** What a client did on the platform, one line each (utils/platformAccounts accountEvents). A request opens its file */
export default function ClientEvents({ events = [], leads = [], currentId = '', onOpenLead = openFile }) {
  const byId = new Map(leads.map((l) => [String(l.id), l]));
  return (
    <ol className="pa-events">
      {events.map((e) => {
        const Icon = ICONS[e.kind] || Inbox;
        const lead = e.leadId ? byId.get(String(e.leadId)) : null;
        const here = lead && String(lead.id) === String(currentId);
        return (
          <li key={e.id} className={`pa-event is-${e.kind}`}>
            <span className="pa-event__icon" aria-hidden="true"><Icon size={14} /></span>
            <span className="pa-event__text"><b>{e.text}</b>{e.detail && <span>{e.detail}</span>}</span>
            {lead && <Badge>{dealStageName(lead.status)}{lead.isArchived ? ' · مؤرشف' : ''}</Badge>}
            <time dateTime={new Date(e.at).toISOString()}>{day(e.at)}</time>
            {lead && !here && <Button size="sm" variant="ghost" onClick={() => onOpenLead(lead)}>افتح</Button>}
          </li>
        );
      })}
    </ol>
  );
}
