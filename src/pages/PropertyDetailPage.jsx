import { useState, useMemo, useEffect, useRef } from 'react';
import { isAgricultural, isIndustrial, isLandType } from '../utils/propertyKinds';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { MapPin, Sparkles, CheckCircle2, Clock3, ShieldQuestion, Layers, Calendar, Phone, MessageSquare, ShieldCheck, TrendingUp, TrendingDown, Navigation, ArrowRight, ArrowLeft, Building2, Video, Zap, Droplets, Copy, Sun, Moon, Scale, Flame, Maximize2, BedDouble, Bath, Tag } from 'lucide-react';
import { keyFacts } from '../utils/keyFacts';
import { incrementPropertyView, getPropertyViews } from '../utils/visitorTracker';
import { track } from '../utils/analytics';
import usePropertyEngagement from '../hooks/usePropertyEngagement';
import PropertyGallery from '../components/properties/PropertyGallery';
import { listingBadges } from '../utils/listingBadges';
import '../styles/listing-badges.css';
import PropertyCard from '../components/properties/PropertyCard';
import LegalAuditCard from '../components/properties/LegalAuditCard';
import WhatsAppAutomationBar from '../components/properties/WhatsAppAutomationBar';
import DepositModal from '../components/properties/DepositModal';
import OfferCountdown from '../components/properties/OfferCountdown';
import DayChips from '../components/common/DayChips';
import { getActiveOffer } from '../utils/propertyOffers';
import NotFoundPage from './NotFoundPage';
import PriceBenchmarkIndicator from '../components/properties/PriceBenchmarkIndicator';
import NearbyAmenities from '../components/properties/NearbyAmenities';
import { getWhatsAppUrl, getPhoneCallUrl } from '../utils/founderCmsData';
import { prepareWhatsAppUrl } from '../utils/contactIntent';

import HistoricalPriceChart from '../components/properties/HistoricalPriceChart';
import SocialStoryCardModal from '../components/properties/SocialStoryCardModal';
import { updatePageSeo, buildPropertySchema, buildBreadcrumbSchema, injectJsonLdSchema } from '../utils/seoHelper';
import { listingSeoTitle } from '../utils/seoShell';
import { checkFormSpamProtection } from '../utils/securityShield';
import { formatCurrencyPrice, getPriceBenchmark, isMultiUnitOrBuilding } from '../utils/currencyAndBenchmark';
import { evaluateListingPricing } from '../utils/pricingEvaluation';
import BookingConfirmationModal from '../components/common/BookingConfirmationModal';
import SubmitOfferModal from '../components/properties/SubmitOfferModal';
import { saveLead } from '../firebaseLazy';
import { useClientAuth } from '../context/ClientAuthContext';
import { useUIModal } from '../context/UIModalContext';

import { getFamilyInfo } from '../utils/propertyInsights';

import '../styles/expat-suite.css';
import '../styles/property-detail-polish.css';
import PropertyOverviewTab from '../components/properties/detail/PropertyOverviewTab';
import { paymentTerms, hasInstallmentPlan, planSummary } from '../utils/paymentTerms';
import { similarListings } from '../utils/similarListings';
import { CONTACT, OFFICE_HOURS, VIEWING_SLOTS } from '../config/siteConfig';
import { nameProblem, phoneProblem, normalizeBookingPhone } from '../utils/contactValidation';
import { blockedByApproval } from '../utils/publishApproval';
import { reportLinkOpen } from '../utils/linkOpen';
import { unitDisplayCode } from '../utils/propertyCode';
import './PropertyDetailPage.app.css';

const FACT_ICONS = { size: Maximize2, rooms: BedDouble, baths: Bath, floor: Layers, finishing: Sparkles, handover: Clock3 };

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// Office hours from siteConfig OFFICE_HOURS (Cairo time)
const isOfficeOpenNow = () => {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', weekday: 'short', hour: 'numeric', hourCycle: 'h23' }).formatToParts(new Date());
    const day = parts.find((p) => p.type === 'weekday')?.value;
    const hour = Number(parts.find((p) => p.type === 'hour')?.value);
    return !OFFICE_HOURS.closedDays.includes(day) && hour >= OFFICE_HOURS.open && hour < OFFICE_HOURS.close;
  } catch {
    return false;
  }
};

export default function PropertyDetailPage({
  lang,
  currency = 'EGP',
  properties,
  favorites,
  onToggleFavorite,
  onQuickView,
  triggerToast,
  onAddNewLead
}) {
  const { id } = useParams();
  const { openRemoteInspection } = useUIModal();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'legal' | 'valuation'
  const [depositModalOpen, setDepositModalOpen] = useState(false);
  const [showOfferModal, setShowOfferModal] = useState(false);
  const [storyModalOpen, setStoryModalOpen] = useState(false);
  const [bookingConfirmationOpen, setBookingConfirmationOpen] = useState(false);
  const [confirmedBookingData, setConfirmedBookingData] = useState(null);
  // Real counter only (no invented baseline)
  const [, setViewsCount] = useState(() => (id ? getPropertyViews(id) || 0 : 0));

  // Deleted / hidden / draft listings are not public, even by direct link
  const isPublicListing = (p) => p && !p.isDeleted && !['trash', 'hidden', 'draft'].includes(p.status) && !blockedByApproval(p);

  // Find Property
  const property = useMemo(() => {
    const found = properties.find(p => p.id === id) || null;
    return isPublicListing(found) ? found : null;
  }, [properties, id]);

  // Same kind of unit at a comparable price, the same area first (src/utils/similarListings.js)
  const similarProperties = useMemo(() => similarListings(property, properties), [properties, property]);

  const isAr = lang === 'ar';

  // Opened from a link the team sent (?lc=<client id>): tell the team once, and drop the tag from the address
  useEffect(() => { if (id) reportLinkOpen(id); }, [id]);

  // 🌐 Inject Google Schema.org & Dynamic OpenGraph Meta Tags
  useEffect(() => {
    if (property) {
      const propTitle = isAr ? property.title_ar : property.title_en;
      const propDesc = isAr ? property.description_ar : property.description_en;
      const schema = buildPropertySchema(property, lang);
      const breadcrumbSchema = buildBreadcrumbSchema([
        { name: isAr ? 'الرئيسية' : 'Home', url: '/' },
        { name: isAr ? 'العقارات' : 'Properties', url: '/properties' },
        { name: propTitle || property.id, url: `/properties/${property.id}` }
      ]);

      updatePageSeo({
        title: isAr ? listingSeoTitle(property) : propTitle,
        description: propDesc,
        image: property.image || (property.images && property.images[0]),
        url: `/properties/${property.id}`,
        type: 'article',
        price: property.price,
        schemaId: 'property-jsonld-schema',
        schema: schema
      });
      if (breadcrumbSchema) {
        injectJsonLdSchema('breadcrumb-schema', breadcrumbSchema);
      }
    }
  }, [property, lang, isAr]);

  // Track Property View in Visitor Intelligence (scheduled asynchronously to avoid cascading renders)
  useEffect(() => {
    if (property?.id) {
      const updated = incrementPropertyView(property.id, property);
      if (updated) {
        requestAnimationFrame(() => {
          setViewsCount(updated);
        });
      }
    }
  }, [property?.id, property]);

  // Reading time / scroll depth for the visitor analytics
  usePropertyEngagement(property);

  const { clientUser, isClientAuthenticated, requireClientAuth, activateClientDirectly } = useClientAuth();
  // requireClientAuth stores the action closure itself and replays the very same one once sign-up
  // finishes (ClientAuthContext.jsx: `pendingAction`), not a fresh one from a later render — so a
  // callback that reads `clientUser` directly still sees the null it closed over before sign-up, even
  // though the account exists by the time it finally runs. A ref always holds the latest value, no
  // matter which render's closure reads it.
  const clientUserRef = useRef(clientUser);
  useEffect(() => { clientUserRef.current = clientUser; }, [clientUser]);
  // A booking screen is the one place a brand-new visitor's name and number are already typed in —
  // turn that straight into the same one-click account every other gate on the site offers, instead
  // of asking for it again later. Best-effort: a booking must still go through even if this fails.
  const activateAccountIfMissing = async (name, localPhone) => {
    if (clientUserRef.current || typeof activateClientDirectly !== 'function') return;
    try {
      await activateClientDirectly({ name, whatsapp: localPhone, country: '+20' }, { silentToast: true });
    } catch (err) {
      console.warn('Booking: silent account activation skipped', err?.message || err);
    }
  };

  // Booking Form State - auto-populated for verified clients
  const [bookingForm, setBookingForm] = useState({
    name: clientUser?.name || '',
    phone: clientUser?.whatsapp || clientUser?.phone || '',
    tourType: 'field', // 'field' | 'video'
    date: '',
    slot: 'evening',
    notes: ''
  });
  const [bookingSubmitted, setBookingSubmitted] = useState(false);
  const [isBookingSubmitting, setIsBookingSubmitting] = useState(false);
  const [hpField, setHpField] = useState('');
  const [phoneError, setPhoneError] = useState('');
  // The viewing form opens on demand so the sidebar leads with two clear actions
  const [showBookingForm, setShowBookingForm] = useState(false);
  // The price card's primary CTA ("احجز معاينة") is this same inline form, not the deposit/reservation
  // modal — a visitor isn't asked to commit to a unit before ever seeing it. It lives further down the
  // sidebar, so opening it also scrolls it into view regardless of which copy of the price card was tapped.
  const openBookingFlow = () => {
    setShowBookingForm(true);
    requestAnimationFrame(() => {
      document.getElementById('pd-booking-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };
  // Wide screens: once the full price card scrolls away, a short one (price + two actions) is pinned
  // beside the content until the sidebar ends, so the price is always in view but never twice.
  // Pinned with JS: the site-wide overflow-x on html/body stops CSS sticky from working.
  const sidePriceRef = useRef(null);
  const sidebarRef = useRef(null);
  const miniRef = useRef(null);
  const [miniPin, setMiniPin] = useState(null);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const price = sidePriceRef.current;
      const col = sidebarRef.current;
      if (!price || !col || window.innerWidth <= 1024) { setMiniPin(null); return; }
      const top = 88;
      const miniH = miniRef.current?.offsetHeight || 140;
      const colBox = col.getBoundingClientRect();
      // Until the two-column area ends (the similar listings and footer come after it)
      const gridBottom = col.parentElement.getBoundingClientRect().bottom;
      const show = price.getBoundingClientRect().bottom < top && gridBottom > top + miniH;
      setMiniPin((prev) => {
        if (!show) return null;
        if (prev && prev.left === colBox.left && prev.width === colBox.width) return prev;
        return { left: colBox.left, width: colBox.width };
      });
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    update();
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [property?.id]);

  // Phones: the action buttons (احجز معاينة / استفسر واتساب / اتصل بنا) only exist on the price
  // card and the sticky bar — the card's own copy is CSS-hidden below 640px (property-detail-polish.css),
  // on purpose, so the two don't double up. The sticky bar used to make up for that unconditionally;
  // showing it only after scrolling PAST the card (not also before reaching it) left a dead zone the
  // full height of the card — exactly where the price first shows and interest peaks — with no
  // contact button visible at all. It now shows whenever the card isn't the one on screen, in either
  // direction, and steps aside only while the booking form (the same "احجز معاينة" action) is open.
  const inlinePriceRef = useRef(null);
  const [inlinePriceOnScreen, setInlinePriceOnScreen] = useState(false);
  useEffect(() => {
    const el = inlinePriceRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => setInlinePriceOnScreen(entry.isIntersecting), { threshold: 0 });
    observer.observe(el);
    return () => observer.disconnect();
  }, [property?.id]);
  const showMobileStickyBar = !inlinePriceOnScreen && !showBookingForm;

  // Prefill the booking form when the client signs in (adjusted during render, not in an effect)
  const [prefilledFor, setPrefilledFor] = useState(clientUser);
  if (prefilledFor !== clientUser) {
    setPrefilledFor(clientUser);
    if (clientUser) {
      setBookingForm((prev) => ({
        ...prev,
        name: prev.name || clientUser.name || '',
        phone: prev.phone || clientUser.whatsapp || clientUser.phone || ''
      }));
    }
  }

  if (!property) {
    return <NotFoundPage lang={lang} variant="property" />;
  }

  const detailBadges = listingBadges(property, isAr);
  const ReviewIcon = { verified: ShieldCheck, in_review: Clock3, not_reviewed: ShieldQuestion }[detailBadges.review?.key] || ShieldCheck;

  const title = isAr ? property.title_ar : property.title_en;
  const location = isAr ? property.locationName_ar : property.locationName_en;
  const description = isAr ? property.description_ar : property.description_en;
  const features = isAr ? property.features_ar : property.features_en;
  const priceData = formatCurrencyPrice(property.price, currency, lang);
  // Running limited-time offer (CRM → العقارات → العرض); samples never carry one
  const offer = property.isDemo ? null : getActiveOffer(property);
  const offerPriceData = offer ? formatCurrencyPrice(offer.price, currency, lang) : null;
  const offerEndDay = offer ? new Date(offer.endsAt).toLocaleDateString(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) : '';
  const offerTerms = offer ? (isAr ? offer.terms_ar : (offer.terms_en || offer.terms_ar)) : '';
  // The offer-specific message only for the dedicated "احجز بسعر العرض" button — a plain "استفسر
  // واتساب" tap must not be put in the client's mouth as "I want the cash discount" just because the
  // unit happens to carry one.
  const waTextFor = (viaOffer) => (viaOffer && offer
    ? `مرحباً 1Line، أريد الاستفادة من عرض الكاش على كود العقار: ${unitDisplayCode(property)} (${title}) بسعر ${offer.price.toLocaleString('en-US')} ج.م`
    : `مرحباً 1Line، أريد الاستفسار عن كود العقار: ${unitDisplayCode(property)} (${title})`);
  // A signed-in client goes straight to WhatsApp/the call, like before this unit had a gate at all.
  // A visitor with no account is asked to activate one first (the site's existing one-click
  // sign-up — name + WhatsApp, already used to gate favourites/compare/downloads) and lands on
  // WhatsApp/the call right after.
  // A WhatsApp tap is not a sent message: the chat window opening gets recorded as a silent
  // "contact_intents" row the instant it opens (src/utils/contactIntent.js, which wraps
  // window.open), same as every other WhatsApp button on the site. A confirmed lead is only made
  // once staff see the reply actually land on WhatsApp and link that row from the Inbox — so a
  // click alone (or a chat never sent) never raises the loud "new request" notification.
  const logUnitContact = (channel, { viaOffer = false } = {}) => {
    // "call" used to create a loud CRM lead the instant the button was tapped, before any call
    // actually happened — the same false-notification bug the WhatsApp channel had until it was
    // fixed. Kept out here too, for parity; the tap itself is still measured (see openCallGate's
    // own track() call), just without raising a fake "new request" for staff.
    if (channel === 'whatsapp' || channel === 'call') return;
    const liveClientUser = clientUserRef.current;
    if (typeof onAddNewLead !== 'function' || !liveClientUser) return;
    const offerNote = viaOffer && offer ? ` وده عن طريق عرض الكاش المحدود (−${offer.pct}% بسعر ${offer.price.toLocaleString('en-US')} ج.م).` : '';
    onAddNewLead({
      name: liveClientUser.name || '',
      phone: liveClientUser.whatsapp || liveClientUser.phone || '',
      whatsapp: liveClientUser.whatsapp || liveClientUser.phone || '',
      propertyId: property.id,
      propertyTitle: title,
      propertyPrice: property.price,
      area: property.areaKey || '',
      propertyType: property.type || 'residential',
      type: 'inquiry',
      // Never auto-set: temperature is for a person to judge, same as every other lead (see
      // PropertiesContext.jsx) — the offer tag and the note below carry this signal instead.
      tags: viaOffer ? ['عرض كاش محدود'] : [],
      source: viaOffer
        ? 'حجز بسعر عرض كاش محدود (صفحة العقار)'
        : (channel === 'whatsapp' ? 'استفسار واتساب عن وحدة (صفحة العقار)' : 'استفسار مكالمة عن وحدة (صفحة العقار)'),
      notes: `مهتم بالوحدة: ${title} (كود ${unitDisplayCode(property)}) وفتح ${channel === 'whatsapp' ? 'واتساب' : 'مكالمة'} من صفحة العقار.${offerNote}`,
      createdAt: new Date().toISOString()
    }).catch(() => {});
  };
  const openWhatsAppGate = (opts = {}) => {
    // Open the chat tab now, in this click — a visitor who isn't signed in yet gets the sign-up
    // gate first, and opening a new tab only once that (and its own WhatsApp round-trip) finishes
    // is no longer a click browsers treat as a real gesture, so it gets silently popup-blocked.
    // Navigating this already-open tab's location later isn't a new popup, so it always goes through.
    const tab = window.open('', '_blank');
    requireClientAuth(() => {
      logUnitContact('whatsapp', opts);
      const url = getWhatsAppUrl(waTextFor(opts.viaOffer));
      if (tab && !tab.closed) {
        // Navigating this tab bypasses window.open, so contactIntent.js's wrapper (which tags the
        // message with a reference and records the silent "contact_intents" row) never sees this
        // URL — do the same tagging/recording ourselves before navigating. The analytics wrapper misses it
        // too: the tap is counted here (the branch below is counted by the wrapper).
        track('contact_click', { channel: 'whatsapp', propertyId: property.id, placement: opts.viaOffer ? 'property_offer' : 'property_detail' });
        tab.location = prepareWhatsAppUrl(url);
      } else {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    }, 'contact', title);
  };
  const openCallGate = () => requireClientAuth(() => {
    logUnitContact('call');
    // This is a <button>, not an <a href="tel:">, so the site's generic click-based analytics
    // (src/utils/analytics.js onClick) never sees it — track the tap explicitly instead, same
    // "contact_click" event WhatsApp buttons get automatically.
    track('contact_click', { channel: 'phone', propertyId: property.id, placement: 'property_detail' });
    window.location.href = getPhoneCallUrl();
  }, 'contact', title);
  const facts = keyFacts(property, isAr);
  const familyInfo = getFamilyInfo(property);
  // Licence line only from the reviewed legal record (CRM → الموقف القانوني)
  const licenseText = property.legalStatus
    ? (isAr ? property.legalStatus.licenseStatus_ar : (property.legalStatus.licenseStatus_en || property.legalStatus.licenseStatus_ar)) || ''
    : '';
  const officeOpen = isOfficeOpenNow();
  const util = property.utilities || {};
  const utilityItems = [
    { key: 'electricity', Icon: Zap, label: isAr ? 'الكهرباء' : 'Electricity', value: util.electricity_ar },
    { key: 'water', Icon: Droplets, label: isAr ? 'المياه' : 'Water', value: util.water_ar },
    { key: 'gas', Icon: Flame, label: isAr ? 'الغاز' : 'Gas', value: util.gas_ar },
    // Elevator and parking show with the building facts in the specs card
  ].filter((u) => String(u.value || '').trim() !== '');
  const benchmark = getPriceBenchmark(property, lang);
  const pricing = evaluateListingPricing(property, { lang, allListings: properties });
  // The plan from CRM → طريقة السداد, shown under the price; cash listings show nothing extra
  // A plan (installments / resale with installments left) leads with what is paid now, then the
  // installments, then the total; a cash listing shows its price
  const terms = paymentTerms(property);
  const fmtMoney = (n) => { const d = formatCurrencyPrice(n, currency, lang); return `${d.primary} ${d.symbol}`; };
  const plan = planSummary(terms, fmtMoney, isAr);
  const headPrice = plan
    ? formatCurrencyPrice(plan.now ? plan.now.amount : terms.amount, currency, lang)
    : priceData;
  const payChip = !plan ? (isAr ? 'كاش' : 'Cash')
    : plan.resale ? (isAr ? 'إعادة بيع بالتقسيط' : 'Resale, installments left')
    : terms.cashPrice ? (isAr ? 'كاش أو تقسيط' : 'Cash or installments') : (isAr ? 'تقسيط' : 'Installments');

  // Sector separation
  const isMultiUnit = isMultiUnitOrBuilding(property);
  const isAgri = !isMultiUnit && isAgricultural(property);
  const isIndustry = !isMultiUnit && isIndustrial(property);
  const isLand = !isMultiUnit && (isLandType(property.type) || (!isIndustry && title && title.includes('أرض')));
  const isCommercial = !isMultiUnit && !isLand && !isIndustry && !isAgri && (property.type === 'commercial' || property.category === 'commercial' || (title && (title.includes('محل') || title.includes('معرض') || title.includes('ريتيل') || title.includes('تجاري'))));
  const isOffice = !isMultiUnit && !isLand && !isCommercial && !isIndustry && !isAgri && (property.type === 'office' || property.category === 'administrative' || (title && (title.includes('مكتب') || title.includes('عيادة') || title.includes('إداري'))));

  const handleBookingSubmit = async (e) => {
    e.preventDefault();
    if (isBookingSubmitting) return;

    // 🛡️ Anti-Bot & Spam Rate-Limit Shield
    const spamCheck = checkFormSpamProtection(hpField, 'property_inspection_booking');
    if (!spamCheck.allowed) {
      triggerToast(isAr ? spamCheck.message_ar : spamCheck.message_en, 'error');
      return;
    }

    const nameErr = nameProblem(bookingForm.name, isAr);
    if (nameErr) {
      triggerToast(nameErr, 'error');
      return;
    }

    const fullPhone = normalizeBookingPhone(bookingForm.phone);
    // Egyptian and Gulf mobiles only, not placeholder numbers
    const bookingPhoneErr = fullPhone ? phoneProblem(fullPhone, null, isAr) : phoneProblem(bookingForm.phone, null, isAr);
    if (!fullPhone || bookingPhoneErr) {
      setPhoneError(bookingPhoneErr || phoneProblem('', null, isAr));
      return;
    }
    setPhoneError('');

    if (bookingForm.date && bookingForm.date < todayIso()) {
      triggerToast(isAr ? 'اختر تاريخاً من اليوم فصاعداً' : 'Pick today or a later date', 'error');
      return;
    }

    setIsBookingSubmitting(true);
    try {
      // Time-based reference: readable, and unique enough to find the request in the CRM
      const serialCode = `1L-${Date.now().toString(36).toUpperCase()}`;
      const isVideo = bookingForm.tourType === 'video';
      const slotAr = (VIEWING_SLOTS[bookingForm.slot] || VIEWING_SLOTS.evening).ar;
      const fullBookingRecord = {
        ...bookingForm,
        name: bookingForm.name.trim(),
        whatsapp: fullPhone,
        phone: fullPhone,
        propertyType: property.type || 'residential',
        area: property.areaKey || '',
        serialCode,
        propertyId: property.id,
        propertyTitle: title,
        propertyPrice: property.price,
        budget: property.price || '',
        type: 'viewing_request',
        tourType: isVideo ? 'video' : 'field',
        source: offer ? 'طلب معاينة — عرض كاش لفترة محدودة' : 'طلب معاينة (صفحة العقار)',
        ...(offer ? { offerType: offer.type, offerPrice: offer.price, offerUntil: property.offer.until } : {}),
        details: { targetPropertyId: property.id, propertyId: property.id, visitDate: bookingForm.date, visitSlot: bookingForm.slot },
        notes: `طلب ${isVideo ? 'معاينة فيديو حية' : 'معاينة ميدانية'} للعقار: ${title} (كود ${unitDisplayCode(property)}) | التاريخ: ${bookingForm.date || 'أقرب موعد'} | الفترة: ${slotAr} | المرجع: ${serialCode}${offer ? ` | 🔥 عرض كاش: ${offer.price.toLocaleString('en-US')} ج.م بدلاً من ${offer.basePrice.toLocaleString('en-US')} حتى ${property.offer.until}` : ''}`,
        createdAt: new Date().toISOString()
      };

      // Save lead to CRM & cloud with automatic deduplication
      if (typeof onAddNewLead === 'function') {
        await onAddNewLead(fullBookingRecord);
      } else {
        await saveLead(fullBookingRecord);
      }
      await activateAccountIfMissing(fullBookingRecord.name, bookingForm.phone);

      setConfirmedBookingData(fullBookingRecord);
      setBookingSubmitted(true);
      setBookingConfirmationOpen(true);
    } finally {
      setIsBookingSubmitting(false);
    }
  };

  // Price, payment, offer and the two main actions: in the sidebar on wide screens, under the facts on phones
  const priceBlock = (
    <>
    <div className="detail-price-box">
      <div className="pd-price-head">
        <span className="price-tag-sub">
          {plan ? (plan.now ? plan.now.label : (isAr ? 'القسط' : 'Installment')) : (isAr ? 'السعر الإجمالي' : 'Total Price')}
        </span>
        <span className={`pd-pay-chip is-${hasInstallmentPlan(terms) ? 'plan' : 'cash'}`}>{payChip}</span>
      </div>
      <div className="price-num-row">
        <h2>{headPrice.primary}</h2>
        <span className="curr">{headPrice.symbol}</span>
      </div>
      {headPrice.isConverted && (
        <span className="price-converted-sub">
          ≈ {headPrice.originalEgp}
        </span>
      )}
      {plan && (
        <>
          <span className="pd-plan-line">{plan.now ? `+ ${plan.then}` : plan.then}</span>
          {plan.yearly && <span className="pd-plan-line">+ {plan.yearly}</span>}
          <span className="pd-plan-total">
            {isAr ? 'الإجمالي: ' : 'Total: '}<bdi>{fmtMoney(plan.total)}</bdi>
            {terms.cashPrice > 0 && <>{isAr ? ' · أو كاش: ' : ' · or cash: '}<bdi>{fmtMoney(terms.cashPrice)}</bdi></>}
          </span>
        </>
      )}
      {/* Owner-priced listings show a transparent, clickable pill; market-aligned listings keep their positive/fair pill */}
      {pricing.isOwnerPriced ? (
        <button
          type="button"
          className="benchmark-hero-pill is-premium"
          onClick={() => setShowOfferModal(true)}
          title={pricing.cardBadge?.hint}
          style={{ cursor: 'pointer' }}
        >
          <Tag size={13} />
          <span>{isAr ? 'تسعير المالك · قدّم عرضك 🤝' : 'Owner-priced · Make an offer 🤝'}</span>
        </button>
      ) : benchmark && benchmark.badgeType !== 'premium' && (
        <div className={`benchmark-hero-pill is-${benchmark.badgeType}`}>
          {benchmark.badgeType === 'deal' ? (
            <TrendingDown size={13} />
          ) : benchmark.badgeType === 'building' ? (
            <Building2 size={13} />
          ) : (
            <Scale size={13} />
          )}
          <span>{benchmark.badgeLabel}</span>
        </div>
      )}
      {Number(property.size) > 0 && (
        isMultiUnit ? (
          <span className="price-per-m price-multi-unit" title={benchmark?.valuationNote || (isAr ? 'عقار كامل متعدد الأدوار والوحدات' : 'Multi-unit building')}>
            <Building2 size={13} style={{ marginInlineEnd: '4px' }} />
            <span>{isAr ? 'عقار كامل (أرض + مباني)' : 'Full Building (Land + Units)'}</span>
          </span>
        ) : (
          <span className="price-per-m">
            <bdi>{Math.round(Number(property.price) / Number(property.size)).toLocaleString('en-US')}</bdi> {isAr ? 'ج.م / م²' : 'EGP / m²'}
          </span>
        )
      )}
      <div className="pd-price-ctas">
        {property.status !== 'sold' && (
          <button type="button" onClick={openBookingFlow} className="pd-cta-reserve">
            <Calendar size={17} aria-hidden="true" />
            <span>{isAr ? 'احجز معاينة' : 'Book a viewing'}</span>
          </button>
        )}
        <button type="button" onClick={openWhatsAppGate} className="pd-cta-wa is-secondary">
          <MessageSquare size={16} aria-hidden="true" />
          <span>{isAr ? 'استفسر واتساب' : 'Ask on WhatsApp'}</span>
        </button>
        <button type="button" onClick={openCallGate} className="pd-cta-visit is-secondary">
          <Phone size={16} aria-hidden="true" />
          <span>{isAr ? 'اتصل بنا' : 'Call us'}</span>
        </button>
      </div>
    </div>

    {/* A running cash offer sits with the price */}
    {offer && (
      <div className="pd-offer-box" role="note">
        <div className="pd-offer-head">
          <Flame size={16} aria-hidden="true" />
          <strong>{isAr ? 'عرض كاش لفترة محدودة' : 'Limited-time cash offer'}</strong>
          <bdi dir="ltr" className="pd-offer-pct">−{offer.pct}%</bdi>
        </div>
        <div className="pd-offer-price">
          <bdi>{offerPriceData.primary}</bdi> <span>{offerPriceData.symbol}</span>
          <small>{isAr ? 'للدفع كاش' : 'paid in cash'}</small>
        </div>
        <p className="pd-offer-was">
          {isAr ? 'بدلاً من ' : 'Instead of '}<del><bdi>{offer.basePrice.toLocaleString('en-US')}</bdi></del>{isAr ? ' ج.م' : ' EGP'}
          {' · '}<span className="pd-offer-save">{isAr ? `وفّر ${offer.savings.toLocaleString('en-US')} ج.م` : `Save ${offer.savings.toLocaleString('en-US')} EGP`}</span>
        </p>
        <div className="pd-offer-meta">
          <OfferCountdown endsAt={offer.endsAt} isAr={isAr} className="pd-offer-timer" />
          <span>{isAr ? `آخر يوم: ${offerEndDay}` : `Last day: ${offerEndDay}`}</span>
          {offer.extended && <span className="pd-offer-extended">{isAr ? 'تم تمديد العرض' : 'Offer extended'}</span>}
        </div>
        {offerTerms && <p className="pd-offer-terms"><strong>{isAr ? 'الشروط: ' : 'Terms: '}</strong>{offerTerms}</p>}
        <button type="button" onClick={() => openWhatsAppGate({ viaOffer: true })} className="pd-offer-cta">
          {isAr ? 'احجز بسعر العرض' : 'Book at the offer price'}
        </button>
      </div>
    )}
    </>
  );

  return (
    <div className={`property-detail-page-wrapper ${isAr ? 'rtl-dir' : 'ltr-dir'}`} dir={isAr ? 'rtl' : 'ltr'}>
      {/* 🌟 SOVEREIGN DARK HERO SHOWCASE STAGE */}
      <section className="property-detail-hero-stage" aria-label={title}>
        <div className="detail-hero-ambient" aria-hidden="true" />
        <div className="detail-container">
          {/* Quick Back Navigation Bar */}
          <div className="page-top-back-bar">
            <button
              type="button"
              className="btn-back-step"
              onClick={() => {
                if (window.history.length > 1) {
                  navigate(-1);
                } else {
                  navigate('/properties');
                }
              }}
              title={isAr ? 'الرجوع خطوة للخلف' : 'Go back one step'}
            >
              {isAr ? <ArrowRight size={16} /> : <ArrowLeft size={16} />}
              <span>{isAr ? 'رجوع' : 'Back'}</span>
            </button>
            <div className="page-breadcrumb-sub">
              <Link to="/">{isAr ? 'الرئيسية' : 'Home'}</Link>
              <span className="crumb-sep">/</span>
              <Link to="/properties">{isAr ? 'العقارات' : 'Properties'}</Link>
              <span className="crumb-sep">/</span>
              <span className="crumb-current" title={title}>{title || unitDisplayCode(property)}</span>
            </div>
          </div>

          {property.isDemo && (
            <div className="pd-demo-banner" role="note">
              <Sparkles size={16} aria-hidden="true" />
              <span>{isAr ? 'هذا عقار توضيحي لعرض إمكانيات المنصة، وليس معروضاً للبيع. تصفح العقارات المتاحة أو اطلب عقاراً بمواصفاتك.' : 'This is a sample listing that shows what the platform can do — it is not for sale.'}</span>
            </div>
          )}

          {/* 📸 Photos first: they are what a buyer looks for before anything else */}
          <PropertyGallery
            images={property.images}
            title={title}
            virtualTour={property.virtualTour}
            lang={lang}
            floorPlan={property.floorPlan || property.floorPlanImage}
          />

        </div>
      </section>

      {/* Main Page Lower Container */}
      <div className="detail-container">



        {/* 2-Column Content Grid */}
        <div className="detail-content-grid">
          {/* Left / Main Details Column */}
          <div className="detail-main-col">
            {/* Title, badges, address and key facts: wrapped in the hero class so its styles carry over */}
            <header className="property-detail-hero-stage pd-stage-lite pd-head">
                <div className="detail-badges-row">
                  {/* Availability and review: each shown only if switched on for this listing in the CRM */}
                  {detailBadges.availability && (
                    <span className={`pd-badge pd-badge--avail is-${detailBadges.availability.tone}`} title={detailBadges.availability.hint}>
                      <span className="pd-badge-dot" aria-hidden="true" />
                      <span>{detailBadges.availability.label}</span>
                    </span>
                  )}
                  {detailBadges.review && (
                    <span className={`pd-badge pd-badge--${detailBadges.review.tone}`} title={detailBadges.review.hint}>
                      <ReviewIcon size={13} style={{ flexShrink: 0 }} aria-hidden="true" />
                      <span>{detailBadges.review.label}</span>
                    </span>
                  )}
                  {property.badge_ar && (
                    <span className="gold-pill-badge">
                      <Sparkles size={13} style={{ flexShrink: 0 }} />
                      <span>{isAr ? property.badge_ar : property.badge_en}</span>
                    </span>
                  )}
                </div>
                <h1 className="detail-main-title">{title}</h1>
                <div className="detail-location-text">
                  {String(location || '').trim() && (
                    <div className="detail-loc-label">
                      <MapPin size={16} className="loc-icon-gold" />
                      <span>{location}</span>
                    </div>
                  )}
                  {property.coordinates?.lat && (
                    <a
                      href={`https://www.google.com/maps?q=${property.coordinates.lat},${property.coordinates.lng}(${encodeURIComponent(`${title} - 1Line`)})&z=17`}
                      target="_blank"
                      rel="noreferrer"
                      className="detail-maps-pill"
                      title={isAr ? 'فتح اللوكيشن الدقيق على خرائط Google' : 'Open Location in Google Maps'}
                    >
                      <Navigation size={13} />
                      <span>{isAr ? 'عرض على خرائط Google' : 'Open in Google Maps'}</span>
                    </a>
                  )}
                </div>
                {/* The unit code on its own quiet line, away from the address/maps row so Arabic
                    and the code's Latin letters + digits don't crowd into one mixed-direction line */}
                <div className="detail-code-row">
                  <button
                    type="button"
                    className="code-copy-pill-btn"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(unitDisplayCode(property));
                        triggerToast(isAr ? `تم نسخ كود العقار: ${unitDisplayCode(property)}` : `Copied ID: ${unitDisplayCode(property)}`, 'success');
                      } catch {
                        triggerToast(isAr ? `كود العقار: ${unitDisplayCode(property)}` : `Property ID: ${unitDisplayCode(property)}`, 'info');
                      }
                    }}
                    title={isAr ? 'انقر لنسخ كود العقار' : 'Click to copy property ID'}
                  >
                    <span className="code-id-txt">{unitDisplayCode(property)}</span>
                    <span className="copy-icon-txt"><Copy size={12} /></span>
                  </button>
                </div>

                {/* The facts a buyer scans first, right under the title */}
                {facts.length > 0 && (
                  <ul className="pd-keyfacts">
                    {facts.map((f) => {
                      const Icon = FACT_ICONS[f.key];
                      return (
                        <li key={f.key}>
                          <Icon size={18} aria-hidden="true" />
                          <span><strong>{f.value}</strong><small>{f.label}</small></span>
                        </li>
                      );
                    })}
                  </ul>
                )}

            </header>
            <div ref={inlinePriceRef} className="property-detail-hero-stage pd-stage-lite pd-price-slot is-inline">{priceBlock}</div>
            {/* 🎯 Sticky Compact Section Tabs (Solves Scrolling & Overload) */}
            <div className="detail-section-tabs-bar" role="tablist" aria-label={isAr ? 'أقسام تفاصيل العقار' : 'Listing sections'}>
              {[
                { id: 'overview', Icon: Layers, ar: 'المواصفات والتكاليف', en: 'Specs & costs' },
                { id: 'legal', Icon: ShieldCheck, ar: 'الموقف القانوني', en: 'Legal status' },
                { id: 'valuation', Icon: TrendingUp, ar: 'السعر والمنطقة', en: 'Price & area' },
              ].map(({ id: tabId, Icon, ar, en }, idx, all) => (
                <button
                  key={tabId}
                  type="button"
                  role="tab"
                  id={`pd-tab-${tabId}`}
                  aria-selected={activeTab === tabId}
                  aria-controls="pd-tabpanel"
                  tabIndex={activeTab === tabId ? 0 : -1}
                  className={`section-tab-btn ${activeTab === tabId ? 'active' : ''}`}
                  onClick={() => setActiveTab(tabId)}
                  onKeyDown={(e) => {
                    // Arrow keys move between tabs (reading direction aware)
                    const fwd = isAr ? 'ArrowLeft' : 'ArrowRight';
                    const back = isAr ? 'ArrowRight' : 'ArrowLeft';
                    if (e.key !== fwd && e.key !== back) return;
                    e.preventDefault();
                    const next = all[(idx + (e.key === fwd ? 1 : all.length - 1)) % all.length].id;
                    setActiveTab(next);
                    document.getElementById(`pd-tab-${next}`)?.focus();
                  }}
                >
                  <Icon size={16} aria-hidden="true" />
                  <span>{isAr ? ar : en}</span>
                </button>
              ))}
            </div>
            <div role="tabpanel" id="pd-tabpanel" aria-labelledby={`pd-tab-${activeTab}`}>

            {/* TAB 1: OVERVIEW & SPECS */}
            {activeTab === 'overview' && (
              <PropertyOverviewTab
                currency={currency}
                description={description}
                familyInfo={familyInfo}
                features={features}
                isAr={isAr}
                isCommercial={isCommercial}
                isLand={isLand}
                isOffice={isOffice}
                lang={lang}
                licenseText={licenseText}
                property={property}
                setActiveTab={setActiveTab}
                title={title}
                utilityItems={utilityItems}
              />
            )}

            {/* TAB 2: LEGAL VERIFICATION & TITLE DEED */}
            {activeTab === 'legal' && (
              <div className="tab-pane-content">
                <LegalAuditCard
                  property={property}
                  lang={lang}
                />
              </div>
            )}

            {/* TAB 3: VALUATION, PRICE TRENDS & NEARBY POIs */}
            {activeTab === 'valuation' && (
              <div className="tab-pane-content valuation-tab-content">
                <div className="valuation-market-grid">
                  {/* 📉 Smart Market Price Benchmark & Valuation Indicator */}
                  <PriceBenchmarkIndicator
                    property={property}
                    lang={lang}
                    currency={currency}
                    onSubmitOffer={onAddNewLead}
                    triggerToast={triggerToast}
                    onOpenOfferModal={() => setShowOfferModal(true)}
                  />

                  {/* 📈 Historical Price Trends & Capital Growth Chart */}
                  <HistoricalPriceChart
                    customPoints={property.historicalPrices}
                    lang={lang}
                  />
                </div>

                {/* 🏥🏫 Nearby Landmarks & POIs in Sohag */}
                <NearbyAmenities
                  property={property}
                  lang={lang}
                />
              </div>
            )}

            </div>
          </div>

          {/* Right / Sticky Agent & Booking Sidebar */}
          <div className="detail-sidebar-col" ref={sidebarRef}>
            <div className="property-detail-hero-stage pd-stage-lite pd-price-slot is-side" ref={sidePriceRef}>{priceBlock}</div>
            <div className="sticky-booking-card" id="pd-booking-card">
              {/* 1. Agent Profile Header */}
              <div className="agent-profile-header">
                <div className="agent-avatar-circle">1L</div>
                <div>
                  <h4>{isAr ? 'مستشار 1Line العقاري' : '1Line Real Estate Advisor'}</h4>
                  {/* Real office hours (siteConfig CONTACT), Cairo time */}
                  <span className={`agent-status-badge ${officeOpen ? '' : 'is-off-hours'}`}>
                    <span className={officeOpen ? 'green-dot' : 'pd-off-dot'} />
                    {officeOpen
                      ? (isAr ? `متاحين دلوقتي — ${CONTACT.hours_ar}` : `Available now — ${CONTACT.hours_en}`)
                      : (isAr ? 'خارج مواعيد العمل — بنرد من 1 الظهر (عدا الجمعة)' : 'Outside office hours — we reply from 1 pm (closed Friday)')}
                  </span>
                </div>
              </div>

              {/* 📹 معاينة الغربة — expat remote inspection (live video / street footage) */}
              <button
                type="button"
                className="xs-remote-cta"
                onClick={() => openRemoteInspection(property)}
              >
                <span className="xs-remote-cta-icon"><Video size={18} aria-hidden="true" /></span>
                <span className="xs-remote-cta-text">
                  <strong>{isAr ? 'معاينة فيديو مباشر (للمغتربين / عن بُعد)' : 'Live video tour (for expats / remote)'}</strong>
                  <small>{isAr ? 'فيديو حي / شارع وجيران' : 'Live video · street'}</small>
                </span>
              </button>

              {/* 3. Free viewing request — opens on demand to keep the sidebar focused */}
              {bookingSubmitted ? (
                <div className="booking-success-box" role="status">
                  <CheckCircle2 size={36} className="text-success" />
                  <h4>{isAr ? 'استلمنا طلب المعاينة' : 'Viewing request received'}</h4>
                  <p>{isAr ? 'سيتواصل معك فريق المعاينات على واتساب لتأكيد الموعد والعنوان.' : 'Our team will contact you on WhatsApp to confirm the time and address.'}</p>
                </div>
              ) : !showBookingForm ? (
                <button type="button" className="pd-book-toggle" onClick={() => setShowBookingForm(true)} aria-expanded="false" aria-controls="pd-booking-form">
                  <Calendar size={17} aria-hidden="true" />
                  <span>
                    <strong>{isAr ? 'احجز معاينة مجانية للموقع' : 'Book a free on-site viewing'}</strong>
                    <small>{isAr ? 'اختر اليوم والفترة — نؤكد معك على واتساب' : 'Pick a day and time — we confirm on WhatsApp'}</small>
                  </span>
                </button>
              ) : (
                <form onSubmit={handleBookingSubmit} className="booking-form-wrap" id="pd-booking-form" noValidate>
                  {/* 🍯 Invisible Honeypot Anti-Bot Shield */}
                  <div style={{ position: 'absolute', opacity: 0, zIndex: -1, pointerEvents: 'none', height: 0, overflow: 'hidden' }} aria-hidden="true">
                    <input
                      type="text"
                      name="agent_booking_field_hp"
                      tabIndex="-1"
                      autoComplete="off"
                      value={hpField}
                      onChange={(e) => setHpField(e.target.value)}
                    />
                  </div>

                  <div className="form-group-item">
                    <label htmlFor="pd-book-name">
                      <span>{isAr ? 'الاسم *' : 'Name *'}</span>
                      {isClientAuthenticated && (
                        <span className="client-auto-badge">
                          <ShieldCheck size={11} />
                          <span>{isAr ? 'من حسابك' : 'From your account'}</span>
                        </span>
                      )}
                    </label>
                    <input
                      id="pd-book-name"
                      type="text"
                      autoComplete="name"
                      maxLength={100}
                      placeholder={isAr ? 'مثال: محمد السيد' : 'e.g. John Doe'}
                      value={bookingForm.name}
                      onChange={(e) => setBookingForm({ ...bookingForm, name: e.target.value })}
                      required
                    />
                  </div>

                  <div className="form-group-item">
                    <label htmlFor="pd-book-phone">{isAr ? 'رقم الواتساب *' : 'WhatsApp number *'}</label>
                    <input
                      id="pd-book-phone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      dir="ltr"
                      placeholder="01012345678"
                      value={bookingForm.phone}
                      aria-invalid={Boolean(phoneError)}
                      aria-describedby={phoneError ? 'pd-book-phone-err' : undefined}
                      onChange={(e) => { setBookingForm({ ...bookingForm, phone: e.target.value }); if (phoneError) setPhoneError(''); }}
                      required
                    />
                    {phoneError && <span id="pd-book-phone-err" className="pd-field-error" role="alert">{phoneError}</span>}
                  </div>

                  <fieldset className="form-group-item pd-fieldset">
                    <legend>{isAr ? 'نوع المعاينة' : 'Viewing type'}</legend>
                    <div className="booking-type-toggle" role="radiogroup">
                      <button
                        type="button"
                        role="radio"
                        aria-checked={bookingForm.tourType !== 'video'}
                        className={`type-toggle-btn ${bookingForm.tourType !== 'video' ? 'active' : ''}`}
                        onClick={() => setBookingForm({ ...bookingForm, tourType: 'field' })}
                      >
                        <MapPin size={14} aria-hidden="true" />
                        <span>{isAr ? 'ميدانية بالموقع' : 'On site'}</span>
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={bookingForm.tourType === 'video'}
                        className={`type-toggle-btn ${bookingForm.tourType === 'video' ? 'active' : ''}`}
                        onClick={() => setBookingForm({ ...bookingForm, tourType: 'video' })}
                      >
                        <Video size={14} aria-hidden="true" />
                        <span>{isAr ? 'فيديو حي' : 'Live video'}</span>
                      </button>
                    </div>
                  </fieldset>

                  <div className="form-row-2col">
                    <div className="form-group-item pd-book-day">
                      <span className="pd-book-day-label">{isAr ? 'اليوم المفضل' : 'Preferred day'}</span>
                      <DayChips value={bookingForm.date} onChange={(d) => setBookingForm({ ...bookingForm, date: d })} isAr={isAr} label={isAr ? 'اليوم المفضل' : 'Preferred day'} />
                    </div>
                    <fieldset className="form-group-item pd-fieldset">
                      <legend>{isAr ? 'الفترة' : 'Time'}</legend>
                      <div className="booking-time-slot-pills" role="radiogroup">
                        <button
                          type="button"
                          role="radio"
                          aria-checked={bookingForm.slot === 'morning'}
                          className={`slot-pill ${bookingForm.slot === 'morning' ? 'active' : ''}`}
                          onClick={() => setBookingForm({ ...bookingForm, slot: 'morning' })}
                          title={isAr ? VIEWING_SLOTS.morning.ar : VIEWING_SLOTS.morning.en}
                        >
                          <Sun size={13} aria-hidden="true" />
                          <span>{isAr ? 'بعد الضهر' : 'Afternoon'}</span>
                        </button>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={bookingForm.slot !== 'morning'}
                          className={`slot-pill ${bookingForm.slot !== 'morning' ? 'active' : ''}`}
                          onClick={() => setBookingForm({ ...bookingForm, slot: 'evening' })}
                          title={isAr ? VIEWING_SLOTS.evening.ar : VIEWING_SLOTS.evening.en}
                        >
                          <Moon size={13} aria-hidden="true" />
                          <span>{isAr ? 'بالليل' : 'Evening'}</span>
                        </button>
                      </div>
                    </fieldset>
                  </div>

                  <button type="submit" className="btn btn-primary btn-full btn-confirm-booking" disabled={isBookingSubmitting}>
                    <Calendar size={16} aria-hidden="true" />
                    <span>{isBookingSubmitting ? (isAr ? 'جارٍ الإرسال…' : 'Sending…') : (isAr ? 'أرسل طلب المعاينة' : 'Send viewing request')}</span>
                  </button>
                  <p className="pd-book-fine">{isAr ? 'المعاينة الميدانية مجانية، والموعد يتأكد معك على واتساب.' : 'On-site viewings are free; the time is confirmed with you on WhatsApp.'}</p>
                </form>
              )}

              {/* 4. VIP 24-Hour Hold Banner (Positioned as a dedicated reservation guarantee) */}
              <button type="button" className="sidebar-deposit-banner" onClick={() => setDepositModalOpen(true)}>
                <span className="deposit-banner-left">
                  <ShieldCheck size={18} className="text-gold" aria-hidden="true" />
                  <span>
                    <strong>{isAr ? 'طلب حجز مبدئي' : 'Request a reservation'}</strong>
                    <span>{isAr ? 'نؤكد الإتاحة ونراجع المستندات قبل أي سداد' : 'We confirm availability and documents before any payment'}</span>
                  </span>
                </span>
                <span className="btn-hold-badge">{isAr ? 'اطلب' : 'Request'}</span>
              </button>

              {/* 5. Safe Legal Guarantee Seal */}
              <div className="sidebar-legal-guarantee">
                <ShieldCheck size={15} className="text-gold" />
                <span>{isAr ? 'معاينة مجانية للموقع | الأتعاب مكتوبة قبل التعاقد' : 'Free on-site viewing | Fees in writing before contract'}</span>
              </div>
            </div>
            {/* Share: brochure PDF, story card, WhatsApp — under the advisor card, out of the reading path */}
            <WhatsAppAutomationBar
              property={property}
              lang={lang}
              currency={currency}
              triggerToast={triggerToast}
              onOpenStoryCard={() => setStoryModalOpen(true)}
            />
            {/* Shown only after the full price card scrolls away, so the price never appears twice */}
            <div
              ref={miniRef}
              className={`pd-side-mini ${miniPin ? 'is-pinned' : 'is-hidden'}`}
              style={miniPin ? { left: miniPin.left, width: miniPin.width } : undefined}
              aria-hidden={!miniPin}
              aria-label={isAr ? 'السعر والتواصل' : 'Price and contact'}
            >
              <div className="pd-side-mini-price">
                <small>{offer ? (isAr ? 'سعر العرض كاش' : 'Cash offer price') : (isAr ? 'السعر الإجمالي' : 'Total price')}</small>
                <strong><bdi>{(offer ? offerPriceData : priceData).primary}</bdi> <span>{priceData.symbol}</span></strong>
              </div>
              <div className="pd-price-ctas">
                {property.status !== 'sold' && (
                  <button type="button" onClick={openBookingFlow} className="pd-cta-reserve">
                    <Calendar size={16} aria-hidden="true" />
                    <span>{isAr ? 'احجز معاينة' : 'Book a viewing'}</span>
                  </button>
                )}
                <button type="button" onClick={openWhatsAppGate} className="pd-cta-wa is-secondary">
                  <MessageSquare size={16} aria-hidden="true" />
                  <span>{isAr ? 'واتساب' : 'WhatsApp'}</span>
                </button>
                <button type="button" onClick={openCallGate} className="pd-cta-visit is-secondary">
                  <Phone size={16} aria-hidden="true" />
                  <span>{isAr ? 'اتصل بنا' : 'Call us'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Similar Properties Section */}
        {similarProperties.length > 0 && (
          <div className="similar-properties-section">
            <div className="section-header-flex">
              <div>
                <h2>{isAr ? 'عقارات مشابهة قد تهمك' : 'Similar Properties You May Like'}</h2>
                <p>{isAr ? 'فرص أخرى في نفس المنطقة أو الفئة السعرية' : 'More options in the same area'}</p>
              </div>
            </div>

            <div className="properties-grid-3">
              {similarProperties.map((p) => (
                <PropertyCard
                  key={p.id}
                  property={p}
                  lang={lang}
                  currency={currency}
                  isFavorite={favorites.includes(p.id)}
                  onToggleFavorite={onToggleFavorite}
                  onQuickView={onQuickView}
                />
              ))}
            </div>
          </div>
        )}

        {/* 💵 Property Deposit & Reservation Modal — unmounted on close (not just hidden), and
            keyed on the property, so reopening it for a different unit never shows the previous
            unit's leftover success screen or submitted reference. */}
        {depositModalOpen && (
          <DepositModal
            key={property?.id}
            isOpen={depositModalOpen}
            onClose={() => setDepositModalOpen(false)}
            property={property}
            lang={lang}
            triggerToast={triggerToast}
            clientUser={clientUser}
            onConfirmDeposit={async (leadPayload) => {
              const result = typeof onAddNewLead === 'function' ? await onAddNewLead(leadPayload) : null;
              await activateAccountIfMissing(leadPayload.name, String(leadPayload.phone || '').replace(/^\+20/, '0'));
              return result;
            }}
          />
        )}

        {/* 📱 Instagram & Facebook 9:16 Social Story Card Modal */}
        <SocialStoryCardModal
          isOpen={storyModalOpen}
          onClose={() => setStoryModalOpen(false)}
          property={property}
          lang={lang}
          triggerToast={triggerToast}
        />

        {/* 🎟️ Official Instant Booking Confirmation & Receipt Modal */}
        <BookingConfirmationModal
          isOpen={bookingConfirmationOpen}
          onClose={() => setBookingConfirmationOpen(false)}
          bookingData={confirmedBookingData}
          property={property}
          lang={lang}
        />

        {/* 🤝 Counter-Offer / Negotiation Modal — unmounted on close, keyed on the property, for the
            same reason as the deposit modal above: no leftover success screen on a different unit. */}
        {showOfferModal && (
          <SubmitOfferModal
            key={property?.id}
            isOpen={showOfferModal}
            onClose={() => setShowOfferModal(false)}
            property={property}
            isAr={isAr}
            onSubmitOffer={onAddNewLead}
            triggerToast={triggerToast}
          />
        )}

        {/* 📱 Sticky Mobile Quick Action Bar — shown whenever the inline price card above isn't the
            one on screen (never stacked on top of it) and never while the booking form (the same
            action) is open */}
        {showMobileStickyBar && (
        <div className="mobile-detail-sticky-bar">
          <div className="mobile-sticky-price">
            <span className="mob-lbl">{offer ? (isAr ? `عرض كاش −${offer.pct}%` : `Cash offer −${offer.pct}%`) : (isAr ? 'السعر' : 'Price')}</span>
            <strong>{(offerPriceData || priceData).primary} {(offerPriceData || priceData).symbol}</strong>
          </div>

          <div className="mobile-sticky-actions">
            {/* A sold unit can't be reserved: call and WhatsApp stay for "something similar" */}
            {property.status !== 'sold' && (
              <>
                {pricing.isOwnerPriced && (
                  <button
                    type="button"
                    className="btn btn-offer-mini"
                    onClick={() => setShowOfferModal(true)}
                    title={isAr ? 'قدّم عرض سعر تفاوضي' : 'Make an offer'}
                    style={{
                      background: 'var(--ui-accent)',
                      color: 'var(--ui-on-primary)',
                      fontWeight: 800,
                      fontSize: '0.8rem',
                      padding: '8px 12px',
                      borderRadius: 'var(--ui-r-md)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      border: 'none',
                      cursor: 'pointer'
                    }}
                  >
                    <Tag size={14} />
                    <span>{isAr ? 'قدّم عرض' : 'Offer'}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-deposit-mini"
                  onClick={() => setDepositModalOpen(true)}
                  title={isAr ? 'طلب حجز مبدئي' : 'Request reservation'}
                >
                  <ShieldCheck size={16} />
                  <span>{isAr ? 'حجز' : 'Reserve'}</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={openWhatsAppGate}
              className="btn btn-whatsapp-mini"
              aria-label={isAr ? 'استفسار عبر واتساب' : 'Ask on WhatsApp'}
            >
              <MessageSquare size={16} aria-hidden="true" />
            </button>

            <button type="button" onClick={openCallGate} className="btn btn-call-mini" aria-label={isAr ? 'اتصال هاتفي' : 'Call'}>
              <Phone size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
        )}
      </div>
    </div>
  );
}
