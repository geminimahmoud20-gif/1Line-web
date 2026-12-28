// =============================================================
//  The one place a client's WhatsApp message is chosen, so the client file, the clients table,
//  the deals board and the site-accounts list all send the same words.
// =============================================================
import { PROPERTY_TYPES } from '../data/propertiesData';
import { getAreas } from './areasData';
import { placeNameOf } from './buyerRequest';
import { isSellerLead } from './crmLeadViews';
import { buyerMessageFor, buyerMessages } from './buyerMessages';
import { ownerMessageFor, ownerMessages } from './ownerMessages';

/** What a message says about the file: only a place and a kind we can name, never a code */
export function messageContext(lead = {}, { areas = getAreas(), agentName = '' } = {}) {
  const areaId = lead.area || lead.details?.area;
  const type = lead.propertyType || lead.details?.propertyType;
  return {
    areaName: (areaId && areaId !== 'all' && placeNameOf(areaId, areas)) || 'سوهاج',
    propTypeName: PROPERTY_TYPES.find((t) => t.id === type)?.name_ar || 'عقار',
    agentName
  };
}

/** { id, title, msg }: the message that fits this client now */
export const clientMessageFor = (lead, opts) => (isSellerLead(lead) ? ownerMessageFor : buyerMessageFor)(lead, messageContext(lead, opts));

/** Every message for this client, the fitting one first */
export function clientMessages(lead, opts) {
  const ctx = messageContext(lead, opts);
  const all = (isSellerLead(lead) ? ownerMessages : buyerMessages)(lead, ctx);
  const fit = clientMessageFor(lead, opts);
  return [fit, ...all.filter((m) => m.id !== fit.id)];
}
