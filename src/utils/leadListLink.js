// =============================================================
//  /crm?tab=leads&list=late&who=me: the list a notification counted, as the leads screen's own filters.
//  list: a view of utils/crmLeadViews filterLeads. who: me | none.   tests/unit/bell-seen.test.mjs
// =============================================================
const LISTS = ['late', 'due'];

let seq = 0;
/** { list, who, seq } or null when the link names no list. Each link opens once (seq) */
export function leadListFromUrl(search) {
  const p = search instanceof URLSearchParams ? search : new URLSearchParams(search || '');
  const list = LISTS.includes(p.get('list')) ? p.get('list') : 'all';
  const who = ['me', 'none'].includes(p.get('who')) ? p.get('who') : 'all';
  if (p.get('tab') !== 'leads' || (list === 'all' && who === 'all')) return null;
  seq += 1;
  return { list, who, seq };
}

/** The owner filter's value (utils/crmLeadViews matchesOwner) */
export const ownerFilterFor = (who, uid) => (who === 'none' ? 'none' : who === 'me' && uid ? `user:${uid}` : 'all');
