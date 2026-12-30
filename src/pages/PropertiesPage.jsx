import { useState, useMemo, useEffect, lazy, Suspense } from 'react';
import { inBounds } from '../utils/mapPins';
import { getAreas } from '../utils/areasData';
import { hasNoRooms } from '../utils/propertyKinds';
import { useSearchParams } from 'react-router-dom';
import { 
  LayoutGrid, 
  Map as MapIcon, 
  ArrowUpDown,
  Users
} from 'lucide-react';
import { FAMILY_KINDS } from '../utils/propertyInsights';
import '../styles/expat-suite.css';
import PropertyCard from '../components/properties/PropertyCard';
import PropertyFilters from '../components/properties/PropertyFilters';
// Leaflet (~45KB) is only needed once the visitor switches to the map view
const PropertyMapView = lazy(() => import('../components/properties/PropertyMapView'));
import ZeroResultsFallback from '../components/properties/ZeroResultsFallback';
import Pagination from '../components/common/Pagination';
import { updatePageSeo, buildBreadcrumbSchema } from '../utils/seoHelper';
import { track } from '../utils/analytics';
import { searchPropertiesSemantic, parseSemanticQuery } from '../utils/semanticSearchEngine';
import { hasLandShare } from '../utils/buildingFeatures';
import { finishingGroupOf } from '../utils/unitHandover';
import '../styles/light-headers.css';
import LandingLinks from '../components/properties/LandingLinks';
import { inArea } from '../utils/areaLookup';
import { blockedByApproval } from '../utils/publishApproval';
import { evaluateListingPricing } from '../utils/pricingEvaluation';
import { paymentTerms, hasInstallmentPlan } from '../utils/paymentTerms';
import { compareByRotation, rotationBucket, DEFAULT_ROTATION_HOURS } from '../utils/listingRotation';
import './PropertiesPage.app.css';

// Area centre for listings placed only by their area (map bubbles, "search this area")
const areaCenterOf = (key) => {
  const c = getAreas().find((a) => a.id === key)?.center;
  return c && Number.isFinite(Number(c.lat)) ? { lat: Number(c.lat), lng: Number(c.lng) } : null;
};

// Slider ceiling; a maxPrice at the cap means "no upper limit"
const MAX_PRICE_CAP = 15000000;

// Budget keys used by the hero search, lifestyle links and quick filters
function budgetRange(key, maxParam, minParam) {
  // ?maxPrice=2500000 (e.g. from the market page's budget tool, or this page's own filters writing
  // themselves back to the URL) caps the range directly; ?minPrice sets the floor the same way.
  const cap = Number(maxParam);
  const floor = Number(minParam);
  if (cap > 0 || floor > 0) return { minPrice: floor > 0 ? floor : 0, maxPrice: cap > 0 ? cap : MAX_PRICE_CAP };
  switch (key) {
    case 'under_3m': return { minPrice: 0, maxPrice: 3000000 };
    case '3m_to_6m': return { minPrice: 3000000, maxPrice: 6000000 };
    case 'over_6m':
    case 'above_6m': return { minPrice: 6000000, maxPrice: MAX_PRICE_CAP };
    default: return { minPrice: 0, maxPrice: MAX_PRICE_CAP };
  }
}

export default function PropertiesPage({
  lang,
  currency = 'EGP',
  properties,
  favorites,
  onToggleFavorite,
  compareList = [],
  onToggleCompare,
  onQuickView
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [viewMode, setViewMode] = useState('grid'); // 'grid' (الافتراضي الشبكي الفاخر) | 'split' (خريطة وقائمة)
  const [selectedProperty, setSelectedProperty] = useState(null);
  const [hoveredPropertyId, setHoveredPropertyId] = useState(null);
  const [sortBy, setSortBy] = useState('featured'); // 'featured' | 'price_asc' | 'price_desc' | 'size_desc'
  const [marketAlignedOnly, setMarketAlignedOnly] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [rotWindow, setRotWindow] = useState(() => rotationBucket());
  useEffect(() => {
    const id = setInterval(() => {
      const next = rotationBucket();
      setRotWindow((prev) => (prev === next ? prev : next));
    }, 60 * 1000);
    return () => clearInterval(id);
  }, []);
  const PAGE_SIZE = 9;

  // Dynamic SEO for Properties Catalog
  useEffect(() => {
    const isAr = lang === 'ar';
    updatePageSeo({
      title: isAr ? 'استكشاف العقارات بسوهاج | شقق وفيلات وأراضي' : 'Properties in Sohag | Apartments & Villas',
      description: isAr 
        ? 'تصفح أحدث العقارات المفحوصة والمعتمدة قانونياً في سوهاج وسوهاج الجديدة مع منصة 1Line.' 
        : 'Explore certified properties in Sohag and New Sohag with 1Line Real Estate.',
      url: '/properties',
      type: 'website',
      schemaId: 'breadcrumb-schema',
      schema: buildBreadcrumbSchema([
        { name: isAr ? 'الرئيسية' : 'Home', url: '/' },
        { name: isAr ? 'العقارات' : 'Properties', url: '/properties' }
      ])
    });
  }, [lang]);

  // Initialize filters from URL search params
  const [filters, setFilters] = useState({
    query: searchParams.get('q') || '',
    type: searchParams.get('type') || 'all',
    area: searchParams.get('area') || 'all',
    ...budgetRange(searchParams.get('budget'), searchParams.get('maxPrice'), searchParams.get('minPrice')),
    bedrooms: searchParams.get('bedrooms') || 'all',
    completionStatus: searchParams.get('completionStatus') || 'all',
    finishing: searchParams.get('finishing') || 'all',
    paymentPlan: searchParams.get('paymentPlan') || (searchParams.get('financing') === 'true' ? 'installments' : 'all'),
    maxInstallmentYears: 'all',
    smartTags: (searchParams.get('tags') || '').split(',').filter(Boolean)
  });

  // بيت العيلة filter lives in the URL only (?family=full_building …), set from the homepage hub or the chips below
  const familyFilter = searchParams.get('family') || 'all';
  const setFamilyFilter = (kind) => {
    const next = new URLSearchParams(searchParams);
    if (!kind || kind === 'all') next.delete('family'); else next.set('family', kind);
    setSearchParams(next);
  };

  // Synchronize URL search params (e.g. from Omnisearch or external links) with active filters.
  // Adjusted during render when the URL changes, so the list never renders once with stale filters.
  const [syncedParams, setSyncedParams] = useState(searchParams);
  if (syncedParams !== searchParams) {
    setSyncedParams(searchParams);
    const q = searchParams.get('q') || '';
    const type = searchParams.get('type') || 'all';
    const area = searchParams.get('area') || 'all';
    const { minPrice, maxPrice } = budgetRange(searchParams.get('budget'), searchParams.get('maxPrice'), searchParams.get('minPrice'));
    const bedrooms = searchParams.get('bedrooms') || 'all';
    const paymentPlan = searchParams.get('paymentPlan') || (searchParams.get('financing') === 'true' ? 'installments' : 'all');
    const completionStatus = searchParams.get('completionStatus') || 'all';
    const finishing = searchParams.get('finishing') || 'all';
    const smartTags = (searchParams.get('tags') || '').split(',').filter(Boolean);

    setFilters(prev => {
      if (prev.query === q && prev.type === type && prev.area === area && prev.maxPrice === maxPrice && prev.minPrice === minPrice && prev.bedrooms === bedrooms && prev.paymentPlan === paymentPlan
        && prev.completionStatus === completionStatus && prev.finishing === finishing && prev.smartTags.join(',') === smartTags.join(',')) {
        return prev;
      }
      return { ...prev, query: q, type, area, minPrice, maxPrice, bedrooms, paymentPlan, completionStatus, finishing, smartTags };
    });
  }

  // Reset pagination on filter or sort change without cascading effect renders
  const [prevFilterState, setPrevFilterState] = useState({ filters, sortBy, familyFilter, marketAlignedOnly });
  if (prevFilterState.filters !== filters || prevFilterState.sortBy !== sortBy || prevFilterState.familyFilter !== familyFilter || prevFilterState.marketAlignedOnly !== marketAlignedOnly) {
    setPrevFilterState({ filters, sortBy, familyFilter, marketAlignedOnly });
    setCurrentPage(1);
  }

  // What visitors look for (area / type / budget) once they stop changing the filters
  const searchSignature = JSON.stringify([filters.query, filters.type, filters.area, filters.minPrice, filters.maxPrice, filters.bedrooms, filters.paymentPlan]);
  useEffect(() => {
    const [query, type, area, minPrice, maxPrice, bedrooms, payment] = JSON.parse(searchSignature);
    const chosen = query || type !== 'all' || area !== 'all' || minPrice > 0 || (maxPrice && maxPrice !== MAX_PRICE_CAP) || bedrooms !== 'all' || payment !== 'all';
    if (!chosen) return undefined;
    // The slider's own bounds (0 … cap) mean "no budget chosen"
    const budget = {
      minPrice: minPrice > 0 ? minPrice : undefined,
      maxPrice: maxPrice && maxPrice !== MAX_PRICE_CAP ? maxPrice : undefined,
    };
    const t = setTimeout(() => track('search', { query, type, area, ...budget, bedrooms, payment }), 2000);
    return () => clearTimeout(t);
  }, [searchSignature]);

  // Typing a letter re-runs semantic search (clones every property) and the full filter/sort pass
  // over the whole catalog — on every keystroke, with no debounce. Only the text query needs this:
  // the other filters are click-driven (select/slider), not typed, so they stay instant.
  const [debouncedQuery, setDebouncedQuery] = useState(filters.query);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(filters.query), 300);
    return () => clearTimeout(t);
  }, [filters.query]);

  const handleFilterChange = (key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    // Keeps the URL shareable/back-button-safe for the filters a visitor actually changes here
    // (type/area/bedrooms/payment/completion/finishing/tags/budget/query) — replace, not push, so
    // each keystroke or click doesn't add a new browser-history entry.
    const URL_KEY = { query: 'q', type: 'type', area: 'area', bedrooms: 'bedrooms', paymentPlan: 'paymentPlan', completionStatus: 'completionStatus', finishing: 'finishing' };
    if (key === 'smartTags') {
      const next = new URLSearchParams(searchParams);
      if (!Array.isArray(value) || value.length === 0) next.delete('tags'); else next.set('tags', value.join(','));
      setSearchParams(next, { replace: true });
    } else if (URL_KEY[key]) {
      const next = new URLSearchParams(searchParams);
      if (!value || value === 'all' || value === '') next.delete(URL_KEY[key]); else next.set(URL_KEY[key], value);
      setSearchParams(next, { replace: true });
    } else if (key === 'minPrice' || key === 'maxPrice') {
      const next = new URLSearchParams(searchParams);
      const nextMin = key === 'minPrice' ? value : filters.minPrice;
      const nextMax = key === 'maxPrice' ? value : filters.maxPrice;
      if (!nextMin || nextMin <= 0) next.delete('minPrice'); else next.set('minPrice', String(nextMin));
      if (!nextMax || nextMax === MAX_PRICE_CAP) next.delete('maxPrice'); else next.set('maxPrice', String(nextMax));
      next.delete('budget'); // an explicit min/max now takes precedence over the preset key
      setSearchParams(next, { replace: true });
    }
  };

  const handleResetFilters = () => {
    setMapBounds(null);
    setMarketAlignedOnly(false);
    setFilters({
      query: '',
      type: 'all',
      area: 'all',
      minPrice: 0,
      maxPrice: MAX_PRICE_CAP,
      bedrooms: 'all',
      completionStatus: 'all',
      finishing: 'all',
      paymentPlan: 'all',
      maxInstallmentYears: 'all',
      smartTags: []
    });
    setSearchParams({});
  };

  // Safe properties pool fallback to ensure verified catalog is never empty
  // Complete listings only (utils/siteReady); samples fill the list while the catalogue loads
  const safeProperties = useMemo(() => (Array.isArray(properties) ? properties : []), [properties]);

  // The catalog everyone downstream (filters, zero-results suggestions, the map) should ever see —
  // deleted/trashed/hidden/draft/not-yet-approved listings are never shown to a visitor, in any of
  // this page's views, not only the filtered grid.
  const visibleProperties = useMemo(
    () => safeProperties.filter((prop) => !(prop.isDeleted || prop.status === 'trash' || prop.status === 'hidden' || prop.status === 'draft' || blockedByApproval(prop))),
    [safeProperties]
  );

  // Parse semantic query tags if query is present
  const parsedSemantic = useMemo(() => {
    if (!filters.query || !filters.query.trim()) return null;
    return parseSemanticQuery(filters.query);
  }, [filters.query]);

  // Filter & Sort Properties
  const matchedProperties = useMemo(() => {
    const pool = visibleProperties;

    // 2. If semantic query exists, rank by semantic engine (debounced: this clones every property)
    let list = pool;
    if (debouncedQuery && debouncedQuery.trim() !== '') {
      list = searchPropertiesSemantic(pool, debouncedQuery);
    }

    // 3. Apply manual dropdown filters
    return list.filter((prop) => {
      // Family hub filter
      if (familyFilter !== 'all' && prop.family?.kind !== familyFilter) return false;

      // Type filter
      if (filters.type && filters.type !== 'all' && prop.type !== filters.type) return false;

      // Area filter
      // A main area shows its sub-areas' listings too
      if (filters.area && filters.area !== 'all' && !inArea(prop.areaKey, filters.area, getAreas())) return false;

      // Max Price filter
      if (filters.maxPrice && filters.maxPrice !== MAX_PRICE_CAP && prop.price > filters.maxPrice) return false;
      if (filters.minPrice && prop.price < filters.minPrice) return false;

      // Bedrooms filter - strictly applies to residential properties only
      if (filters.bedrooms && filters.bedrooms !== 'any' && filters.bedrooms !== 'all' && String(filters.bedrooms).trim() !== '') {
        const isNonResidential = hasNoRooms(prop.type) || ['commercial', 'land', 'administrative', 'agricultural', 'industrial'].includes(prop.category);
        if (isNonResidential) return false;

        if (filters.bedrooms === '4+') {
          if ((prop.bedrooms || 0) < 4) return false;
        } else {
          const parsedBeds = parseInt(filters.bedrooms, 10);
          if (!isNaN(parsedBeds) && (prop.bedrooms || 0) !== parsedBeds) return false;
        }
      }

      // Completion / Delivery Status filter
      if (filters.completionStatus && filters.completionStatus !== 'all') {
        if (filters.completionStatus === 'ready') {
          const isReady = prop.completionStatus === 'ready' || 
            (prop.description_ar && prop.description_ar.includes('فوري')) || 
            (prop.description_en && prop.description_en.toLowerCase().includes('ready'));
          if (!isReady) return false;
        } else if (filters.completionStatus === 'under_construction') {
          const isUnder = prop.completionStatus === 'under_construction' || 
            prop.completionStatus === 'off_plan' ||
            (prop.description_ar && prop.description_ar.includes('إنشاء'));
          if (!isUnder) return false;
        }
      }

      // Finishing Quality filter
      if (filters.finishing && filters.finishing !== 'all') {
        const group = finishingGroupOf(prop);
        if (filters.finishing === 'lux' && group !== 'finished') return false;
        if (filters.finishing === 'core' && group !== 'core') return false;
      }

      // Payment Plan filter — uses unified paymentTerms/hasInstallmentPlan so modern structured
      // installment plans (installmentMonths / installmentAmount) are recognized alongside legacy installmentYears.
      const terms = paymentTerms(prop);
      const isInst = hasInstallmentPlan(terms);
      if (filters.paymentPlan && filters.paymentPlan !== 'all') {
        if (filters.paymentPlan === 'cash') {
          if (isInst) return false;
        } else if (filters.paymentPlan === 'installments') {
          if (!isInst) return false;
        }
      }

      // Installment Years
      if (filters.maxInstallmentYears && filters.maxInstallmentYears !== 'all') {
        const reqYears = parseInt(filters.maxInstallmentYears, 10);
        const years = Number(prop.installmentYears) || (terms.months ? terms.months / 12 : 0);
        if (reqYears === 3 && years > 3) return false;
        if (reqYears === 5 && years > 5) return false;
        if (reqYears === 7 && years < 7) return false;
      }

      // Smart Tags Filter
      if (filters.smartTags && filters.smartTags.length > 0) {
        for (const tag of filters.smartTags) {
          if (tag === 'nile_view') {
            const hasNile = prop.title_ar?.includes('نيل') || 
              prop.locationName_ar?.includes('نيل') || 
              prop.areaKey === 'corniche' || 
              (prop.features_ar && prop.features_ar.some(f => f.includes('نيل')));
            if (!hasNile) return false;
          }
          if (tag === 'registered') {
            const isReg = prop.legalStatus?.ownershipType_ar?.includes('مسجل') || 
              prop.legalStatus?.ownershipType_en?.toLowerCase().includes('registered') ||
              (prop.features_ar && prop.features_ar.some(f => f.includes('مسجل')));
            if (!isReg) return false;
          }
          if (tag === 'licensed') {
            const isLic = Boolean(prop.legalStatus?.licenseStatus_ar || prop.legalStatus?.reconciliationStatus_ar);
            if (!isLic) return false;
          }
          if (tag === 'land_share') {
            const hasShare = hasLandShare(prop);
            if (!hasShare) return false;
          }
          if (tag === 'investment') {
            const isInv = prop.type === 'commercial' || 
              (prop.badge_ar && prop.badge_ar.includes('عائد')) || 
              (prop.badge_en && prop.badge_en.includes('ROI')) || 
              prop.areaKey === 'new_sohag';
            if (!isInv) return false;
          }
        }
      }

      if (marketAlignedOnly) {
        const evalRes = evaluateListingPricing(prop, { lang, allListings: visibleProperties });
        if (evalRes.isOwnerPriced) return false;
      }

      return true;
    }).sort((a, b) => {
      if (sortBy === 'price_asc') return a.price - b.price;
      if (sortBy === 'price_desc') return b.price - a.price;
      if (sortBy === 'size_desc') return b.size - a.size;
      // If semantic score exists and differs, preserve semantic ranking
      if (a._semanticScore !== undefined && b._semanticScore !== undefined && a._semanticScore !== b._semanticScore) {
        return b._semanticScore - a._semanticScore;
      }
      const featDiff = (b.featured ? 1 : 0) - (a.featured ? 1 : 0);
      if (featDiff !== 0) return featDiff;
      // In default ranking, market-aligned & opportunity units appear before owner-priced units
      const aOwner = evaluateListingPricing(a, { lang, allListings: visibleProperties }).isOwnerPriced ? 1 : 0;
      const bOwner = evaluateListingPricing(b, { lang, allListings: visibleProperties }).isOwnerPriced ? 1 : 0;
      if (aOwner !== bOwner) return aOwner - bOwner;
      return compareByRotation(a, b, rotWindow * DEFAULT_ROTATION_HOURS * 60 * 60 * 1000);
    });
    // Listed field by field (not the whole `filters` object) so a keystroke in the query box only
    // recomputes once `debouncedQuery` settles, instead of on every keystroke.
  }, [
    visibleProperties, debouncedQuery, filters.type, filters.area, filters.minPrice, filters.maxPrice,
    filters.bedrooms, filters.completionStatus, filters.finishing, filters.paymentPlan,
    filters.maxInstallmentYears, filters.smartTags, sortBy, familyFilter, marketAlignedOnly, lang, rotWindow
  ]);

  // Map view: "ابحث في المنطقة دي" limits the list to what the map shows
  const [mapBounds, setMapBounds] = useState(null);
  const boundsActive = viewMode === 'split' && !!mapBounds;
  const filteredProperties = useMemo(
    () => (boundsActive ? matchedProperties.filter((p) => inBounds(p, mapBounds, areaCenterOf)) : matchedProperties),
    [matchedProperties, boundsActive, mapBounds]
  );

  const totalPages = Math.max(1, Math.ceil(filteredProperties.length / PAGE_SIZE));
  const paginatedProperties = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredProperties.slice(start, start + PAGE_SIZE);
  }, [filteredProperties, currentPage, PAGE_SIZE]);

  return (
    <div className="properties-page-wrapper">
      {/* Page header: title + count, sort and view mode on one line. No boxed "how we work" strip
          (that stays on /about and the unit page) — just the title and a short line under it. */}
      <div className="pbar-head">
        <div className="pbar-head-row">
          <div className="pbar-head-titles">
            <h1 className="pbar-title">
              {lang === 'ar' ? 'استكشاف العقارات في سوهاج' : 'Explore Properties in Sohag'}
              <span className="pbar-count">{filteredProperties.length} {lang === 'ar' ? 'عقار متاح' : 'units'}</span>
            </h1>
            <p className="pbar-subtitle">
              {lang === 'ar' ? 'شقق، فيلات، محلات، أراضي، وعقارات زراعية وصناعية معروضة في سوهاج' : 'Apartments, villas, shops, land, farmland and industrial units in Sohag'}
            </p>
          </div>

          <div className="pbar-view-controls">
            <div className="pbar-sort">
              <ArrowUpDown size={13} aria-hidden="true" />
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} aria-label={lang === 'ar' ? 'الترتيب' : 'Sort'}>
                {/* A search in progress silently reorders this by match relevance, not featured-first —
                    say so, instead of showing "Featured First" while something else is actually applied. */}
                <option value="featured">
                  {filters.query.trim()
                    ? (lang === 'ar' ? 'الأكثر تطابقًا' : 'Best match')
                    : (lang === 'ar' ? 'المميز أولاً' : 'Featured First')}
                </option>
                <option value="price_asc">{lang === 'ar' ? 'السعر: من الأقل للأعلى' : 'Price: Low to High'}</option>
                <option value="price_desc">{lang === 'ar' ? 'السعر: من الأعلى للأقل' : 'Price: High to Low'}</option>
                <option value="size_desc">{lang === 'ar' ? 'المساحة: الأكبر أولاً' : 'Size: Largest'}</option>
              </select>
            </div>

            <div className="pbar-view-toggle">
              <button
                type="button"
                className={`pbar-view-btn ${viewMode === 'grid' ? 'is-on' : ''}`}
                onClick={() => setViewMode('grid')}
                title={lang === 'ar' ? 'عرض شبكة العقارات' : 'Grid view'}
                aria-label={lang === 'ar' ? 'عرض شبكة العقارات' : 'Grid view'}
                aria-pressed={viewMode === 'grid'}
              >
                <LayoutGrid size={15} aria-hidden="true" />
                <span className="hide-mobile">{lang === 'ar' ? 'شبكة' : 'Grid'}</span>
              </button>
              <button
                type="button"
                className={`pbar-view-btn ${viewMode === 'split' ? 'is-on' : ''}`}
                onClick={() => setViewMode('split')}
                title={lang === 'ar' ? 'عرض خريطة وقائمة' : 'Map + list view'}
                aria-label={lang === 'ar' ? 'عرض خريطة وقائمة' : 'Map + list view'}
                aria-pressed={viewMode === 'split'}
              >
                <MapIcon size={15} aria-hidden="true" />
                <span className="hide-mobile">{lang === 'ar' ? 'خريطة' : 'Map'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Layout */}
      <div className="properties-main-container">
        {/* Filters Top / Sidebar */}
        <PropertyFilters
          lang={lang}
          filters={filters}
          onFilterChange={handleFilterChange}
          onResetFilters={handleResetFilters}
          totalResults={filteredProperties.length}
          extraActive={(familyFilter !== 'all' ? 1 : 0) + (marketAlignedOnly ? 1 : 0)}
          extra={(
            <nav className="xs-family-chips" aria-label={lang === 'ar' ? 'تصنيفات سريعة' : 'Quick categories'}>
              <span className="xs-family-chips-label"><Users size={14} aria-hidden="true" /> {lang === 'ar' ? 'بيت العيلة:' : 'Family hub:'}</span>
              <button type="button" className={familyFilter === 'all' ? 'is-on' : ''} onClick={() => setFamilyFilter('all')} aria-pressed={familyFilter === 'all'}>
                {lang === 'ar' ? 'الكل' : 'All'}
              </button>
              {FAMILY_KINDS.map((k) => (
                <button key={k.id} type="button" className={familyFilter === k.id ? 'is-on' : ''} onClick={() => setFamilyFilter(k.id)} aria-pressed={familyFilter === k.id}>
                  {lang === 'ar' ? k.ar : k.en}
                </button>
              ))}
              <button
                type="button"
                className={marketAlignedOnly ? 'is-on' : ''}
                onClick={() => setMarketAlignedOnly((v) => !v)}
                aria-pressed={marketAlignedOnly}
                title={lang === 'ar' ? 'عرض الوحدات المتوافقة مع السعر المرجعي فقط' : 'Show only units aligned with market reference price'}
              >
                {lang === 'ar' ? 'أسعار متوافقة مع السوق' : 'Market-aligned prices'}
              </button>
            </nav>
          )}
        />


        {/* 🤖 AI Semantic Recognition Active Banner */}
        {parsedSemantic && parsedSemantic.tagsFound && parsedSemantic.tagsFound.length > 0 && (
          <div className="semantic-active-tags-banner" style={{
            background: 'linear-gradient(90deg, rgba(217, 119, 6, 0.12), rgba(2, 132, 199, 0.08))',
            border: '1px solid rgba(217, 119, 6, 0.3)',
            borderRadius: '12px',
            padding: '10px 16px',
            margin: '14px 0 18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--accent-gold)' }}>
                🎯 {lang === 'ar' ? 'المعايير المحددة لبحثك:' : 'Selected Search Criteria:'}
              </span>
              {parsedSemantic.tagsFound.map((tag, idx) => (
                <span key={idx} style={{
                  background: 'rgba(217, 119, 6, 0.2)',
                  color: 'var(--text-primary)',
                  padding: '3px 9px',
                  borderRadius: '16px',
                  fontSize: '0.78rem',
                  fontWeight: '600'
                }}>
                  {tag.label_ar}
                </span>
              ))}
            </div>
            <button
              type="button"
              onClick={handleResetFilters}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-secondary)',
                fontSize: '0.78rem',
                cursor: 'pointer',
                textDecoration: 'underline'
              }}
            >
              {lang === 'ar' ? 'إلغاء وتصفية الكل' : 'Clear Search'}
            </button>
          </div>
        )}

        {/* View Layout Container */}
        <div id="properties-catalog-anchor" style={{ scrollMarginTop: '110px' }} />
        {viewMode === 'split' ? (
          <div className="split-view-container">
            {/* Cards List Column */}
            <div className="split-cards-column">
              {boundsActive && (
                <div className="map-bounds-chip" role="status">
                  <span>{lang === 'ar' ? `${filteredProperties.length} وحدة في حدود الخريطة` : `${filteredProperties.length} in the map view`}</span>
                  <button type="button" onClick={() => setMapBounds(null)}>{lang === 'ar' ? 'اعرض الكل' : 'Show all'}</button>
                </div>
              )}
              {filteredProperties.length > 0 ? (
                <>
                  <div className="properties-grid-split">
                    {paginatedProperties.map((prop) => (
                      <div 
                        key={prop.id}
                        id={`prop-card-${prop.id}`}
                        onMouseEnter={() => {
                          setSelectedProperty(prop);
                          setHoveredPropertyId(prop.id);
                        }}
                        onMouseLeave={() => setHoveredPropertyId(null)}
                        className={`split-card-item ${selectedProperty?.id === prop.id || hoveredPropertyId === prop.id ? 'highlighted' : ''}`}
                      >
                        <PropertyCard
                          property={prop}
                          lang={lang}
                          currency={currency}
                          isFavorite={favorites.includes(prop.id)}
                          onToggleFavorite={onToggleFavorite}
                          isCompared={compareList.some(c => c.id === prop.id)}
                          onToggleCompare={onToggleCompare}
                          onQuickView={onQuickView}
                        />
                      </div>
                    ))}
                  </div>

                  <Pagination
                    currentPage={currentPage}
                    totalPages={totalPages}
                    totalItems={filteredProperties.length}
                    pageSize={PAGE_SIZE}
                    onPageChange={setCurrentPage}
                    isAr={lang === 'ar'}
                    scrollToId="properties-catalog-anchor"
                  />
                </>
              ) : (
                <ZeroResultsFallback
                  lang={lang}
                  onResetFilters={handleResetFilters}
                  suggestedProperties={visibleProperties}
                  favorites={favorites}
                  onToggleFavorite={onToggleFavorite}
                  compareList={compareList}
                  onToggleCompare={onToggleCompare}
                  onQuickView={onQuickView}
                  searchContext={filters}
                />
              )}
            </div>

            {/* Sticky Map Column */}
            <div className="split-map-column">
              <Suspense fallback={null}>
              <PropertyMapView
                properties={filteredProperties.length > 0 ? filteredProperties : visibleProperties}
                selectedProperty={selectedProperty}
                onSelectProperty={(prop) => {
                  setSelectedProperty(prop);
                  if (prop) {
                    const cardEl = document.getElementById(`prop-card-${prop.id}`);
                    if (cardEl) {
                      cardEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    }
                  }
                }}
                hoveredPropertyId={hoveredPropertyId}
                onHoverProperty={(id) => {
                  setHoveredPropertyId(id);
                  if (id) {
                    const cardEl = document.getElementById(`prop-card-${id}`);
                    if (cardEl) {
                      cardEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    }
                  }
                }}
                onFilterChange={handleFilterChange}
                currency={currency}
                lang={lang}
                centerArea={filters.area}
                viewBounds={boundsActive ? mapBounds : null}
                onBoundsChange={(b) => { setMapBounds(b); setCurrentPage(1); }}
              />
              </Suspense>
            </div>
          </div>
        ) : (
          /* Grid View Layout */
          <div className="grid-view-container">
            {filteredProperties.length > 0 ? (
              <>
                <div className="properties-grid-full">
                  {paginatedProperties.map((prop) => (
                    <PropertyCard
                      key={prop.id}
                      property={prop}
                      lang={lang}
                      currency={currency}
                      isFavorite={favorites.includes(prop.id)}
                      onToggleFavorite={onToggleFavorite}
                      isCompared={compareList.some(c => c.id === prop.id)}
                      onToggleCompare={onToggleCompare}
                      onQuickView={onQuickView}
                    />
                  ))}
                </div>

                <Pagination
                  currentPage={currentPage}
                  totalPages={totalPages}
                  totalItems={filteredProperties.length}
                  pageSize={PAGE_SIZE}
                  onPageChange={setCurrentPage}
                  isAr={lang === 'ar'}
                  scrollToId="properties-catalog-anchor"
                />
              </>
            ) : (
              <ZeroResultsFallback
                lang={lang}
                onResetFilters={handleResetFilters}
                suggestedProperties={visibleProperties}
                favorites={favorites}
                onToggleFavorite={onToggleFavorite}
                compareList={compareList}
                onToggleCompare={onToggleCompare}
                onQuickView={onQuickView}
                searchContext={filters}
              />
            )}
          </div>
        )}
      </div>
      <LandingLinks properties={properties} isAr={lang === 'ar'} />
    </div>
  );
}
