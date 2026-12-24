// A request exactly as the site's own code sends it (context/PropertiesContext.jsx handleAddNewLead):
// every field, not a minimal object, so a rule that refuses one of them fails a test instead of a client.
export const siteLead = (over = {}) => {
  const now = new Date().toISOString();
  const status = over.status || 'new';
  return {
    id: `lead-${Date.now()}`, timestamp: now, version: 1, name: 'منى السيد', phone: '+201097531864', whatsapp: '+201097531864', email: '',
    source: 'website', type: 'buyer', area: 'new_sohag', propertyType: 'apartment', notes: 'طلب من الموقع', temperature: '', brokerId: null,
    assignedTo: 'Sales Team A', nextFollowUpAt: null, createdAt: now, updatedAt: now, createdBy: 'online_visitor', lastActivityAt: now,
    followUp: 'Pending Contact', stageHistory: [{ s: status, at: now }], activityLogs: [{ timestamp: now, action: 'تسجيل العميل لأول مرة عبر المنصة' }],
    digitalJourney: [], dwellTimeFormatted: '1m', dwellTimeSeconds: 60, analyticsVisitorId: '', isLiveTracked: true,
    marketingAttribution: { source: 'مباشر' }, utmSource: 'مباشر', utmCampaign: 'direct', budget: 2500000, status,
    details: { propertyType: 'apartment', area: 'new_sohag' },
    ...over
  };
};

/** What the site sends for a booked viewing, a request to reserve, and a finished «رشح لي عقاري» */
export const HOT_REQUESTS = [
  { type: 'viewing_request', status: 'contacted', source: 'طلب معاينة (صفحة العقار)', propertyId: 'p1', propertyTitle: 'شقة', propertyPrice: 2500000, serialCode: '1L-X', tourType: 'field', date: '2027-01-05', slot: 'evening', details: { propertyId: 'p1', targetPropertyId: 'p1', visitDate: '2027-01-05', visitSlot: 'evening' } },
  { type: 'reservation_request', status: 'site_visit', source: 'طلب حجز مبدئي (صفحة العقار)', propertyId: 'p1', propertyTitle: 'شقة', propertyPrice: 2500000, temperature: 'hot', details: { propertyId: 'p1', targetPropertyId: 'p1', preferredTime: 'any', notes: '' } },
  { type: 'buyer_demand_quiz', status: 'contacted', source: 'رشح لي عقاري', details: { demandId: 'd1', budget: 2500000, propertyType: 'apartment', area: 'new_sohag', matchAnswers: { kind: 'apartment' } } }
];
