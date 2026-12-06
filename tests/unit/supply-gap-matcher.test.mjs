import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectAreaSupplyDeficits,
  findUnconvertedSellerLeads,
  matchSellerLeadsToSupplyDeficits,
  buildPrepopulatedPropertyFromLead,
  mergeInspectionDataIntoListing,
  resolveCleanAreaName
} from '../../src/utils/supplyGapMatcher.js';

const MOCK_AREAS = [
  { id: 'center_akhmeem', name_ar: 'أخميم', name_en: 'Akhmim', parentId: '' },
  { id: 'sohag_east', name_ar: 'سوهاج شرق', name_en: 'East Sohag', parentId: '' },
  { id: 'sohag_west', name_ar: 'سوهاج غرب', name_en: 'West Sohag', parentId: '' },
  { id: 'new_sohag', name_ar: 'سوهاج الجديدة', name_en: 'New Sohag', parentId: '' }
];

test('detectAreaSupplyDeficits identifies zero stock as critical and high demand as high deficit', () => {
  const properties = [
    { id: 'p1', areaKey: 'sohag_east', status: 'published', type: 'apartment' },
    { id: 'p2', areaKey: 'sohag_east', status: 'published', type: 'apartment' },
    { id: 'p3', areaKey: 'sohag_east', status: 'published', type: 'apartment' },
    { id: 'p4', areaKey: 'sohag_east', status: 'published', type: 'apartment' },
    // sohag_west has only 1 property
    { id: 'p5', areaKey: 'sohag_west', status: 'published', type: 'villa' }
    // center_akhmeem and new_sohag have 0 properties
  ];

  const demands = [
    { id: 'd1', area: 'center_akhmeem', status: 'active' },
    { id: 'd2', area: 'center_akhmeem', status: 'active' },
    { id: 'd3', area: 'sohag_west', status: 'active' },
    { id: 'd4', area: 'sohag_west', status: 'active' }
  ];

  const deficits = detectAreaSupplyDeficits(properties, demands, MOCK_AREAS);

  // Akhmim has 0 stock and 2 demands => critical
  const akhmeemDeficit = deficits.find((d) => d.areaId === 'center_akhmeem');
  assert.ok(akhmeemDeficit, 'Akhmim should be detected as deficit');
  assert.equal(akhmeemDeficit.severity, 'critical');
  assert.equal(akhmeemDeficit.activeSupply, 0);
  assert.equal(akhmeemDeficit.buyerDemandsCount, 2);

  // Sohag West has 1 stock and 2 demands => high deficit
  const westDeficit = deficits.find((d) => d.areaId === 'sohag_west');
  assert.ok(westDeficit);
  assert.equal(westDeficit.severity, 'high');
  assert.equal(westDeficit.activeSupply, 1);

  // Sohag East has 4 properties => balanced, not in deficits list
  const eastDeficit = deficits.find((d) => d.areaId === 'sohag_east');
  assert.equal(eastDeficit, undefined);
});

test('resolveCleanAreaName strips raw area_ machine IDs and returns clean Arabic name', () => {
  // Case 1: Known area ID
  assert.equal(resolveCleanAreaName('center_akhmeem', MOCK_AREAS, {}), 'أخميم');

  // Case 2: Machine ID "area_mvruggdx" but location text has Akhmim
  const cleaned = resolveCleanAreaName('area_mvruggdx', MOCK_AREAS, { location: 'شقة في أخميم شارع حلمي الشريف' });
  assert.equal(cleaned, 'أخميم');

  // Case 3: Machine ID with no text match falls back to default city name rather than machine ID
  const fallback = resolveCleanAreaName('area_abcdef123', MOCK_AREAS, {});
  assert.equal(fallback, 'سوهاج');
});

test('findUnconvertedSellerLeads excludes already converted and rejected leads, extracts valid specs', () => {
  const properties = [
    { id: 'prop-converted-1', sourceLeadId: 'lead-already-converted', status: 'published' }
  ];

  const leads = [
    {
      id: 'lead-already-converted',
      name: 'عميل تم تحويله',
      type: 'seller',
      details: { area: 'center_akhmeem', askingPrice: '2,000,000' }
    },
    {
      id: 'lead-rejected',
      name: 'عميل مرفوض',
      type: 'seller',
      status: 'lost',
      lostReason: 'property_rejected',
      details: { area: 'center_akhmeem', askingPrice: '1,500,000' }
    },
    {
      id: 'lead-candidate-1',
      name: 'نورهان اسماعيل',
      phone: '01011122233',
      type: 'seller',
      details: {
        propertyType: 'apartment',
        area: 'center_akhmeem',
        askingPrice: '1,750,000',
        size: '120',
        rooms: '4',
        floor: '3',
        images: ['https://example.com/img1.jpg', 'https://example.com/img2.jpg']
      }
    }
  ];

  const candidates = findUnconvertedSellerLeads(leads, properties, MOCK_AREAS);

  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].leadId, 'lead-candidate-1');
  assert.equal(candidates[0].leadName, 'نورهان اسماعيل');
  assert.equal(candidates[0].askingPrice, 1750000);
  assert.equal(candidates[0].size, 120);
  assert.equal(candidates[0].rooms, 4);
  assert.equal(candidates[0].images.length, 2);
  assert.ok(candidates[0].readinessScore >= 80);
});

test('findUnconvertedSellerLeads does not mistake a buyer lead for a seller (both forms store details.propertyType)', () => {
  const leads = [
    {
      id: 'lead-buyer-1',
      name: 'م اشرف محمد حسين',
      phone: '01019754902',
      type: 'buyer',
      landingPage: '/buy',
      details: { propertyType: 'apartment', area: 'center_akhmeem', budget: '3-3.5m', paymentMethod: 'cash', timeframe: 'immediate' }
    }
  ];

  const candidates = findUnconvertedSellerLeads(leads, [], MOCK_AREAS);

  assert.equal(candidates.length, 0);
});

test('matchSellerLeadsToSupplyDeficits cross-matches candidate leads with shortage areas', () => {
  const properties = [
    { id: 'p1', areaKey: 'sohag_east', status: 'published', type: 'apartment' }
  ];

  const demands = [
    { id: 'd1', area: 'center_akhmeem', status: 'active' }
  ];

  const leads = [
    {
      id: 'lead-akhmeem-owner',
      name: 'مالك عقار أخميم',
      phone: '01099887766',
      type: 'seller',
      details: {
        propertyType: 'apartment',
        area: 'center_akhmeem',
        askingPrice: '1,750,000',
        size: '120'
      }
    }
  ];

  const matchResult = matchSellerLeadsToSupplyDeficits(properties, leads, demands, MOCK_AREAS);

  assert.equal(matchResult.totalDeficitAreas >= 1, true);
  const akhmeemMatch = matchResult.matchedDeficits.find((d) => d.areaId === 'center_akhmeem');
  assert.ok(akhmeemMatch);
  assert.equal(akhmeemMatch.matchingCount, 1);
  assert.equal(akhmeemMatch.matchingLeads[0].leadId, 'lead-akhmeem-owner');
  assert.equal(akhmeemMatch.matchingValue, 1750000);
});

test('buildPrepopulatedPropertyFromLead creates clean deterministic draft without machine codes in title', () => {
  const lead = {
    id: 'lead-777',
    name: 'مؤمن رمضان',
    phone: '01151015008',
    type: 'seller',
    notes: 'المالك يرغب في البيع العاجل كاش',
    details: {
      propertyType: 'apartment',
      area: 'area_mvruggdx',
      location: 'أخميم شارع حلمي الشريف',
      askingPrice: '1,750,000',
      size: '120',
      rooms: '4',
      floor: '2',
      finishing: 'super_lux',
      finishingLabelAr: 'سوبر لوكس',
      images: ['https://example.com/p1.jpg']
    }
  };

  const draft = buildPrepopulatedPropertyFromLead(lead, MOCK_AREAS);

  assert.equal(draft.suggestedId, 'prop-777');
  assert.equal(draft.type, 'apartment');
  assert.equal(draft.price, 1750000);
  assert.equal(draft.size, 120);
  assert.equal(draft.bedrooms, 4);
  assert.equal(draft.floor, '2');
  assert.equal(draft.contactName, 'مؤمن رمضان');
  assert.equal(draft.contactPhone, '01151015008');
  assert.equal(draft.sourceLeadId, 'lead-777');
  assert.equal(draft.status, 'hidden');

  // Verify title is cleanly formatted and contains NO machine code "area_mvruggdx"
  assert.ok(draft.title_ar.includes('أخميم'));
  assert.ok(!draft.title_ar.includes('area_mvruggdx'));
  assert.equal(draft.title_ar, 'عرض بيع: شقة سكنية 120م² في أخميم');
});

test('buildPrepopulatedPropertyFromLead never doubles the "lead" prefix in the property code shown to clients', () => {
  // Every lead is saved as `lead-<timestamp>` (PropertiesContext.jsx); the property code built from
  // it must not carry that prefix twice, since the app shows it to clients uppercased as-is
  // (`property.id.toUpperCase()`) - PROP-LEAD-LEAD-1794868096272 is the bug this guards against.
  const leadWithPrefix = { id: 'lead-1794868096272', name: 'test', details: {} };
  assert.equal(buildPrepopulatedPropertyFromLead(leadWithPrefix).suggestedId, 'prop-1794868096272');

  // A lead id with no "lead-" prefix (e.g. a bare Firestore doc id) still gets one, unchanged
  const leadWithoutPrefix = { id: 'xZ9kq2', name: 'test', details: {} };
  assert.equal(buildPrepopulatedPropertyFromLead(leadWithoutPrefix).suggestedId, 'prop-xZ9kq2');
});

test('buildPrepopulatedPropertyFromLead merges the field inspection report\'s photos with the client\'s own, and prefers its verified size/floor/rooms/price', () => {
  const lead = {
    id: 'lead-888',
    name: 'كريم عادل',
    phone: '01000000001',
    type: 'seller',
    details: {
      propertyType: 'apartment',
      area: 'area_mvruggdx',
      askingPrice: '1,500,000', // the client's own guess, before anyone visited
      size: '100',
      rooms: '3',
      floor: '1',
      images: ['https://example.com/client-photo.jpg']
    },
    // What the agent actually found on site - more trustworthy than the client's self-report
    siteVisitReport: {
      size: 120,
      rooms: 4,
      floor: '2',
      agentNotes: 'الوحدة في حالة ممتازة، تشطيب سوبر لوكس حديث',
      valuation: { askingPrice: 1500000, recommendedPrice: 1750000 },
      photos: [{ id: 'p1', url: 'https://blob.vercel-storage.com/inspection-1.jpg' }]
    }
  };

  const draft = buildPrepopulatedPropertyFromLead(lead, MOCK_AREAS);

  // Both the client's own photo and the agent's inspection photo end up in the gallery
  assert.deepEqual(draft.images, [
    'https://example.com/client-photo.jpg',
    'https://blob.vercel-storage.com/inspection-1.jpg'
  ]);
  // The verified on-site numbers win over the client's earlier self-report
  assert.equal(draft.size, 120);
  assert.equal(draft.bedrooms, 4);
  assert.equal(draft.floor, '2');
  assert.equal(draft.price, 1750000);
  assert.equal(draft.description_ar, 'الوحدة في حالة ممتازة، تشطيب سوبر لوكس حديث');
});

test('mergeInspectionDataIntoListing fills an unpublished draft\'s missing photos/description from the inspection', () => {
  const lead = {
    id: 'lead-999',
    name: 'سامح فتحي',
    details: { area: 'sohag_east' },
    siteVisitReport: {
      agentNotes: 'تشطيب ممتاز وموقع مميز',
      photos: [
        { id: 'p1', url: 'https://blob.vercel-storage.com/already-there.jpg' },
        { id: 'p2', url: 'https://blob.vercel-storage.com/brand-new.jpg' }
      ]
    }
  };

  // The draft was created (e.g. a plain "add listing") before the inspection, with one photo already
  // in it (coincidentally the same URL the report also carries) and no description yet.
  const draft = {
    id: 'prop-1',
    status: 'hidden',
    images: ['https://blob.vercel-storage.com/already-there.jpg'],
    description_ar: ''
  };

  const merged = mergeInspectionDataIntoListing(draft, lead, MOCK_AREAS);
  assert.deepEqual(merged.images, [
    'https://blob.vercel-storage.com/already-there.jpg',
    'https://blob.vercel-storage.com/brand-new.jpg'
  ]);
  assert.equal(merged.description_ar, 'تشطيب ممتاز وموقع مميز');

  // Status spelled the legacy way ('draft' instead of 'hidden') still counts as unpublished
  const legacyDraft = { ...draft, status: 'draft' };
  const mergedLegacy = mergeInspectionDataIntoListing(legacyDraft, lead, MOCK_AREAS);
  assert.ok(mergedLegacy.images.includes('https://blob.vercel-storage.com/brand-new.jpg'));
});

test('mergeInspectionDataIntoListing never touches a published listing', () => {
  const lead = {
    id: 'lead-999',
    siteVisitReport: { agentNotes: 'ملاحظة جديدة', photos: [{ id: 'p1', url: 'https://blob.vercel-storage.com/new.jpg' }] }
  };
  const published = { id: 'prop-2', status: 'published', images: [], description_ar: '' };
  const result = mergeInspectionDataIntoListing(published, lead, MOCK_AREAS);
  assert.strictEqual(result, published);
});

test('mergeInspectionDataIntoListing keeps an existing description and does not duplicate photos already present', () => {
  const lead = {
    id: 'lead-999',
    siteVisitReport: { agentNotes: 'ملاحظة التقرير', photos: [{ id: 'p1', url: 'https://blob.vercel-storage.com/a.jpg' }] }
  };
  const draft = { id: 'prop-3', status: 'hidden', images: ['https://blob.vercel-storage.com/a.jpg'], description_ar: 'وصف اتكتب الأول' };
  const result = mergeInspectionDataIntoListing(draft, lead, MOCK_AREAS);
  // Nothing new to add -> the same object comes back untouched
  assert.strictEqual(result, draft);
});
