// The signed-in staff member, set once by the CRM shell, so the activity log can say who did something without every
// caller passing it (and without loading Firebase on the public site). Empty outside the CRM.
let name = '';
let uid = '';
export const setActorName = (value, id = '') => { name = String(value || '').trim().slice(0, 60); uid = String(id || ''); };
export const getActorName = () => name;
export const getActorUid = () => uid;

/**
 * What a new client carries about the visit that brought them. A client typed in by the team has none: it is the
 * employee's browser, and its ad, pages and time on the site would be counted as the client's.
 */
export function visitFieldsOf(actorUid, { journey = {}, attribution = null, firstTouch = null, visitorId = '' } = {}) {
  if (actorUid) return { createdBy: actorUid };
  return {
    createdBy: 'online_visitor',
    digitalJourney: journey.events || [],
    dwellTimeFormatted: journey.dwellTimeFormatted || '',
    dwellTimeSeconds: journey.dwellTimeSeconds || 0,
    // Ties the request to this visitor's browsing profile (only when they accepted analytics)
    analyticsVisitorId: visitorId,
    isLiveTracked: true,
    // This visit's source, and the visitor's very first one (when they differ the profile shows both)
    marketingAttribution: { ...attribution, ...(firstTouch ? { firstTouch } : {}) },
    utmSource: attribution?.source || 'مباشر',
    utmCampaign: attribution?.campaign || 'direct'
  };
}
