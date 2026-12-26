import { useState, useMemo, useEffect, useRef } from 'react';
import { 
  Zap, Sparkles, CheckCircle2, AlertCircle, MapPin,
  Building2, Building, Home, Store, Briefcase, Compass, Users, Coins, Flame,
  Repeat2, Send, Sprout, Factory
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { getAreas } from '../utils/areasData';
import { findArea, recordInArea, areaFromText, mainAreas, shortAreaName } from '../utils/areaLookup';
import { isValidPhoneNumber } from '../utils/securityShield';
import '../styles/expat-suite.css';
import OwnerMatchSearch from './demands/OwnerMatchSearch';
import { DEMAND_CATEGORIES, inDemandCategory } from './demands/demandCategories';
import { siteLink } from '../config/siteConfig';
import { contactProblem } from '../utils/contactValidation';
import { parseMoney } from '../utils/crmLeadViews';
import '../styles/demands-portal.css';
import { demandShareText } from '../utils/demandShareCard';
import { recordTimeLabel } from '../utils/relativeTime';
import ShareMenu from './common/ShareMenu';

export const DemandsPortal = ({
  lang,
  t,
  demands = [],
  ownerMatchesFound,
  setOwnerMatchesFound,
  navigateTo,
  setSellerAnswers,
  triggerToast,
  handleAddNewLead,
  onOpenAddDemand
}) => {
  const isAr = lang === 'ar';

  // Category & Area Filter States
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [activeAreaFilter, setActiveAreaFilter] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [isFilterActive, setIsFilterActive] = useState(false);

  // Refer Owner Modal State (Replaces primitive window.prompt)
  const [referringDemand, setReferringDemand] = useState(null);
  const [referralForm, setReferralForm] = useState({ name: '', phone: '', propertyNotes: '' });
  const [isSubmittingReferral, setIsSubmittingReferral] = useState(false);
  const isSubmittingRef = useRef(false);

  // Lock background scroll and listen for Escape key on referral modal
  useEffect(() => {
    if (!referringDemand) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKey = (e) => {
      if (e.key === 'Escape') setReferringDemand(null);
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [referringDemand]);

  const allPublished = useMemo(() => {
    const list = demands.filter(d => (d.status || 'published') === 'published');
    return list.sort((a, b) => {
      const timeA = new Date(a.approvedAt || a.createdAt || a.timestamp || 0).getTime();
      const timeB = new Date(b.approvedAt || b.createdAt || b.timestamp || 0).getTime();
      return timeB - timeA;
    });
  }, [demands]);

  // The CRM's live areas; they can arrive after the page opened
  const [areas, setAreas] = useState(() => getAreas().filter(a => a.id !== 'all'));
  useEffect(() => {
    const refresh = () => setAreas(getAreas().filter(a => a.id !== 'all'));
    window.addEventListener('oneline_areas_updated', refresh);
    return () => window.removeEventListener('oneline_areas_updated', refresh);
  }, []);

  // «عندك عقار للبيع؟»: nothing picked means any type / any area
  const [search, setSearch] = useState({ type: '', area: '', price: '' });
  // This page's own job is buyer requests; the owner-matching tool is a second, unrelated job
  // for a different visitor. Collapsed by default so it's one tap away instead of a full form
  // competing with the buyer's own "write your request" button for the very first thing seen.
  const [showOwnerSearch, setShowOwnerSearch] = useState(false);
  const [sortBy, setSortBy] = useState('newest');

  // Category pills: "all" plus every category with at least one live request (see filter below).
  const categoryPills = useMemo(() => {
    const all = { id: 'all', label_ar: 'كل الطلبات', label_en: 'All requests', count: allPublished.length };
    const rest = DEMAND_CATEGORIES.map((c) => ({ ...c, count: allPublished.filter(d => c.test(d.type)).length }));
    // Any category with zero live requests is dropped (except "all"): a visible 0-count pill
    // just invites a tap into an empty filtered list, so it does nothing to help a buyer.
    return [all, ...rest].filter((cat) => cat.id === 'all' || cat.count > 0);
  }, [allPublished]);

  const areaOptions = useMemo(() => {
    return mainAreas(areas)
      .map((a) => ({
        id: a.id,
        label: shortAreaName(a, areas, isAr) || (isAr ? (a.label_ar || a.name_ar) : (a.label_en || a.name_en)),
        count: allPublished.filter((d) => recordInArea(d, a.id, areas)).length
      }))
      .filter((a) => a.count > 0 || a.id === activeAreaFilter)
      .sort((a, b) => b.count - a.count);
  }, [areas, allPublished, activeAreaFilter, isAr]);

  // The pill row scrolls horizontally with no visible scrollbar; when it overflows, a faded
  // edge (CSS below) hints that more categories sit off-screen so they aren't silently missed.
  const pillsRef = useRef(null);
  const [pillsOverflow, setPillsOverflow] = useState(false);
  useEffect(() => {
    const el = pillsRef.current;
    if (!el) return undefined;
    const check = () => setPillsOverflow(el.scrollWidth > el.clientWidth + 2);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, [categoryPills]);
  const runOwnerSearch = () => {
    const asking = parseMoney(search.price);
    const matched = allPublished.filter((d) => {
      if (!inDemandCategory(d.type, search.type) || !recordInArea(d, search.area, areas)) return false;
      if (asking > 0) {
        const b = parseMoney(d.budget);
        if (b > 0 && (b < asking * 0.75 || b > asking * 1.35)) return false;
      }
      return true;
    });
    setOwnerMatchesFound(matched.length);
    setSelectedCategory(search.type || 'all');
    setActiveAreaFilter(search.area || 'all');
    setIsFilterActive(Boolean(search.type || search.area || asking > 0));
    requestAnimationFrame(() => document.getElementById('demand-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const showAll = () => {
    setSelectedCategory('all');
    setActiveAreaFilter('all');
    setPaymentFilter('all');
    setIsFilterActive(false);
    setOwnerMatchesFound(null);
    setSearch({ type: '', area: '', price: '' });
  };

  // Share one request on the platforms (components/common/ShareMenu): its own page /demands/<id>, whose
  // link preview says what is wanted, where and for how much (api/page-shell), and a short text for
  // WhatsApp / Telegram / X. Visitors it brings land on the request itself.
  const shareFor = (dem, areaName) => {
    const cat = DEMAND_CATEGORIES.find((c) => c.test(dem.type));
    const typeLabel = cat ? cat.single_ar : '';
    const url = siteLink(`/demands/${encodeURIComponent(dem.id)}`);
    const text = isAr
      ? demandShareText(dem, { areaName, typeLabel })
      : `Buyer request in Sohag on 1Line: ${dem.text_en || dem.text_ar}`;
    return { url, text, title: isAr ? 'طلب شراء على 1Line' : 'Buyer request on 1Line' };
  };

  // A shared link (/demands#demand-<id>) scrolls to that request and highlights it once
  const sharedHandled = useRef(false);
  useEffect(() => {
    if (sharedHandled.current || typeof window === 'undefined') return;
    // /demands/<id> (a shared link) or /demands#demand-<id> (older shares)
    const m = /^\/demands\/([^/?#]+)/.exec(window.location.pathname) || /^#demand-(.+)$/.exec(window.location.hash || '');
    if (!m) return;
    const el = document.getElementById(`demand-${decodeURIComponent(m[1])}`);
    if (!el) return;
    sharedHandled.current = true;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('is-shared-target');
    setTimeout(() => el.classList.remove('is-shared-target'), 3500);
  }, [allPublished]);

  // Filtered Demands to display in the grid
  const displayedDemands = useMemo(() => {
    const shown = allPublished.filter(d => {
      // Category filter (same groups as the pills and the owner search)
      if (!inDemandCategory(d.type, selectedCategory)) return false;
      // Area filter
      if (activeAreaFilter !== 'all') {
        // By the CRM's live areas: the id, or the area's name inside the request text
        const matchArea = recordInArea(d, activeAreaFilter, areas);
        if (!matchArea) return false;
      }
      if (paymentFilter !== 'all') {
        const isInst = /تقسيط|installment/i.test(String(d.paymentMethod || ''));
        if (paymentFilter === 'installments' && !isInst) return false;
        if (paymentFilter === 'cash' && isInst) return false;
      }
      const asking = parseMoney(search.price);
      if (isFilterActive && asking > 0) {
        const b = parseMoney(d.budget);
        if (b > 0 && (b < asking * 0.75 || b > asking * 1.35)) return false;
      }
      return true;
    });
    // allPublished is already newest first; «الميزانية الأعلى» reorders a copy by the stated budget
    return sortBy === 'budget' ? [...shown].sort((a, b) => parseMoney(b.budget) - parseMoney(a.budget)) : shown;
  }, [allPublished, selectedCategory, activeAreaFilter, paymentFilter, areas, sortBy, isFilterActive, search.price]);

  // Helper for crisp property type tag with clear icons and 100% contrast
  const getPropertyTypeBadge = (type) => {
    switch (type) {
      case 'apartment':
        return { label: isAr ? 'شقة سكنية' : 'Apartment', Icon: Building2 };
      case 'villa':
        return { label: isAr ? 'فيلا مستقلة' : 'Villa', Icon: Home };
      case 'retail':
      case 'commercial':
      case 'shop':
        return { label: isAr ? 'محل تجاري / مساحة ريتيل' : 'Commercial / Retail', Icon: Store };
      case 'office':
      case 'administrative':
      case 'clinic':
        return { label: isAr ? 'مكتب إداري / عيادة' : 'Office / Clinic', Icon: Briefcase };
      case 'land':
        return { label: isAr ? 'أرض فضاء / استثمارية' : 'Land / Investment', Icon: Compass };
      case 'building':
        return { label: isAr ? 'عمارة / برج سكني' : 'Entire Building', Icon: Building };
      case 'agri_land':
      case 'farm':
        return { label: isAr ? (type === 'farm' ? 'مزرعة / حديقة فاكهة' : 'أرض زراعية') : (type === 'farm' ? 'Farm' : 'Farmland'), Icon: Sprout };
      case 'factory':
      case 'warehouse':
      case 'industrial_land':
        return { label: isAr ? ({ factory: 'مصنع / ورشة', warehouse: 'مخزن / مستودع', industrial_land: 'أرض صناعية' })[type] : ({ factory: 'Factory', warehouse: 'Warehouse', industrial_land: 'Industrial land' })[type], Icon: Factory };
      default:
        return { label: isAr ? (t?.[type] || 'عقار متميز') : (type ? type.toUpperCase() : 'Property'), Icon: Zap };
    }
  };

  // Helper for clear urgency badges with high-contrast text and glowing dots
  const getUrgencyBadge = (urgency, paymentMethod) => {
    if (urgency === 'high') {
      const isCash = paymentMethod === 'cash';
      return {
        className: 'urgent-high',
        label: isAr ? (isCash ? 'عاجل (كاش)' : 'طلب عاجل') : (isCash ? 'Urgent (Cash)' : 'Urgent'),
        dotColor: 'var(--ui-danger)',
        accentColor: 'var(--ui-danger)',
        hasPulse: true
      };
    }
    if (urgency === 'medium') {
      return {
        className: 'urgent-medium',
        label: isAr ? 'طلب جاد ومؤكد' : 'Verified Demand',
        dotColor: 'var(--ui-warning)',
        accentColor: 'var(--ui-warning)',
        hasPulse: false
      };
    }
    return {
      className: 'urgent-low',
      label: isAr ? 'تخطيط استثماري' : 'Future Planning',
      dotColor: 'var(--ui-success)',
      accentColor: 'var(--ui-success)',
      hasPulse: false
    };
  };

  // Helper for robust location label: never show the raw stored id (e.g. "area_mv...") — fall
  // back to the live areas list, then to a generic label, same as the CRM's own area lookup.
  const getAreaName = (dem) => {
    if (isAr && dem.area_ar) return dem.area_ar;
    if (!isAr && dem.area_en) return dem.area_en;
    if (t?.[dem.area]) return t[dem.area];
    const areaObj = findArea(dem.area, areas);
    if (areaObj) return isAr ? (areaObj.label_ar || areaObj.name_ar) : (areaObj.label_en || areaObj.name_en);
    return isAr ? 'محافظة سوهاج' : 'Sohag';
  };

  // Helper for formatting budget neatly — same parser used to sort/rank demands by budget
  // elsewhere, so an Arabic-digit or "3 مليون"-style budget renders consistently everywhere.
  const formatBudget = (budget) => {
    const parsed = parseMoney(budget);
    return parsed > 0 ? parsed.toLocaleString('en-US') : budget;
  };

  // Handler for referral modal submission
  const handleReferralSubmit = async (e) => {
    e.preventDefault();
    if (isSubmittingRef.current || isSubmittingReferral) return;

    const trimmedName = referralForm.name.trim();
    const trimmedPhone = referralForm.phone.trim();

    const problem = contactProblem({ name: trimmedName, phone: trimmedPhone, arabicName: true }, isAr);
    if (problem) {
      triggerToast?.(problem, 'error');
      return;
    }

    if (!isValidPhoneNumber(trimmedPhone)) {
      triggerToast?.(isAr ? 'رقم الهاتف غير صالح، يرجى كتابة رقم هاتف مصري أو دولي صحيح' : 'Invalid phone number format', 'error');
      return;
    }

    if (!handleAddNewLead) {
      triggerToast?.(isAr ? 'حدث خطأ أثناء الإرسال، يرجى المحاولة ثانية' : 'Submission error, please try again', 'error');
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmittingReferral(true);
    try {
      await handleAddNewLead({
        name: trimmedName,
        phone: trimmedPhone,
        whatsapp: trimmedPhone,
        type: 'referral',
        propertyType: referringDemand?.type || '',
        area: referringDemand?.area || '',
        source: 'Demand Card Referral CTA',
        notes: `إحالة مالك لطلب مشتري (${referringDemand?.type} - ${referringDemand?.area_ar || referringDemand?.area}): ${referringDemand?.text_ar} | مواصفات الوحدة المرشحة: ${referralForm.propertyNotes || 'لم تُحدد'}`,
        details: {
          demandId: referringDemand?.id,
          demandText: referringDemand?.text_ar,
          propertyType: referringDemand?.type || '',
          area: referringDemand?.area || '',
          propertyNotes: referralForm.propertyNotes,
          // This contact is offering a unit against someone else's buyer demand, not buying one themselves —
          // the seller-side signal isSellerLead() checks, so the CRM shows owner/property fields, not buyer ones.
          sellerRole: 'owner'
        }
      });
      triggerToast?.(isAr ? 'شكراً لك! تم تسجيل ترشيحك وسيتواصل معك مستشار الصفقات لتأكيد المكافأة.' : 'Referral submitted! Our advisor will contact you.', 'success');
      setReferringDemand(null);
      setReferralForm({ name: '', phone: '', propertyNotes: '' });
    } catch (err) {
      console.error(err);
      triggerToast?.(isAr ? 'حدث خطأ أثناء الإرسال، يرجى المحاولة ثانية' : 'Submission error, please try again', 'error');
    } finally {
      setIsSubmittingReferral(false);
      isSubmittingRef.current = false;
    }
  };

  return (
    <div className="demands-page">
      {/* Primary Call To Action: the page's one job is getting a buyer to post their own request,
          so it leads as a standalone hero card (not a bare button lost among the demand cards). */}
      {onOpenAddDemand && (
        <div className="demands-hero-cta">
          <div className="demands-hero-cta__icon" aria-hidden="true">
            <Sparkles size={22} />
          </div>
          <div className="demands-hero-cta__copy">
            <strong>{isAr ? 'عايز تشتري عقار بمواصفات محددة؟' : 'Looking for a property with specific criteria?'}</strong>
            <span>{isAr ? 'سجّل طلبك في أقل من دقيقة (بدون إظهار اسمك أو رقمك)، واحنا نوصّلك بأقرب عقار يطابقه.' : 'Post your request in under a minute (anonymously) — we will match you the moment a fit appears.'}</span>
          </div>
          <button type="button" className="btn btn-primary demands-hero-cta__btn" onClick={onOpenAddDemand}>
            <Sparkles size={17} aria-hidden="true" />
            <span>{isAr ? 'اكتب طلبك مجاناً' : 'Post Your Request'}</span>
          </button>
        </div>
      )}

      {/* «عندك عقار للبيع؟»: matching published requests for an owner's property.
          Collapsed by default so it doesn't compete with the buyer's own CTA above. */}
      {showOwnerSearch ? (
        <OwnerMatchSearch
          isAr={isAr}
          areas={areas}
          search={search}
          onChange={(next) => { setSearch(next); setOwnerMatchesFound(null); }}
          result={ownerMatchesFound}
          onSearch={runOwnerSearch}
          onShowAll={showAll}
          onListProperty={() => {
            setSellerAnswers?.(prev => ({ ...prev, propertyType: search.type || 'apartment', area: search.area || '' }));
            navigateTo('valuation');
          }}
        />
      ) : (
        <button
          type="button"
          className="demands-owner-toggle"
          onClick={() => setShowOwnerSearch(true)}
        >
          <span>{isAr ? 'عندك عقار للبيع؟ شوف مين بيدوّر على زيه' : 'Have a property to sell? See who\'s looking for one'}</span>
          <span className="demands-owner-toggle__pill">
            {isAr ? 'ابحث عن مشترٍ' : 'Find buyers'} {isAr ? '←' : '→'}
          </span>
        </button>
      )}

      {/* 🏷️ Quick Category Navigation Pills with Live Counts */}
      <div
        id="demand-results"
        className={`demands-pills${pillsOverflow ? ' has-overflow' : ''}`}
        ref={pillsRef}
      >
        {categoryPills.map(cat => {
          const isActive = selectedCategory === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              className={`demands-pill${isActive ? ' is-on' : ''}`}
              onClick={() => {
                setSelectedCategory(cat.id);
                setIsFilterActive(cat.id !== 'all' || activeAreaFilter !== 'all');
                if (ownerMatchesFound !== null) setOwnerMatchesFound(null);
              }}
            >
              <span>{isAr ? cat.label_ar : cat.label_en}</span>
              <span className="demands-pill__count">{cat.count}</span>
            </button>
          );
        })}
      </div>

      {/* Unified Toolbar: Area filter + Sort */}
      <div className="demands-toolbar">
        <div className="demands-area-filter">
          <MapPin size={14} aria-hidden="true" />
          <select
            aria-label={isAr ? 'تصفية حسب المنطقة' : 'Filter by area'}
            value={activeAreaFilter}
            onChange={(e) => {
              const val = e.target.value;
              setActiveAreaFilter(val);
              setIsFilterActive(val !== 'all' || selectedCategory !== 'all');
              if (ownerMatchesFound !== null) setOwnerMatchesFound(null);
            }}
          >
            <option value="all">{isAr ? 'كل المناطق' : 'All areas'}</option>
            {areaOptions.map((a) => (
              <option key={a.id} value={a.id}>{a.label} ({a.count})</option>
            ))}
          </select>
        </div>

        <div className="demands-sort" role="group" aria-label={isAr ? 'طريقة الدفع' : 'Payment method'}>
          <span>{isAr ? 'الدفع:' : 'Pay:'}</span>
          <button type="button" className={paymentFilter === 'all' ? 'is-on' : ''} aria-pressed={paymentFilter === 'all'} onClick={() => { setPaymentFilter('all'); setIsFilterActive(activeAreaFilter !== 'all' || selectedCategory !== 'all'); }}>{isAr ? 'الكل' : 'All'}</button>
          <button type="button" className={paymentFilter === 'cash' ? 'is-on' : ''} aria-pressed={paymentFilter === 'cash'} onClick={() => { setPaymentFilter('cash'); setIsFilterActive(true); }}>{isAr ? 'كاش' : 'Cash'}</button>
          <button type="button" className={paymentFilter === 'installments' ? 'is-on' : ''} aria-pressed={paymentFilter === 'installments'} onClick={() => { setPaymentFilter('installments'); setIsFilterActive(true); }}>{isAr ? 'تقسيط' : 'Installments'}</button>
        </div>

        <div className="demands-sort" role="group" aria-label={isAr ? 'ترتيب الطلبات' : 'Sort requests'}>
          <span>{isAr ? 'رتّب:' : 'Sort:'}</span>
          <button type="button" className={sortBy === 'newest' ? 'is-on' : ''} aria-pressed={sortBy === 'newest'} onClick={() => setSortBy('newest')}>{isAr ? 'الأحدث' : 'Newest'}</button>
          <button type="button" className={sortBy === 'budget' ? 'is-on' : ''} aria-pressed={sortBy === 'budget'} onClick={() => setSortBy('budget')}>{isAr ? 'الميزانية الأعلى' : 'Highest budget'}</button>
        </div>
      </div>

      {/* Active Filter Notice */}
      {isFilterActive && (
        <div className="demands-filter-note">
          <span>
            🔍 {isAr ? `نتائج التصفية الحالية: يعرض ${displayedDemands.length} طلب مطابق` : `Active filter: showing ${displayedDemands.length} matching requests`}
          </span>
          <button
            type="button"
            onClick={() => {
              setSelectedCategory('all');
              setActiveAreaFilter('all');
              setIsFilterActive(false);
              setOwnerMatchesFound(null);
            }}
          >
            ✕ {isAr ? 'إلغاء التصفية وعرض الكل' : 'Clear filter'}
          </button>
        </div>
      )}

      {/* Demands List Grid */}
      {displayedDemands.length === 0 ? (
        <div className="demands-empty">
          <AlertCircle size={36} aria-hidden="true" />
          <h4>
            {allPublished.length === 0
              ? (isAr ? 'مفيش طلبات منشورة دلوقتي' : 'No published requests right now')
              : (isAr ? 'مفيش طلبات بالاختيار ده دلوقتي' : 'No demands match this filter')}
          </h4>
          <p>
            {allPublished.length === 0
              ? (isAr ? 'لو بتدوّر على عقار اكتب طلبك مجاناً، ولو عندك عقار للبيع سجّله ونبلّغك أول ما يظهر مشتري.' : 'Post your request, or list your property and we will tell you when a buyer shows up.')
              : (isAr ? 'شوف كل الطلبات، أو لو بتدوّر على عقار اكتب طلبك مجاناً.' : 'Clear filter to see all demands or submit your request.')}
          </p>
          {allPublished.length > 0 && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                setSelectedCategory('all');
                setActiveAreaFilter('all');
                setIsFilterActive(false);
              }}
            >
              {isAr ? 'كل الطلبات' : 'All requests'}
            </button>
          )}
        </div>
      ) : (
        <div className="demands-grid">
          {displayedDemands.map((dem) => {
            const typeBadge = getPropertyTypeBadge(dem.type);
            const urgencyBadge = getUrgencyBadge(dem.urgency, dem.paymentMethod);
            const areaName = getAreaName(dem);
            const formattedBudget = formatBudget(dem.budget);
            const timeLabel = recordTimeLabel(dem, isAr);
            const payLabel = dem.paymentMethod === 'cash'
              ? (isAr ? 'كاش' : 'Cash')
              : dem.paymentMethod === 'installment' || dem.paymentMethod === 'installments'
                ? (isAr ? 'تقسيط' : 'Installments')
                : '';
            const TypeIcon = typeBadge.Icon;

            return (
              <div key={dem.id} id={`demand-${dem.id}`} className="demand-card">
                {/* Dynamic Urgency Top Accent Bar */}
                <div 
                  className="demand-card-accent-bar" 
                  style={{ 
                    background: `linear-gradient(90deg, ${urgencyBadge.accentColor} 0%, transparent 100%)` 
                  }} 
                />

                {/* Card Header: Property Type Tag + Urgency Pill + Compact Share Icon */}
                <div className="demand-card-header">
                  <span className="demand-type-tag">
                    <TypeIcon size={14} className="demand-icon demand-icon--gold" />
                    <span>{typeBadge.label}</span>
                  </span>

                  <div className="demand-card-header-end">
                    {dem.isDemo ? (
                      <span className="demand-urgency-pill urgent-medium demand-urgency-pill--benchmark">
                        <Sparkles size={12} className="demand-icon demand-icon--amber" />
                        <span>{isAr ? 'طلب استرشادي معتمد' : 'Verified Benchmark'}</span>
                      </span>
                    ) : (
                      <span className={`demand-urgency-pill ${urgencyBadge.className}`}>
                        {urgencyBadge.hasPulse ? (
                          <span 
                            className="demand-pulse-dot" 
                            style={{ background: urgencyBadge.dotColor }} 
                          />
                        ) : (
                          <Flame size={12} style={{ color: urgencyBadge.accentColor, flexShrink: 0 }} />
                        )}
                        <span>{urgencyBadge.label}</span>
                      </span>
                    )}
                    <ShareMenu {...shareFor(dem, areaName)} isAr={isAr} className="demand-share is-compact" />
                  </div>
                </div>

                {/* Card Body: Demand Text in a stylized box */}
                <div className="demand-description-box">
                  <p className="demand-description-text">
                    {isAr ? dem.text_ar : dem.text_en}
                  </p>
                </div>

                {/* Specs & Meta Bar: Area + Freshness + Budget */}
                <div>
                  <div className="demand-meta-specs-bar">
                    <div className="demand-meta-spec-item" title={isAr ? 'منطقة الطلب' : 'Location'}>
                      <MapPin size={15} className="demand-icon demand-icon--sky" />
                      <span className="demand-area-name">{areaName}</span>
                      {timeLabel && <span className="demand-time-sep">· {timeLabel}</span>}
                    </div>

                    <div className="demand-budget-badge" title={isAr ? 'الميزانية المرصودة' : 'Allocated Budget'}>
                      <Coins size={14} className="demand-icon" />
                      <span>{formattedBudget} {isAr ? 'ج.م' : 'EGP'}{payLabel ? ` · ${payLabel}` : ''}</span>
                    </div>

                  </div>

                  {/* Interactive Action Buttons (clean 2-button row) */}
                  <div className="demand-action-buttons">
                    <button 
                      className="btn-match-property-modern"
                      onClick={() => {
                        setSellerAnswers(prev => ({
                          ...prev,
                          propertyType: dem.type === 'commercial' ? 'retail' : dem.type,
                          area: dem.area || areaFromText(dem.area_ar, areas),
                          demandId: dem.id,
                          matchedDemandText: dem.text_ar
                        }));
                        navigateTo('valuation');
                        triggerToast?.(isAr ? 'تم اختيار مواصفات الطلب! أكمل عقارك للمطابقة الفورية.' : 'Demand selected! Fill property specs.');
                      }}
                    >
                      <CheckCircle2 size={16} />
                      <span>{isAr ? 'عقاري يطابق هذا الطلب' : 'Match My Property'}</span>
                    </button>

                    <button 
                      className="btn-refer-owner-modern"
                      onClick={() => setReferringDemand(dem)}
                      title={isAr ? 'أعرف مالكاً لديه عقار مطابق وأود ترشيحه' : 'Refer an owner'}
                    >
                      <Users size={15} />
                      <span>{isAr ? 'أعرف مالكاً' : 'Refer Owner'}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* A second, lighter nudge after scrolling the list */}
      {onOpenAddDemand && allPublished.length > 0 && (
        <button type="button" className="demands-bottom-cta" onClick={onOpenAddDemand}>
          <Sparkles size={16} aria-hidden="true" />
          <span>{isAr ? 'لسه ملقيتش اللي بتدور عليه؟ اكتب طلبك دلوقتي وإحنا نوصّلك باللي يطابقه' : "Haven't found it yet? Post your request now"}</span>
        </button>
      )}

      {/* 🔁 Trade-in entry: owners who want to swap rather than sell (below the requests, which are the page) */}
      <div className="demands-other-feature-divider" role="separator" aria-hidden="true" />
      <Link to="/trade-in" className="xs-trade-banner">
        <span className="xs-trade-banner-icon"><Repeat2 size={22} aria-hidden="true" /></span>
        <span className="xs-trade-banner-text">
          <strong>{isAr ? 'مش عايز تبيع؟ بدّل عقارك' : 'Rather swap than sell?'}</strong>
          <small>{isAr ? 'شقتك بفيلا، أرضك بعمارة للعيلة — نطابقك مع عروض بدل حقيقية بفرق كاش أو رأس برأس.' : 'Your apartment for a villa, land for a family building — matched with real swap offers.'}</small>
        </span>
        <span className="xs-trade-banner-cta">{isAr ? 'ابدأ البدل ←' : 'Start →'}</span>
      </Link>

      {/* 🤝 Professional Refer Owner Modal (Replaces amateur window.prompt) */}
      {referringDemand && (
        <div 
          className="track-modal-backdrop demands-refer-backdrop" 
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setReferringDemand(null);
          }} 
          role="dialog"
          aria-modal="true"
        >
          <div className="track-modal-card demands-refer">
            <div className="track-modal-header demands-refer__head">
              <div className="demands-refer__title">
                <Users size={20} aria-hidden="true" />
                <h3>
                  {isAr ? 'ترشيح مالك عقار مطابق' : 'Refer a Matching Property Owner'}
                </h3>
              </div>
              <button 
                type="button" 
                onClick={() => setReferringDemand(null)}
                className="demands-refer__close"
                aria-label={isAr ? 'إغلاق' : 'Close'}
              >
                ✕
              </button>
            </div>

            <div className="demands-refer__target">
              <span>
                📌 {isAr ? 'الطلب المراد ترشيح عقار له:' : 'Target Demand:'}
              </span>
              {isAr ? referringDemand.text_ar : referringDemand.text_en}
            </div>

            <form onSubmit={handleReferralSubmit}>
              <div className="demands-refer__field">
                <label>
                  {isAr ? 'اسمك الكريم (المُوصي / الوسيط) *' : 'Your Name *'}
                </label>
                <div className="demands-refer__input-wrap">
                  <input
                    type="text"
                    required
                    placeholder={isAr ? 'مثال: أسامة محمود' : 'Your Name'}
                    className="form-input"
                    value={referralForm.name}
                    onChange={(e) => setReferralForm({ ...referralForm, name: e.target.value })}
                  />
                </div>
              </div>

              <div className="demands-refer__field">
                <label>
                  {isAr ? 'رقم هاتفك للتواصل ومكافأة الإحالة *' : 'Your Phone Number *'}
                </label>
                <input
                  type="tel"
                  required
                  placeholder={isAr ? '010 1234 5678 أو مع كود الدولة' : 'Phone Number'}
                  className={`form-input demands-refer__phone${isAr ? ' is-rtl' : ''}`}
                  value={referralForm.phone}
                  onChange={(e) => setReferralForm({ ...referralForm, phone: e.target.value })}
                />
              </div>

              <div className="demands-refer__field is-last">
                <label>
                  {isAr ? 'مواصفات العقار وبيانات المالك المقترح (اختياري)' : 'Property Details & Owner Info (Optional)'}
                </label>
                <textarea
                  rows="3"
                  placeholder={isAr ? 'مثال: العقار شقة 150م بنفس الشارع، المالك أ/ أحمد ورقم هاتفه 010...' : 'Details about the suggested unit...'}
                  className="form-input"
                  value={referralForm.propertyNotes}
                  onChange={(e) => setReferralForm({ ...referralForm, propertyNotes: e.target.value })}
                />
              </div>

              <div className="demands-refer__actions">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setReferringDemand(null)}
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={isSubmittingReferral}
                >
                  <Send size={15} />
                  <span>{isSubmittingReferral ? (isAr ? 'جارٍ الإرسال…' : 'Sending…') : (isAr ? 'إرسال الترشيح وتأكيد المكافأة' : 'Submit Referral')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default DemandsPortal;
