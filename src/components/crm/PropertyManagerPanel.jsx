import { useState, useEffect, useMemo, useRef } from 'react';
import useOpenRequest from '../../hooks/useOpenRequest';
import { Building, Plus, Upload, Search, Star, ChevronDown, AlertTriangle, SlidersHorizontal, X, Trash2 } from 'lucide-react';
import { PageHeader, Button, Card, Badge, Chip, EmptyState, SegmentedControl, Select, Input, useConfirm } from '../ui';
import { toLatinDigits } from '../../utils/latinDigits';
import ListingsBulkBar from './ListingsBulkBar';
import ListingsReport from './ListingsReport';
import { listingIssues, matchesFilters, sortListings, SORTS, ISSUES, NO_AREA, noArea as noAreaIssue } from '../../utils/listingReview';
import './properties-panel.css';
import { getAreas } from '../../utils/areasData';
import HomepageSlotsBoard, { FeaturedSlotModal } from './HomepageSlotsBoard';
import { homepageSummary } from '../../utils/featuredSlots';
import { hasNoRooms, isLandType, categoryOfType } from '../../utils/propertyKinds';

import DataImportModal from './DataImportModal';
import ExportMenu from './ExportMenu';
import { propertyToRow } from '../../utils/transfer/propertySchema';
import InteractiveMapPickerModal from './InteractiveMapPickerModal';
import WhatsAppMatchNotifierModal from './WhatsAppMatchNotifierModal';
import { findMatchingClientsForProperty } from '../../utils/matchingEngine';

import { uploadMultipleImages, uploadInlinePhoto, isImageFile, failedPhotosMessage, MAX_PHOTO_MB } from '../../utils/imageUploadService';
import ThumbBackfillCard from './ThumbBackfillCard';

// Accurate GPS Coordinates map for Sohag Districts
import PropertyFormModal from './PropertyFormModal';
import { loadPropertyPrivateFull, loadExclusiveMap, savePropertyPrivate } from '../../services/propertyPrivate';
import useTeamMembers from '../../hooks/useTeamMembers';
import { isPayloadTooLarge } from '../../services/catalog';
import { exclusiveStatus, todayKey } from '../../utils/exclusivity';
import { STATUS_OPTIONS } from '../../utils/propertyStatus';
import PropertyTableRow from './PropertyTableRow';
import NotesModal from './NotesModal';
import PropertyFacetFilter from './PropertyFacetFilter';
import { PROPERTY_TYPES } from '../../data/propertiesData';

const SHORT_TYPE_AR = { apartment: 'شقق ودوبلكس', villa: 'فيلات', commercial: 'محلات', office: 'مكاتب وعيادات', land: 'أراضي', agri_land: 'أراضي زراعية', farm: 'مزارع', factory: 'مصانع وورش', warehouse: 'مخازن', industrial_land: 'أراضي صناعية' };
const SHORT_TYPE_EN = { apartment: 'Apartments', villa: 'Villas', commercial: 'Shops', office: 'Offices & clinics', land: 'Land', agri_land: 'Farmland', farm: 'Farms', factory: 'Factories', warehouse: 'Warehouses', industrial_land: 'Industrial land' };
const LIST_PAGE = 25;
import OfferModal from './OfferModal';
import FacebookPostModal from './FacebookPostModal';
import { getNormalizedPropertyStatus } from '../../utils/crmLeadViews';
import ShareSellLink from '../common/ShareSellLink';
import { blockedByApproval, rejectUpdate } from '../../utils/publishApproval';
import usePropertyMeta from '../../hooks/usePropertyMeta';
import RejectListingModal from './RejectListingModal';
import { rejectionField, rejectionNotice } from '../../utils/listingMeta';
import { saveRejection, sendRejectionNotice } from '../../firebaseLazy';
import { useAuth } from '../../context/AuthContext';
import { userDisplayName } from '../../utils/assignees';
import { useProperties } from '../../context/PropertiesContext';
import { paymentTerms, paymentFields, paymentProblem, planPrice } from '../../utils/paymentTerms';
import { areaFamily } from '../../utils/areaLookup';
import { linkedContactLead, leadWithPhone, listingContactProblem, listingContactLead } from '../../utils/listingContact';
import { tidyListing } from '../../utils/listingSpelling';
import { findPotentialDuplicateListing, listingDiffPatch, analyzeConcurrentEdits, findExistingLeadListing, findDuplicateListingPairs } from '../../utils/listingDedupe';
import { buildPrepopulatedPropertyFromLead } from '../../utils/supplyGapMatcher';
import { nextUnitCode } from '../../utils/propertyCode';
const SOHAG_AREA_COORDINATES = {
  east: { lat: 26.5569, lng: 31.7001 },
  new_sohag: { lat: 26.4715, lng: 31.6620 },
  west: { lat: 26.5600, lng: 31.6850 },
  markaz: { lat: 26.5700, lng: 31.6700 },
  akhmeem: { lat: 26.5630, lng: 31.7450 }
};
// Every area's own center (Tahta, Girga, Kawthar, Thakafa… included); the table above only covers legacy keys
const areaCenter = (key) => SOHAG_AREA_COORDINATES[key] || getAreas().find((a) => a.id === key)?.center || null;

const DEFAULT_FORM_STATE = {
  title_ar: '',
  title_en: '',
  type: 'apartment',
  // Picked in the form; a preset area was saved unseen when it no longer existed
  areaKey: '',
  projectId: '',
  // A new listing starts empty: every fact on it (price, size, rooms, finishing, photos) must come
  // from the owner. Pre-filled samples were being published whenever a field was left unchanged.
  locationName_ar: '',
  locationName_en: '',
  price: '',
  // Cash until the team picks installments (CRM → طريقة السداد); the monthly is computed
  paymentType: 'cash',
  downPayment: 0,
  monthlyInstallment: 0,
  installmentYears: 0,
  installmentMonths: '',
  installmentTotal: '',
  size: '',
  bedrooms: '',
  bathrooms: '',
  floor: '',
  finishing_ar: '',
  finishing_en: '',
  // Picked in CRM → حالة الوحدة عند التسليم; empty stays off the site
  finishing: '',
  completionStatus: '',
  deliveryYear: '',
  delivery_ar: 'استلام فوري',
  delivery_en: 'Immediate Handover',
  quickHighlights: [],
  status: 'published', // 'published' | 'hidden' | 'under_negotiation' | 'sold'
  featured: false,
  priorityRank: 0,
  badge_ar: '',
  badge_en: '',
  images: [],
  // Written per listing; a pre-filled "luxury / great view" text would be published as fact
  description_ar: '',
  description_en: '',
  // Panoramic photo viewer; off until the listing has photos worth panning
  virtualTour: false,
  isDeleted: false,
  // No legal record until the team actually reviews the documents (CRM → الموقف القانوني)
  legalStatus: null,
  customBenchmarkPrice: '',
  pricingMode: 'auto',
  ownerPriceNote_ar: '',
  nearbyAmenities: [],
  // Who offers the unit; the contact's name and phone are typed here but saved as a client, never on the listing
  listedBy: '',
  contactName: '',
  contactPhone: '',
  // Internal notes and the exclusivity terms: saved in property_private (staff only), never on the public listing
  privateNotes: '',
  exclusive: false,
  exclusiveFrom: '',
  exclusiveUntil: '',
  // Who to route an interest in this unit to automatically (property_private, staff only)
  assignedAgent: ''
};

export default function PropertyManagerPanel({
  properties = [],
  leads = [],
  demands = [],
  onAddProperty,
  onUpdateProperty,
  onDeleteProperty,
  onImportProperties,
  onImportLeads,
  onAddContactLead,
  onUpdateLead,
  lang = 'ar',
  triggerToast,
  externalNewPropertyData = null,
  onClearExternalData = () => {},
  openRequest = null,
  readOnly = false,
  projects = [],
  shareRef = '',
  canApprove = false,
  canExport = false,
  seesPhones = false,
  onConvertToProperty = null
}) {
  const teamMembers = useTeamMembers(leads);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingPropertyId, setEditingPropertyId] = useState(null);
  const [typeFilter, setTypeFilter] = useState('all');
  const [areaFilter, setAreaFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  // Which listings are exclusive to us, and until when (property_private, staff only): one query, kept in step with saves
  const [exclusiveMap, setExclusiveMap] = useState(() => new Map());
  const [exclusiveOnly, setExclusiveOnly] = useState(false);
  useEffect(() => {
    let alive = true;
    loadExclusiveMap().then((m) => { if (alive && m) setExclusiveMap(m); });
    return () => { alive = false; };
  }, []);
  const [exclusiveToday] = useState(() => todayKey());
  const exclusiveOf = (prop) => exclusiveStatus(exclusiveMap.get(String(prop.id)), exclusiveToday);
  const [searchQuery, setSearchQuery] = useState('');
  const [view, setView] = useState('list'); // 'list' | 'report'
  const [readiness, setReadiness] = useState('all'); // 'all' | 'ready' | 'incomplete'
  const [issueFilter, setIssueFilter] = useState('all');
  const [range, setRange] = useState({ priceMin: '', priceMax: '', sizeMin: '', sizeMax: '' });
  const [sortKey, setSortKey] = useState('newest');
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const confirm = useConfirm();
  const { unsyncedProperties = {}, cloudPropertyIds, catalogLiveError, retryPropertySync, discardLocalProperty, handleUpdateLead } = useProperties();
  // Photos stored inside a listing (refused upload) → Blob, then save: the listing gets small
  // enough for the database without anyone retyping it or picking the photos again
  const [uploadingInline, setUploadingInline] = useState(null); // { id, done, total }
  const handleUploadInline = async (prop) => {
    const images = Array.isArray(prop.images) ? prop.images : [];
    const total = images.filter((u) => String(u).startsWith('data:image/')).length;
    if (!total) return;
    let done = 0;
    let failed = 0;
    setUploadingInline({ id: prop.id, done, total });
    const next = [];
    for (const [i, url] of images.entries()) {
      if (!String(url).startsWith('data:image/')) { next.push(url); continue; }
      const uploaded = await uploadInlinePhoto(url, prop.id, i);
      if (uploaded) next.push(uploaded); else { next.push(url); failed += 1; }
      done += 1;
      setUploadingInline({ id: prop.id, done, total });
    }
    setUploadingInline(null);
    if (failed < total) onUpdateProperty(prop.id, { images: next });
    triggerToast(
      failed
        ? (isAr ? `اترفع ${total - failed} من ${total} صورة. الباقي اترفض: اتأكد إن حسابك معاه صلاحية «إضافة وتعديل العقارات» واخرج وادخل تاني، وبعدين جرّب تاني.` : `${total - failed}/${total} photos uploaded. Check the listing permission, sign out and in, then try again.`)
        : (isAr ? `اترفعت الـ${total} صورة، والوحدة اتبعتت للسيرفر.` : `All ${total} photos uploaded and the listing was sent.`),
      failed ? 'error' : 'success'
    );
  };
  const handleDiscardLocal = async (id) => {
    const ok = await confirm({
      title: isAr ? 'تمسح النسخة اللي على الجهاز ده؟' : 'Remove this device copy?',
      tone: 'danger',
      message: isAr ? 'الوحدة دي مش على السيرفر، فهتتمسح من الجهاز ده بس، ومش هتأثر على حاجة عند حد تاني.' : 'This listing is not in the database; it is removed from this device only.',
      confirmLabel: isAr ? 'امسحها' : 'Remove',
      cancelLabel: isAr ? 'لأ' : 'Cancel'
    });
    if (ok) discardLocalProperty(id);
  };
  const [showSlots, setShowSlots] = useState(false);
  const [showMapPicker, setShowMapPicker] = useState(false);
  const [notifierProperty, setNotifierProperty] = useState(null);
  const [notifierEventType, setNotifierEventType] = useState('new_unit');
  const [areas, setAreas] = useState(() => getAreas());
  const [slotEditing, setSlotEditing] = useState(null); // property being scheduled for the homepage
  const [fbPost, setFbPost] = useState(null); // listing whose Facebook post is open
  const [notesFor, setNotesFor] = useState(null); // listing whose team notes are open
  const [offerEditing, setOfferEditing] = useState(null); // property whose limited-time offer is being edited
  const [importOpen, setImportOpen] = useState(false);

  useEffect(() => {
    const handleUpdate = () => setAreas(getAreas());
    window.addEventListener('oneline_areas_updated', handleUpdate);
    return () => window.removeEventListener('oneline_areas_updated', handleUpdate);
  }, []);

  const isAr = lang === 'ar';

  const [form, setForm] = useState(DEFAULT_FORM_STATE);
  const [saving, setSaving] = useState(false);
  const [editingSnapshot, setEditingSnapshot] = useState(null);
  const submittingRef = useRef(false);

  // Sync global flag so background alerts, topbar actions and SW messages never hijack the screen
  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.__oneline_is_editing_property = showAddModal;
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.__oneline_is_editing_property = false;
      }
    };
  }, [showAddModal]);

  // Draft persistence in localStorage: survives tab switches, notification clicks, or accidental page leaves
  const [draftAvailable, setDraftAvailable] = useState(() => {
    try {
      const raw = localStorage.getItem('oneline_property_form_draft');
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed?.form && Date.now() - (parsed.savedAt || 0) < 86_400_000) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  });

  const handleRestoreDraft = () => {
    if (draftAvailable?.form) {
      setForm(draftAvailable.form);
      if (draftAvailable.editingPropertyId) {
        setEditingPropertyId(draftAvailable.editingPropertyId);
      }
      setDraftAvailable(null);
      triggerToast(isAr ? 'تمت استعادة مسودة العقار السابقة بنجاح!' : 'Draft restored!', 'success');
    }
  };

  const handleDiscardDraft = () => {
    try {
      localStorage.removeItem('oneline_property_form_draft');
    } catch { /* private mode or storage blocked: nothing to clean up then */ }
    setDraftAvailable(null);
    triggerToast(isAr ? 'تم مسح المسودة المحفوظة' : 'Draft discarded', 'info');
  };

  const buildEditFormState = (prop) => ({
    ...DEFAULT_FORM_STATE,
    ...prop,
    // Older listings have no paymentType: read it from the installment they carry
    paymentType: paymentTerms(prop).type,
    installmentMonths: paymentTerms(prop).months || '',
    installmentEvery: paymentTerms(prop).every || 1,
    installmentAmount: paymentTerms(prop).amount || '',
    bedrooms: hasNoRooms(prop.type) ? 0 : (prop.bedrooms || 0),
    bathrooms: isLandType(prop.type) ? 0 : (prop.bathrooms || 0),
    status: prop.status || (prop.isArchived ? 'hidden' : 'published'),
    contactName: '',
    contactPhone: '',
    privateNotes: null // null until loaded: saving before then must not wipe the saved notes
  });

  // Handle external conversion request (from CRM Leads to Property)
  const [prevExternalData, setPrevExternalData] = useState(null);
  if (externalNewPropertyData && externalNewPropertyData !== prevExternalData) {
    setPrevExternalData(externalNewPropertyData);
    if (externalNewPropertyData._openExisting && externalNewPropertyData.id) {
      // The caller may have merged in photos/a description the field inspection added since this draft
      // was first created (CrmPage.handleConvertToProperty); keep those over the stored copy, which
      // can't have them yet, while everything else still comes from the live document.
      const liveProp = properties.find((p) => String(p.id) === String(externalNewPropertyData.id)) || externalNewPropertyData;
      const merged = {
        ...liveProp,
        images: externalNewPropertyData.images ?? liveProp.images,
        description_ar: liveProp.description_ar || externalNewPropertyData.description_ar || ''
      };
      const initial = buildEditFormState(merged);
      setEditingPropertyId(liveProp.id);
      setEditingSnapshot({ ...initial, _baseUpdatedAt: liveProp.updatedAt || '' });
      setForm(initial);
    } else {
      setEditingPropertyId(null);
      setEditingSnapshot(null);
      setForm({
        ...DEFAULT_FORM_STATE,
        ...externalNewPropertyData
      });
    }
    setShowAddModal(true);
  }

  useEffect(() => {
    if (externalNewPropertyData) {
      if (externalNewPropertyData._openExisting && externalNewPropertyData.id) {
        loadPropertyPrivateFull(externalNewPropertyData.id).then((priv) => {
          if (priv) setForm((f) => (String(f.id) === String(externalNewPropertyData.id) && f.privateNotes === null ? { ...f, privateNotes: priv.notes, exclusive: priv.exclusive, exclusiveFrom: priv.exclusiveFrom, exclusiveUntil: priv.exclusiveUntil, assignedAgent: priv.assignedAgent || '' } : f));
        });
      }
      onClearExternalData?.();
    }
  }, [externalNewPropertyData, onClearExternalData]);

  const handleOpenAdd = () => {
    setEditingPropertyId(null);
    setEditingSnapshot(null);
    setForm(DEFAULT_FORM_STATE);
    setShowAddModal(true);
  };

  const handleConvertFromReport = (lead) => {
    if (onConvertToProperty) {
      onConvertToProperty(lead);
      return;
    }
    const existing = findExistingLeadListing(properties, lead.id, [
      lead.convertedPropertyId,
      ...(Array.isArray(lead.details?.listingIds) ? lead.details.listingIds : [])
    ]);
    if (existing) {
      const initial = buildEditFormState(existing);
      setEditingPropertyId(existing.id);
      setEditingSnapshot({ ...initial, _baseUpdatedAt: existing.updatedAt || '' });
      setForm(initial);
      setView('list');
      setShowAddModal(true);
      if (triggerToast) {
        triggerToast(
          isAr
            ? `العميل ده ليه عقار مسجّل بالفعل (${existing.title_ar || existing.id}) — اتفتحلك للتعديل بدل ما يتكرر.`
            : `This client already has a listing (${existing.title_ar || existing.id}) — opened for editing instead of duplicating.`,
          'info'
        );
      }
      return;
    }

    const prepopulated = buildPrepopulatedPropertyFromLead(lead, areas);
    setEditingPropertyId(null);
    setEditingSnapshot(null);
    setForm({
      ...DEFAULT_FORM_STATE,
      ...prepopulated
    });
    setView('list');
    setShowAddModal(true);
    if (triggerToast) {
      triggerToast(
        isAr
          ? 'تم استيراد بيانات الوحدة وصورها من استمارة العميل بنجاح! راجع البيانات واضغط نشر.'
          : 'Listing draft imported from client intake! Review and publish.',
        'success'
      );
    }
  };
  useOpenRequest(openRequest, ['add_property'], () => { if (!readOnly) handleOpenAdd(); });

  const handleOpenEdit = (prop) => {
    const initial = buildEditFormState(prop);
    setEditingPropertyId(prop.id);
    setEditingSnapshot({ ...initial, _baseUpdatedAt: prop.updatedAt || '' });
    setForm(initial);
    setShowAddModal(true);
    // the notes live in their own protected document: fill them in once loaded
    loadPropertyPrivateFull(prop.id).then((priv) => {
      if (priv) setForm((f) => (f.id === prop.id && f.privateNotes === null ? { ...f, privateNotes: priv.notes, exclusive: priv.exclusive, exclusiveFrom: priv.exclusiveFrom, exclusiveUntil: priv.exclusiveUntil, assignedAgent: priv.assignedAgent || '' } : f));
    });
  };

  // Quick Toggle Visibility (Active / Hidden) — always confirmed: this is a one-click action with no
  // undo, and showing/hiding a listing is visible to every visitor on the site right away.
  const handleToggleVisibility = async (prop) => {
    // Anything the site shows (published, under negotiation, sold…) is hidden; hidden/draft is published.
    // It used to compare with 'published' only, so the eye on an "under negotiation" listing
    // published it instead of hiding it.
    const currentStatus = prop.status || (prop.isArchived ? 'hidden' : 'published');
    const hiding = !['hidden', 'draft'].includes(currentStatus);
    const missing = issuesOf(prop);
    if (!hiding && missing.length) {
      const ok = await confirm({
        title: isAr ? 'العقار ده ناقص بيانات' : 'This listing is incomplete',
        tone: 'primary',
        message: isAr
          ? `ناقص: ${missing.map((k) => ISSUES[k].ar).join('، ')}. كمّله الأول عشان يظهر صح للزوار. تنشره برضه؟`
          : `Missing: ${missing.map((k) => ISSUES[k].en).join(', ')}. Complete it so visitors see it right. Publish anyway?`,
        confirmLabel: isAr ? 'انشره برضه' : 'Publish anyway',
        cancelLabel: isAr ? 'لأ' : 'Cancel'
      });
      if (!ok) return;
    } else {
      const ok = await confirm({
        title: hiding ? (isAr ? 'تخفي العقار؟' : 'Hide this listing?') : (isAr ? 'تعرض العقار؟' : 'Publish this listing?'),
        tone: hiding ? 'danger' : 'primary',
        message: hiding
          ? (isAr ? 'العقار ده هيختفي من الموقع فورًا، والزوار مش هيقدروا يشوفوه.' : 'This listing will disappear from the site immediately — visitors will no longer see it.')
          : (isAr ? 'العقار ده هيظهر على الموقع فورًا، وأي زائر هيقدر يشوفه.' : 'This listing will go live on the site immediately, visible to every visitor.'),
        confirmLabel: hiding ? (isAr ? 'اخفيه' : 'Hide it') : (isAr ? 'اعرضه' : 'Publish it'),
        cancelLabel: isAr ? 'لأ' : 'Cancel'
      });
      if (!ok) return;
    }
    // Showing it again restores what it was before (e.g. still "under negotiation")
    const newStatus = hiding ? 'hidden' : (prop.statusBeforeHide || 'published');
    const res = onUpdateProperty(prop.id, { status: newStatus, statusBeforeHide: hiding ? currentStatus : null });
    if (res === false) return;
    triggerToast(
      !hiding
        ? (isAr ? 'تم تفعيل وإظهار العقار على الموقع للزوار' : 'Property is now Published live')
        : (isAr ? 'تم إخفاء العقار مؤقتاً من الموقع' : 'Property is now Hidden from website'),
      'info'
    );
  };

  // Quick Status Change from Table Row — always confirmed: a status change is visible to every
  // visitor on the site right away (hidden → published most of all), so it's never a silent, one-click flip.
  const handleStatusChange = async (propId, newStatus) => {
    const targetProp = properties.find((p) => p.id === propId);
    const oldStatus = targetProp?.status || 'published';
    if (oldStatus === newStatus) return;
    const oldLabel = STATUS_OPTIONS.find((o) => o.value === oldStatus);
    const newLabel = STATUS_OPTIONS.find((o) => o.value === newStatus);
    const goingLive = oldStatus === 'hidden' && newStatus === 'published';
    const ok = await confirm({
      title: goingLive ? (isAr ? 'تعرض العقار على الموقع؟' : 'Publish this listing?') : (isAr ? 'تغيير حالة العقار؟' : 'Change listing status?'),
      tone: goingLive ? 'primary' : 'danger',
      message: isAr
        ? `هتغيّر حالة العقار من «${oldLabel?.ar || oldStatus}» لـ «${newLabel?.ar || newStatus}»${goingLive ? '، وهيظهر على الموقع فورًا لكل الزوار' : ''}.`
        : `This will change the listing's status from "${oldLabel?.en || oldStatus}" to "${newLabel?.en || newStatus}"${goingLive ? ', and it will go live on the site immediately for every visitor' : ''}.`,
      confirmLabel: isAr ? 'أكّد' : 'Confirm',
      cancelLabel: isAr ? 'لأ' : 'Cancel'
    });
    if (!ok) return;
    const res = onUpdateProperty(propId, { status: newStatus });
    if (res === false) return;
    if (newStatus === 'sold' && targetProp) {
      setNotifierProperty(targetProp);
      setNotifierEventType('sold_unit');
    }
    triggerToast(isAr ? `تم تحديث حالة العقار بنجاح` : `Property status updated`, 'success');
  };

  // Soft Delete (Move to Trash)
  const handleSoftDelete = async (propId) => {
    if (await confirm({
      title: isAr ? 'نقل للمهملات؟' : 'Move to trash?',
      message: isAr ? 'تقدر ترجّعه بعدين من سلة المهملات.' : 'You can restore it from the trash later.',
      confirmLabel: isAr ? 'انقله' : 'Move',
      cancelLabel: isAr ? 'لأ' : 'Cancel'
    })) {
      const res = onUpdateProperty(propId, { isDeleted: true, status: 'trash' });
      if (res !== false) {
        triggerToast(isAr ? 'تم نقل العقار إلى سلة المهملات' : 'Property moved to Trash', 'info');
      }
    }
  };

  // Restore from Trash
  const handleRestore = (propId) => {
    const res = onUpdateProperty(propId, { isDeleted: false, status: 'published' });
    if (res !== false) {
      triggerToast(isAr ? 'تم استرجاع العقار وإعادة نشره بنجاح!' : 'Property restored and published!', 'success');
    }
  };

  // Permanent Hard Delete
  const handlePermanentDelete = async (propId) => {
    if (await confirm({
      title: isAr ? 'حذف نهائي؟' : 'Delete permanently?',
      message: isAr ? 'مش هتقدر ترجّعه تاني.' : 'This cannot be undone.',
      confirmLabel: isAr ? 'احذف' : 'Delete',
      cancelLabel: isAr ? 'لأ' : 'Cancel'
    })) {
      const res = onDeleteProperty(propId);
      if (res !== false) {
        triggerToast(isAr ? 'تم الحذف النهائي للعقار' : 'Property permanently deleted', 'info');
      }
    }
  };

  // Deletes everything in the trash for good. Leftover trashed listings are still read from the
  // database on every catalog refresh, so clearing them keeps the site within its daily quota.
  const handleEmptyTrash = async () => {
    const trashed = properties.filter((p) => getNormalizedPropertyStatus(p) === 'trash');
    if (!trashed.length) return;
    if (!(await confirm({
      title: isAr ? `حذف ${trashed.length} عقار من المهملات نهائياً؟` : `Delete ${trashed.length} trashed listings for good?`,
      message: isAr ? 'مش هتقدر ترجّعهم تاني.' : 'This cannot be undone.',
      confirmLabel: isAr ? 'احذف الكل' : 'Delete all',
      cancelLabel: isAr ? 'لأ' : 'Cancel',
      tone: 'danger'
    }))) return;
    for (const p of trashed) onDeleteProperty(p.id);
    triggerToast(isAr ? `اتحذف ${trashed.length} عقار من المهملات` : `${trashed.length} listings deleted`, 'info');
  };

  // Advanced Cloud Upload & Multi-Image Canvas Compressor
  const MAX_FILE_SIZE_MB = MAX_PHOTO_MB;
  const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;
  const [isUploadingImages, setIsUploadingImages] = useState(false);
  const [uploadProgressText, setUploadProgressText] = useState('');
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  const processSelectedFiles = async (filesList) => {
    const files = Array.from(filesList);
    if (!files.length) return;

    // Filter out non-images or oversized files
    const validFiles = [];
    const oversizedFiles = [];

    files.forEach((file) => {
      if (!isImageFile(file)) return;
      if (file.size > MAX_FILE_SIZE_BYTES) {
        oversizedFiles.push(file.name);
      } else {
        validFiles.push(file);
      }
    });

    if (oversizedFiles.length > 0) {
      triggerToast(
        isAr 
          ? `تم رفض ${oversizedFiles.length} صورة لتجاوز الحد الأقصى (${MAX_FILE_SIZE_MB}MB): ${oversizedFiles.join(', ')}`
          : `${oversizedFiles.length} file(s) rejected (exceeds ${MAX_FILE_SIZE_MB}MB limit)`,
        'error'
      );
    }

    if (validFiles.length === 0) return;

    setIsUploadingImages(true);
    setUploadProgressText(isAr ? `جاري ضغط ومعالجة ${validFiles.length} صورة...` : `Compressing ${validFiles.length} photos...`);

    try {
      const propId = editingPropertyId || `prop_${Date.now()}`;
      const uploadedUrls = await uploadMultipleImages(
        validFiles, 
        propId, 
        (done, total) => {
          setUploadProgressText(
            isAr 
              ? `تم رفع ومعالجة ${done} من ${total} صورة...` 
              : `Processed ${done}/${total} photos...`
          );
        }
      );

      if (uploadedUrls.failed?.length) triggerToast(failedPhotosMessage(uploadedUrls.failed, isAr), 'error');
      if (uploadedUrls.inlineCount > 0) {
        triggerToast(
          isAr
            ? `${uploadedUrls.inlineCount} صورة ماترفعتش على السيرفر واتحفظت جوا الوحدة، فالوحدة ممكن متتنشرش. اتأكد إن حسابك معاه صلاحية «إضافة وتعديل العقارات»، واخرج وادخل تاني، وارفع الصور من جديد.`
            : `${uploadedUrls.inlineCount} photo(s) were not uploaded and stay inside the listing, so it may not publish. Check your listing permission, sign out and in, then upload again.`,
          'error'
        );
      }
      if (uploadedUrls.length > 0) {
        setForm((prev) => ({
          ...prev,
          images: [...uploadedUrls, ...prev.images]
        }));
        if (!uploadedUrls.inlineCount) {
          triggerToast(
            isAr
              ? `تم ضغط ورفع ${uploadedUrls.length} صورة بنجاح بجودة معمارية فائقة ⚡`
              : `${uploadedUrls.length} photos compressed & saved successfully!`,
            'success'
          );
        }
      }
    } catch (err) {
      console.error('Image upload failed:', err);
      triggerToast(isAr ? 'حدث خطأ أثناء معالجة الصور' : 'Failed to process images', 'error');
    } finally {
      setIsUploadingImages(false);
      setUploadProgressText('');
    }
  };

  const handleFileUpload = (e) => {
    processSelectedFiles(e.target.files);
    e.target.value = '';
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);
    if (e.dataTransfer && e.dataTransfer.files) {
      processSelectedFiles(e.dataTransfer.files);
    }
  };

  const handleSetPrimaryImage = (indexToPrimary) => {
    setForm((prev) => {
      const selected = prev.images[indexToPrimary];
      const rest = prev.images.filter((_, idx) => idx !== indexToPrimary);
      return {
        ...prev,
        images: [selected, ...rest]
      };
    });
    triggerToast(isAr ? 'تم تعيين الصورة كغلاف رئيسي للعقار' : 'Set as primary cover photo', 'success');
  };

  const handleRemoveImage = (indexToRemove) => {
    setForm((prev) => ({
      ...prev,
      images: prev.images.filter((_, idx) => idx !== indexToRemove)
    }));
  };

  // Handlers for Custom Amenities per Property
  const handleAddCustomAmenity = () => {
    const newItem = {
      id: Date.now(),
      name_ar: '',
      name_en: '',
      category: 'education',
      // Typed by staff; walk and drive times are worked out from it on the site
      distance: ''
    };
    setForm(prev => ({
      ...prev,
      nearbyAmenities: [...(prev.nearbyAmenities || []), newItem]
    }));
  };

  const handleUpdateCustomAmenity = (index, field, value) => {
    setForm(prev => {
      const list = [...(prev.nearbyAmenities || [])];
      list[index] = { ...list[index], [field]: value };
      return { ...prev, nearbyAmenities: list };
    });
  };

  const handleRemoveCustomAmenity = (index) => {
    setForm(prev => ({
      ...prev,
      nearbyAmenities: (prev.nearbyAmenities || []).filter((_, i) => i !== index)
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving || submittingRef.current) return;
    // A plan says what is missing in it (the installment, the term…) before the general checks
    const payProblem = paymentProblem(form, isAr);
    if (payProblem) {
      triggerToast(payProblem, 'error');
      return;
    }
    // A plan with no cash price is listed at its total (down + installments)
    const listPrice = planPrice(form);
    if (!form.title_ar || !listPrice || !form.size) {
      triggerToast(isAr ? 'يرجى ملء الحقول الأساسية (العنوان، السعر، المساحة)' : 'Please fill required fields (title, price, size)', 'error');
      return;
    }

    // 🛡️ Validate no negative or zero values for critical numeric fields
    if (listPrice <= 0) {
      triggerToast(isAr ? 'السعر يجب أن يكون أكبر من صفر' : 'Price must be greater than zero', 'error');
      return;
    }
    if (form.size <= 0) {
      triggerToast(isAr ? 'المساحة يجب أن تكون أكبر من صفر' : 'Size must be greater than zero', 'error');
      return;
    }
    // An area missing from the areas list shows on the site under the wrong name, so pick one first
    if (!form.areaKey || form.areaKey === 'all' || !areas.some((a) => a.id === form.areaKey)) {
      triggerToast(isAr ? 'اختار المنطقة: من غيرها الوحدة مش هتظهر على الموقع' : 'Pick an area: without one the listing stays off the site', 'error');
      return;
    }
    // A new unit needs who is offering it and their phone, unless it came from a client already
    const linkedLead = linkedContactLead(form, leads);
    const contactProb = listingContactProblem(
      { name: form.contactName, phone: form.contactPhone, listedBy: form.listedBy },
      { required: !editingPropertyId && !linkedLead && !form.sourceLeadId, isAr }
    );
    if (contactProb) {
      triggerToast(contactProb, 'error');
      return;
    }

    // 🗺️ Assign Real GPS Coordinates matching the selected Sohag district
    const baseCoords = areaCenter(form.areaKey) || { lat: 26.5569, lng: 31.7001 };
    // Slight random offset (approx 100-300m) to prevent multiple units in the same district from stacking directly on top of each other
    const randomOffset = (Math.random() - 0.5) * 0.005;
    const finalCoords = form.coordinates?.lat ? form.coordinates : {
      lat: Number((baseCoords.lat + randomOffset).toFixed(6)),
      lng: Number((baseCoords.lng + randomOffset).toFixed(6))
    };

    // Cleanse sector-specific attributes (land, shops, offices, farms and factories have 0 bedrooms)
    const isLand = isLandType(form.type);
    const { contactName, contactPhone, privateNotes, exclusive, exclusiveFrom, exclusiveUntil, assignedAgent, suggestedId, _openExisting, _allowMultipleForLead, ...formFields } = form;
    const cleanForm = {
      ...formFields,
      ...paymentFields(form),
      ...tidyListing({ title_ar: formFields.title_ar, description_ar: formFields.description_ar }),
      price: listPrice,
      category: categoryOfType(form.type),
      bedrooms: hasNoRooms(form.type) ? 0 : (parseInt(form.bedrooms) || 0),
      bathrooms: isLand ? 0 : (parseInt(form.bathrooms) || 0),
      floor: isLand ? 0 : (parseInt(form.floor) || 0)
    };

    if (isPayloadTooLarge(cleanForm)) {
      triggerToast(
        isAr
          ? 'حجم بيانات العقار يتجاوز الحد المسموح (900 كيلوبايت). يرجى تقليل الصور أو الملاحظات.'
          : 'Property data size exceeds 900KB limit. Please reduce photos or text.',
        'error'
      );
      return;
    }

    submittingRef.current = true;
    setSaving(true);
    try {
      const propId = editingPropertyId || suggestedId || ('prop-' + Date.now());
      if (String(contactPhone || '').trim() && !linkedLead) {
        const known = leadWithPhone(contactPhone, leads);
        if (known) {
          cleanForm.sourceLeadId = known.id;
        } else if (onAddContactLead) {
          const contactLead = listingContactLead({ ...cleanForm, id: propId }, { name: contactName, phone: contactPhone, listedBy: form.listedBy || 'owner' });
          const res = await onAddContactLead(contactLead);
          const newLeadId = res?.id || (res?.ok && res.ids?.[0]);
          if (newLeadId) cleanForm.sourceLeadId = newLeadId;
          else triggerToast(isAr ? 'الوحدة هتتحفظ، بس رقم صاحبها ما اتسجلش في العملاء. جرّب تاني من تعديل الوحدة.' : "The unit is saved but its contact wasn't added to clients. Try again from edit.", 'error');
        }
      }

      const savePrivateDoc = (targetId) => {
        if (privateNotes !== null && (editingPropertyId || String(privateNotes || '').trim() || exclusive || assignedAgent)) {
          const terms = { exclusive, exclusiveFrom, exclusiveUntil };
          savePropertyPrivate(targetId, privateNotes, terms, assignedAgent).then((ok) => {
            if (!ok) { triggerToast(isAr ? 'الملاحظات الداخلية وبيانات الحصرية ما اتحفظوش. جرّب تاني من تعديل الوحدة.' : "The internal notes and exclusivity weren't saved. Try again from edit.", 'error'); return; }
            setExclusiveMap((m) => {
              const next = new Map(m || []);
              if (exclusive) next.set(String(targetId), { exclusive: true, exclusiveFrom, exclusiveUntil }); else next.delete(String(targetId));
              return next;
            });
          });
        }
      };

      const nextValues = { ...cleanForm, coordinates: finalCoords };

      if (editingPropertyId) {
        const diffPatch = editingSnapshot ? listingDiffPatch(editingSnapshot, nextValues) : nextValues;
        const latest = properties.find((p) => String(p.id) === String(editingPropertyId));
        if (latest && editingSnapshot?._baseUpdatedAt && latest.updatedAt && latest.updatedAt !== editingSnapshot._baseUpdatedAt) {
          const { hasConflicts } = analyzeConcurrentEdits(editingSnapshot, latest, diffPatch);
          if (hasConflicts) {
            const proceed = await confirm({
              title: isAr ? 'تنبيه: تعديل متزامن على نفس الوحدة' : 'Concurrent edit detected',
              tone: 'warning',
              message: isAr
                ? 'قام زميل آخر بتحديث بيانات هذا العقار أثناء فتحك للنموذج. هل تريد حفظ تعديلاتك ودمجها مع أحدث نسخة؟'
                : 'A colleague updated this listing while you were editing it. Merge your changes into the latest version?',
              confirmLabel: isAr ? 'احفظ وادمج التعديلات' : 'Merge & Save',
              cancelLabel: isAr ? 'راجع البيانات أولاً' : 'Cancel'
            });
            if (!proceed) return;
          }
        }
        savePrivateDoc(editingPropertyId);
        if (Object.keys(diffPatch).length > 0) {
          onUpdateProperty(editingPropertyId, diffPatch);
        }
        triggerToast(isAr ? 'تم تحديث بيانات العقار وموقعه على الخريطة بنجاح!' : 'Property updated successfully!', 'success');
      } else {
        const linkedLeadObj = linkedLead || leads.find((l) => String(l.id) === String(cleanForm.sourceLeadId || ''));
        const dup = findPotentialDuplicateListing(properties, { ...cleanForm, id: propId, price: listPrice }, { isBroker: linkedLeadObj?.type === 'broker' });
        if (dup) {
          const mergeIntoExisting = await confirm({
            title: isAr ? 'هذا العقار مسجّل بالفعل' : 'Listing already exists',
            tone: 'warning',
            message: isAr
              ? `يوجد عقار مسجّل بالفعل لنفس العميل أو نفس المواصفات («${dup.title_ar || dup.id}»). هل تريد تحديث العقار الموجود بدلاً من إنشاء نسخة مكررة؟`
              : `An active listing already exists («${dup.title_ar || dup.id}»). Update it instead of creating a duplicate?`,
            confirmLabel: isAr ? 'تحديث العقار الموجود' : 'Update existing',
            cancelLabel: isAr ? 'إلغاء' : 'Cancel'
          });
          if (!mergeIntoExisting) return;
          const dupPatch = listingDiffPatch(dup, nextValues);
          savePrivateDoc(dup.id);
          if (Object.keys(dupPatch).length > 0) {
            onUpdateProperty(dup.id, dupPatch);
          }
          triggerToast(isAr ? 'تم دمج تعديلاتك في العقار الموجود بنجاح ومنع التكرار!' : 'Merged edits into existing listing!', 'success');
          try { localStorage.removeItem('oneline_property_form_draft'); } catch { /* private mode or storage blocked: nothing to clean up then */ }
          if (typeof window !== 'undefined') window.__oneline_is_editing_property = false;
          setShowAddModal(false);
          return;
        }

        savePrivateDoc(propId);
        const newProp = {
          id: propId,
          ...cleanForm,
          unitCode: cleanForm.unitCode || nextUnitCode(properties),
          coordinates: finalCoords,
          // The duplicate check just above already cleared this (with the right isBroker
          // awareness); PropertiesContext's own, isBroker-unaware check would otherwise
          // re-run and could wrongly merge a broker's second, genuinely different unit.
          _allowMultipleForLead: true
        };
        onAddProperty(newProp);
        triggerToast(isAr ? 'تمت إضافة العقار وتثبيت موقعه الفعلي على الخريطة بنجاح!' : 'New property added successfully!', 'success');
        try { localStorage.removeItem('oneline_property_form_draft'); } catch { /* private mode or storage blocked: nothing to clean up then */ }
        if (typeof window !== 'undefined') window.__oneline_is_editing_property = false;

        // 🎯 Auto-check matching clients in database
        const matched = findMatchingClientsForProperty(newProp, leads, demands);
        if (matched.length > 0) {
          setNotifierProperty(newProp);
          setNotifierEventType('new_unit');
        }
      }

      setShowAddModal(false);
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  // Memoized status counts in a single pass $O(N)$
  const { activeCount, hiddenCount, negotiationCount, soldCount, trashCount, approvalCount } = useMemo(() => {
    let active = 0;
    let hidden = 0;
    let negotiation = 0;
    let sold = 0;
    let trash = 0;
    let approval = 0;

    for (let i = 0; i < properties.length; i++) {
      const p = properties[i];
      const st = getNormalizedPropertyStatus(p);
      if (st === 'trash') { trash++; continue; }
      // waiting for or refused by the manager: not on the site, so counted only under «مستنية موافقة»
      if (blockedByApproval(p)) { approval++; continue; }
      if (st === 'published') active++;
      else if (st === 'hidden') hidden++;
      else if (st === 'under_negotiation') negotiation++;
      else if (st === 'sold') sold++;
    }

    return {
      activeCount: active,
      hiddenCount: hidden,
      negotiationCount: negotiation,
      soldCount: sold,
      trashCount: trash,
      approvalCount: approval
    };
  }, [properties]);

  // What each listing still lacks before it can go on the site (photo, price, area…)
  const knownAreas = useMemo(() => new Set(areas.map((a) => a.id)), [areas]);
  const issuesMap = useMemo(() => {
    const m = new Map();
    properties.forEach((p) => m.set(p.id, listingIssues(p, knownAreas)));
    return m;
  }, [properties, knownAreas]);
  const issuesOf = (p) => issuesMap.get(p.id) || [];

  const filters = { status: statusFilter, type: typeFilter, area: areaFilter, areaIds: areaFamily(areaFilter, areas), readiness, issue: issueFilter, ...range, q: searchQuery };
  const filteredProperties = useMemo(
    () => sortListings(properties.filter((p) => matchesFilters(p, filters, issuesMap.get(p.id) || []) && (!exclusiveOnly || exclusiveMap.has(String(p.id)))), sortKey, (p) => issuesMap.get(p.id) || []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [properties, issuesMap, statusFilter, typeFilter, areaFilter, readiness, issueFilter, range, searchQuery, sortKey, exclusiveOnly, exclusiveMap]
  );

  // Readiness counts within the current status (so "جاهز للنشر" under "للمراجعة" means hidden + complete)
  const readinessCounts = useMemo(() => {
    const base = properties.filter((p) => matchesFilters(p, { status: statusFilter }, []));
    const ready = base.filter((p) => (issuesMap.get(p.id) || []).length === 0).length;
    return { all: base.length, ready, incomplete: base.length - ready };
  }, [properties, issuesMap, statusFilter]);

  const legacyCount = useMemo(() => properties.filter((p) => !p.isDeleted && (issuesMap.get(p.id) || []).includes('legacy')).length, [properties, issuesMap]);
  const moreFiltersCount = (readiness !== 'all') + (issueFilter !== 'all') + Object.values(range).filter((v) => v !== '').length;
  const moreFiltersOn = moreFiltersCount > 0;
  const anyFilterOn = moreFiltersOn || typeFilter !== 'all' || areaFilter !== 'all' || searchQuery !== '';

  const clearFilters = () => {
    setTypeFilter('all'); setAreaFilter('all'); setReadiness('all'); setIssueFilter('all');
    setRange({ priceMin: '', priceMax: '', sizeMin: '', sizeMax: '' }); setSearchQuery('');
  };

  // Long lists render in pages of 25; any filter change starts again from the first page
  const pageKey = `${JSON.stringify(filters)}|${sortKey}`;
  const [paging, setPaging] = useState({ key: pageKey, n: LIST_PAGE });
  const shown = paging.key === pageKey ? paging.n : LIST_PAGE;
  const setShown = (next) => setPaging({ key: pageKey, n: typeof next === 'function' ? next(shown) : next });
  const pageRows = filteredProperties.slice(0, shown);
  // Who added each listing on screen, and why a rejected one was sent back
  const { meta: propMeta, patch: patchMeta } = usePropertyMeta(useMemo(() => pageRows.map((p) => String(p.id)), [pageRows]));
  const { currentUser } = useAuth();
  const [rejecting, setRejecting] = useState(null);
  const confirmReject = async (text) => {
    const prop = rejecting;
    setRejecting(null);
    if (!prop) return;
    const me = { uid: currentUser?.uid, name: userDisplayName(currentUser) };
    if (onUpdateProperty(prop.id, rejectUpdate()) === false) return;
    const field = rejectionField(text, me);
    const saved = await saveRejection(prop.id, field);
    if (saved) patchMeta(prop.id, { rejection: field });

    // If this property was converted from a CRM lead, update the lead status on the Kanban to lost/rejected
    const leadUpdater = onUpdateLead || handleUpdateLead;
    const targetLead = (prop.sourceLeadId && leads.find((l) => String(l.id) === String(prop.sourceLeadId)))
      || leads.find((l) => String(l.convertedPropertyId) === String(prop.id) || String(l.details?.convertedPropertyId) === String(prop.id) || (Array.isArray(l.details?.listingIds) && l.details.listingIds.includes(prop.id)))
      || (prop.contactPhone && leadWithPhone(prop.contactPhone, leads))
      || (prop.phone && leadWithPhone(prop.phone, leads));

    if (targetLead && leadUpdater) {
      const nowIso = new Date().toISOString();
      const reasonText = text ? `تم رفض العقار من الإدارة: ${text}` : 'تم رفض العقار من قِبل الإدارة';
      leadUpdater(targetLead.id, {
        status: 'lost',
        lostReason: 'property_rejected',
        lostReasonDetails: reasonText,
        lostAt: nowIso,
        lastActivityAt: nowIso,
        _bypassGate: true,
        _forceStage: true,
        details: {
          ...(targetLead.details || {}),
          propertyRejected: true,
          rejectionReason: text || 'رفض من الإدارة'
        },
        activityLogs: [
          {
            timestamp: nowIso,
            action: `تم رفض العقار (${prop.title_ar || prop.code || prop.id || 'العقار'}) من قِبل الإدارة${text ? ` — السبب: ${text}` : ''}`,
            kind: 'outcome',
            outcome: 'not_fit',
            agent: me.name
          },
          ...(targetLead.activityLogs || [])
        ]
      });
    }

    const toUid = propMeta[String(prop.id)]?.submittedByUid;
    const sent = toUid ? await sendRejectionNotice(rejectionNotice({ property: prop, toUid, text, manager: me })) : false;
    const who = propMeta[String(prop.id)]?.submittedByName;
    triggerToast(
      sent
        ? (isAr ? `اترفض ورجع لـ ${who} وبعتنا له إشعار بالسبب` : `Rejected; ${who} was notified`)
        : (isAr ? 'اترفض ومش هيظهر على الموقع. مفيش مسؤول مسجّل لإشعاره: كلّمه بنفسك' : 'Rejected. Nobody to notify: tell the owner yourself'),
      sent ? 'success' : 'info'
    );
  };

  // Detect duplicate listings across the catalog so managers can merge them with 1 click
  const duplicatesMap = useMemo(() => findDuplicateListingPairs(properties), [properties]);

  const handleMergeDuplicates = async (propA, propB) => {
    if (!propA || !propB) return;
    const primary = (propA.images && propA.images.length >= (propB.images?.length || 0)) ? propA : propB;
    const secondary = primary.id === propA.id ? propB : propA;

    const proceed = await confirm({
      title: isAr ? 'دمج نسختي العقار المكرر' : 'Merge Duplicate Listings',
      tone: 'warning',
      message: isAr
        ? `هل تريد دمج العقارين المكررين («${primary.title_ar || primary.id}» و «${secondary.title_ar || secondary.id}»)؟ سيتم جمع الصور والمواصفات في عقار واحد وحذف النسخة المكررة.`
        : `Merge listings («${primary.id}» and «${secondary.id}»)? Consolidated into primary listing and duplicate removed.`,
      confirmLabel: isAr ? 'دمج الآن وحذف التكرار' : 'Merge & Remove Duplicate',
      cancelLabel: isAr ? 'إلغاء' : 'Cancel'
    });
    if (!proceed) return;

    const allImages = [...(primary.images || [])];
    (secondary.images || []).forEach((img) => {
      if (!allImages.includes(img)) allImages.push(img);
    });

    const mergedPatch = {
      images: allImages,
      notes: [primary.notes, secondary.notes].filter(Boolean).join(' | '),
      features_ar: [...new Set([...(primary.features_ar || []), ...(secondary.features_ar || [])])],
      updatedAt: new Date().toISOString()
    };

    onUpdateProperty(primary.id, mergedPatch);
    if (onDeleteProperty) {
      onDeleteProperty(secondary.id);
    }

    const updater = onUpdateLead || handleUpdateLead;
    if (updater && (secondary.sourceLeadId || primary.sourceLeadId)) {
      const leadId = secondary.sourceLeadId || primary.sourceLeadId;
      updater(leadId, {
        convertedPropertyId: primary.id,
        _bypassGate: true
      });
    }

    triggerToast(isAr ? 'تم دمج العقار المكرر بنجاح وتوحيد بياناته!' : 'Duplicate listing merged successfully!', 'success');
  };

  // Selection (bulk actions) only ever holds rows that are on screen
  const visibleIds = useMemo(() => new Set(filteredProperties.map((p) => p.id)), [filteredProperties]);
  const selectedIds = [...selected].filter((id) => visibleIds.has(id));
  const toggleOne = (id, on) => setSelected((prev) => { const next = new Set(prev); if (on) next.add(id); else next.delete(id); return next; });
  const allOnScreen = filteredProperties.length > 0 && selectedIds.length === filteredProperties.length;
  const toggleAll = (on) => setSelected(on ? new Set(filteredProperties.map((p) => p.id)) : new Set());

  // From the report: open the list with a filter already applied
  const openList = (patch) => {
    clearFilters();
    setStatusFilter(patch.status || 'all');
    if (patch.readiness) setReadiness(patch.readiness);
    if (patch.issue) setIssueFilter(patch.issue);
    if (patch.area) setAreaFilter(patch.area);
    if (patch.type) setTypeFilter(patch.type);
    setView('list');
  };

  // Pill filter options: only the types and areas that have listings (outside the trash), with counts
  const homeSummary = useMemo(() => homepageSummary(properties), [properties]);

  const facets = useMemo(() => {
    const live = properties.filter((p) => !(p.isDeleted || p.status === 'trash'));
    const count = (key) => live.reduce((m, p) => { const k = p[key]; if (k) m.set(k, (m.get(k) || 0) + 1); return m; }, new Map());
    const byType = count('type');
    const byArea = count('areaKey');
    const noArea = live.filter((p) => noAreaIssue(issuesMap.get(p.id) || [])).length;
    return {
      types: PROPERTY_TYPES.filter((t) => t.id !== 'all' && byType.get(t.id))
        .map((t) => ({ id: t.id, label: (isAr ? SHORT_TYPE_AR : SHORT_TYPE_EN)[t.id] || (isAr ? t.name_ar : t.name_en), count: byType.get(t.id) })),
      areas: [
        ...areas.filter((a) => a.id !== 'all' && byArea.get(a.id))
          .map((a) => ({ id: a.id, label: isAr ? (a.name_ar || a.label_ar || a.id) : (a.name_en || a.name_ar || a.id), count: byArea.get(a.id) }))
          .sort((x, y) => y.count - x.count),
        ...(noArea ? [{ id: NO_AREA, label: isAr ? 'من غير منطقة' : 'No area', count: noArea, warn: true }] : [])
      ]
    };
  }, [properties, areas, isAr, issuesMap]);

  const badgePresets = [
    { ar: 'عرض مميز', en: 'Featured Deal' },
    { ar: 'حصري لـ 1Line', en: 'Exclusive Deal' },
    { ar: 'لقطة الأسبوع', en: 'Deal of the Week' },
    { ar: 'خصم الكاش الفوري', en: 'Instant Cash Discount' },
    { ar: 'تم تخفيض السعر', en: 'Price Reduced' },
    { ar: 'مناسب للاستثمار', en: 'Investment Opportunity' },
    { ar: 'مرخص 100% شهر عقاري', en: '100% Legally Verified' },
    { ar: 'متاح للتمويل العقاري', en: 'Mortgage Eligible' }
  ];

  return (
    <div className="property-manager-panel crm-props">
      <PageHeader
        title={isAr ? 'العقارات' : 'Listings'}
        description={isAr ? `${properties.length - trashCount} وحدة` : `${properties.length - trashCount} listings`}
        actions={(
          <>
            <Button icon={<Plus size={16} aria-hidden="true" />} onClick={handleOpenAdd} disabled={readOnly} title={readOnly ? (isAr ? 'دورك للعرض فقط' : 'View-only role') : undefined}>
              {isAr ? 'عقار جديد' : 'New listing'}
            </Button>
            {onImportProperties && (
              <Button variant="secondary" icon={<Upload size={16} aria-hidden="true" />} onClick={() => setImportOpen(true)}>
                {isAr ? 'استيراد' : 'Import'}
              </Button>
            )}
            <ExportMenu
              label={isAr ? 'تصدير' : 'Export'}
              baseName="1Line_Properties"
              sheetName="العقارات"
              getRows={() => (selected.size ? properties.filter((p) => selected.has(p.id)) : properties).filter((p) => !p.isDemo).map((p) => propertyToRow(p, areas))}
              getJson={() => ({ platform: '1Line Real Estate', timestamp: new Date().toISOString(), propertiesCount: properties.length, properties: properties.filter((p) => !p.isDemo) })}
              disabled={!properties.some((p) => !p.isDemo)}
              onDone={(format, ok) => triggerToast(ok ? (isAr ? 'تم تجهيز الملف وتنزيله' : 'File downloaded') : (isAr ? 'تعذّر تجهيز الملف' : 'Export failed'), ok ? 'success' : 'error')}
            />
          </>
        )}
      />

      {/* A link to the seller form for an owner on WhatsApp; requests come back marked with who sent it */}
      <ShareSellLink isAr={isAr} refName={shareRef} compact />

      {importOpen && (
        <DataImportModal
          entity="properties"
          existing={properties}
          existingLeads={leads}
          areas={areas}
          canImportOwners={!!onImportLeads}
          onImport={(plan) => onImportProperties(plan.items.filter((x) => x.action !== 'skip').map((x) => x.property))}
          onImportOwners={onImportLeads}
          onClose={() => setImportOpen(false)}
        />
      )}

      {/* What visitors see on the homepage right now: featured slots, periods, order (folded by default) */}
      <Card padding="compact" className={`crm-props__slots ${homeSummary.live === 0 && homeSummary.blocked.length === 0 ? 'is-empty' : ''}`}>
        <button
          type="button"
          className="crm-props__slots-toggle"
          aria-expanded={showSlots}
          aria-controls="crm-props-slots"
          onClick={() => setShowSlots((v) => !v)}
        >
          <Star size={16} aria-hidden="true" />
          <span className="crm-props__slots-title">{isAr ? 'العقارات المميزة في الصفحة الرئيسية' : 'Featured on the homepage'}</span>
          <Badge tone={homeSummary.live > 0 ? 'accent' : undefined}>{isAr ? `${homeSummary.live} في الواجهة` : `${homeSummary.live} on homepage`}</Badge>
          {homeSummary.blocked.length > 0 && (
            <Badge tone="warning">{isAr ? `${homeSummary.blocked.length} متثبّتة ومش ظاهرة` : `${homeSummary.blocked.length} pinned, not shown`}</Badge>
          )}
          <ChevronDown size={16} aria-hidden="true" className={showSlots ? 'is-open' : undefined} />
        </button>
        {showSlots && (
          <div id="crm-props-slots">
            <HomepageSlotsBoard properties={properties} onUpdateProperty={onUpdateProperty} isAr={isAr} />
          </div>
        )}
      </Card>
      {!readOnly && (
        <ThumbBackfillCard properties={properties} onUpdateProperty={onUpdateProperty} isAr={isAr} triggerToast={triggerToast} />
      )}
      {slotEditing && (
        <FeaturedSlotModal
          property={slotEditing}
          isAr={isAr}
          nextOrder={homeSummary.pinned + 1}
          onClose={() => setSlotEditing(null)}
          onSave={(patch) => {
            if (onUpdateProperty(slotEditing.id, patch) !== false) {
              triggerToast(isAr ? 'تم جدولة التمييز في الصفحة الرئيسية' : 'Homepage feature scheduled', 'success');
            }
            setSlotEditing(null);
          }}
        />
      )}

      <NotesModal open={Boolean(notesFor)} onClose={() => setNotesFor(null)} entityType="property" entityId={String(notesFor?.id || '')} entityName={notesFor ? (notesFor.title_ar || notesFor.title_en || '') : ''} lang={isAr ? 'ar' : 'en'} />
      {rejecting && (
        <RejectListingModal
          property={rejecting}
          submitterName={propMeta[String(rejecting.id)]?.submittedByName || ''}
          isAr={isAr}
          onConfirm={confirmReject}
          onCancel={() => setRejecting(null)}
        />
      )}
      {fbPost && (
        <FacebookPostModal property={fbPost} areas={areas} isAr={isAr} triggerToast={triggerToast} onClose={() => setFbPost(null)} />
      )}

      {offerEditing && (
        <OfferModal
          property={offerEditing}
          isAr={isAr}
          onClose={() => setOfferEditing(null)}
          onSave={(patch, extended, removed) => {
            if (onUpdateProperty(offerEditing.id, patch) !== false) {
              triggerToast(removed
                ? (isAr ? 'تم إنهاء العرض — رجع السعر كما كان' : 'Offer ended — price back to normal')
                : extended
                  ? (isAr ? 'تم تمديد العرض — سيظهر للعملاء "تم تمديد العرض"' : 'Offer extended — visitors will see "Offer extended"')
                  : (isAr ? 'تم حفظ العرض — يظهر في موعده وينتهي تلقائياً' : 'Offer saved — it starts on time and ends automatically'), 'success');
            }
            setOfferEditing(null);
          }}
        />
      )}

      <SegmentedControl
        label={isAr ? 'طريقة العرض' : 'View'}
        value={view}
        onChange={setView}
        options={[
          { value: 'list', label: isAr ? 'الوحدات' : 'Listings' },
          { value: 'report', label: isAr ? 'التقارير' : 'Reports' }
        ]}
      />

      {view === 'report' ? (
        <ListingsReport
          properties={properties}
          areas={areas}
          leads={leads}
          demands={demands}
          isAr={isAr}
          canExport={canExport}
          seesPhones={seesPhones}
          onOpenList={openList}
          onConvertToProperty={handleConvertFromReport}
        />
      ) : (
        <>
          {catalogLiveError && (
            <div role="status" className="crm-props__notice crm-props__notice--danger">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>
                {isAr
                  ? 'تعذر تحميل كل الوحدات من قاعدة البيانات (صلاحية الحساب غير كافية أو الاتصال مقطوع) — القائمة الحالية غير مكتملة.'
                  : 'Could not load every listing from the database (insufficient account permission, or a lost connection) — this list is incomplete.'}
              </span>
              <Button variant="secondary" size="sm" onClick={() => window.location.reload()}>
                {isAr ? 'إعادة المحاولة' : 'Retry'}
              </Button>
            </div>
          )}
          {legacyCount > 0 && issueFilter !== 'legacy' && (
            <div role="status" className="crm-props__notice">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>
                {isAr
                  ? `${legacyCount} عقار فيهم بيانات من نموذج الإضافة القديم (صورة افتراضية أو سعر تقديري). راجعهم.`
                  : `${legacyCount} listings carry legacy template values (placeholder photo or sample price). Please review.`}
              </span>
              <Button variant="secondary" size="sm" onClick={() => { setIssueFilter('legacy'); setShowMoreFilters(true); }}>
                {isAr ? 'اعرضهم' : 'Show them'}
              </Button>
            </div>
          )}

          {/* Status tabs, then one row: search, type, area, sort, more filters */}
          <div className="crm-props__chips crm-props__status" role="group" aria-label={isAr ? 'حالة العرض' : 'Display status'}>
            <Chip pressed={statusFilter === 'all'} count={properties.length - trashCount} onClick={() => setStatusFilter('all')}>{isAr ? 'الكل' : 'All'}</Chip>
            {/* What needs the manager's decision comes first, with a warning tone */}
            {(approvalCount > 0 || statusFilter === 'approval') && (
              <Chip className="is-warn" pressed={statusFilter === 'approval'} count={approvalCount} onClick={() => setStatusFilter('approval')}>
                {canApprove ? (isAr ? 'مستنية موافقتك' : 'Awaiting your approval') : (isAr ? 'بانتظار موافقة المدير' : 'Awaiting approval')}
              </Chip>
            )}
            <Chip pressed={statusFilter === 'published'} count={activeCount} onClick={() => setStatusFilter('published')}>{isAr ? 'معروضة' : 'Live'}</Chip>
            {(exclusiveMap.size > 0 || exclusiveOnly) && (
              <Chip pressed={exclusiveOnly} count={exclusiveMap.size} onClick={() => setExclusiveOnly((v) => !v)}>{isAr ? 'حصرية' : 'Exclusive'}</Chip>
            )}
            <Chip pressed={statusFilter === 'hidden'} count={hiddenCount} onClick={() => setStatusFilter('hidden')}>{isAr ? 'مخفية / للمراجعة' : 'Hidden / to review'}</Chip>
            <Chip className={negotiationCount === 0 ? 'is-zero' : undefined} pressed={statusFilter === 'under_negotiation'} count={negotiationCount} onClick={() => setStatusFilter('under_negotiation')}>{isAr ? 'تحت التفاوض' : 'Negotiation'}</Chip>
            <Chip className={soldCount === 0 ? 'is-zero' : undefined} pressed={statusFilter === 'sold'} count={soldCount} onClick={() => setStatusFilter('sold')}>{isAr ? 'اتباعت' : 'Sold'}</Chip>
            {/* The trash is not a status to work in: kept at the far end, quiet */}
            <Chip className="crm-props__trash" icon={<Trash2 size={13} aria-hidden="true" />} pressed={statusFilter === 'trash'} count={trashCount} onClick={() => setStatusFilter('trash')}>{isAr ? 'المهملات' : 'Trash'}</Chip>
            {statusFilter === 'trash' && trashCount > 0 && !readOnly && (
              <Button size="sm" variant="ghost" icon={<Trash2 size={14} aria-hidden="true" />} onClick={handleEmptyTrash}>
                {isAr ? `فضّي المهملات (${trashCount})` : `Empty trash (${trashCount})`}
              </Button>
            )}
          </div>

          <div className="crm-props__filterbar">
            <label className="crm-props__search">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                aria-label={isAr ? 'بحث في العقارات' : 'Search listings'}
                placeholder={isAr ? 'اسم، كود، منطقة أو عنوان' : 'Title, code, area or address'}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </label>
            <PropertyFacetFilter
              types={facets.types}
              areas={facets.areas}
              total={properties.length - trashCount}
              typeFilter={typeFilter}
              areaFilter={areaFilter}
              onType={setTypeFilter}
              onArea={setAreaFilter}
              isAr={isAr}
            />
            <Select
              hideLabel
              label={isAr ? 'الترتيب' : 'Sort'}
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value)}
              options={Object.entries(SORTS).map(([value, o]) => ({ value, label: isAr ? o.ar : o.en }))}
            />
            <Button
              variant="secondary"
              size="sm"
              icon={<SlidersHorizontal size={15} aria-hidden="true" />}
              aria-expanded={showMoreFilters}
              aria-controls="crm-props-more"
              onClick={() => setShowMoreFilters((v) => !v)}
            >
              {isAr ? 'فلاتر أكتر' : 'More filters'}{moreFiltersOn ? ` (${moreFiltersCount})` : ''}
            </Button>
            {anyFilterOn && (
              <Button variant="ghost" size="sm" icon={<X size={15} aria-hidden="true" />} onClick={clearFilters}>
                {isAr ? 'امسح الفلاتر' : 'Clear'}
              </Button>
            )}
          </div>

          {showMoreFilters && (
            <Card padding="compact" id="crm-props-more" className="crm-props__more">
              {statusFilter !== 'trash' && (
                <Select
                  label={isAr ? 'اكتمال البيانات' : 'Data'}
                  value={readiness}
                  onChange={(e) => setReadiness(e.target.value)}
                  options={[
                    { value: 'all', label: `${isAr ? 'كل الوحدات' : 'Any'} (${readinessCounts.all})` },
                    { value: 'ready', label: `${isAr ? 'بياناتها كاملة' : 'Complete'} (${readinessCounts.ready})` },
                    { value: 'incomplete', label: `${isAr ? 'ناقصها بيانات' : 'Incomplete'} (${readinessCounts.incomplete})` }
                  ]}
                />
              )}
              <Select
                label={isAr ? 'ناقصه إيه' : 'Missing'}
                value={issueFilter}
                onChange={(e) => setIssueFilter(e.target.value)}
                options={[{ value: 'all', label: isAr ? 'أي حاجة' : 'Anything' }, ...Object.entries(ISSUES).map(([value, o]) => ({ value, label: isAr ? o.ar : o.en }))]}
              />
              {[
                ['priceMin', isAr ? 'السعر من' : 'Price from'],
                ['priceMax', isAr ? 'السعر لحد' : 'Price to'],
                ['sizeMin', isAr ? 'المساحة من (م²)' : 'Size from (m²)'],
                ['sizeMax', isAr ? 'المساحة لحد (م²)' : 'Size to (m²)']
              ].map(([key, label]) => (
                <Input
                  key={key}
                  label={label}
                  inputMode="numeric"
                  value={range[key] ? Number(range[key]).toLocaleString('en-US') : ''}
                  onChange={(e) => setRange((r) => ({ ...r, [key]: toLatinDigits(e.target.value).replace(/\D/g, '').slice(0, 12) }))}
                />
              ))}
              <Button variant="ghost" size="sm" icon={<X size={15} aria-hidden="true" />} onClick={clearFilters}>
                {isAr ? 'امسح الفلاتر' : 'Clear filters'}
              </Button>
            </Card>
          )}

          {selectedIds.length > 0 && (
            <ListingsBulkBar
              ids={selectedIds}
              properties={properties}
              issuesOf={issuesOf}
              areas={areas}
              isAr={isAr}
              onUpdateProperty={onUpdateProperty}
              triggerToast={triggerToast}
              onDone={() => setSelected(new Set())}
            />
          )}

          <p className="crm-props__count" aria-live="polite">
            {pageRows.length < filteredProperties.length
              ? (isAr ? `عارض ${pageRows.length} من ${filteredProperties.length} وحدة` : `Showing ${pageRows.length} of ${filteredProperties.length}`)
              : (isAr ? `${filteredProperties.length} وحدة` : `${filteredProperties.length} listings`)}
          </p>

          {/* Properties Table */}
          <div className="admin-table-wrapper">
            <table className="admin-data-table crm-props-table">
              <thead>
                <tr>
                  <th className="crm-prow__check">
                    <input
                      type="checkbox"
                      checked={allOnScreen}
                      disabled={readOnly || filteredProperties.length === 0}
                      onChange={(e) => toggleAll(e.target.checked)}
                      aria-label={isAr ? 'اختيار كل الظاهر' : 'Select all shown'}
                    />
                  </th>
                  <th>{isAr ? 'العقار' : 'Property'}</th>
                  <th>{isAr ? 'السعر' : 'Price'}</th>
                  <th>{isAr ? 'المساحة' : 'Size'}</th>
                  <th>{isAr ? 'الحالة' : 'Status'}</th>
                  <th>{isAr ? 'الإجراءات' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredProperties.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="crm-props__empty">
                      <EmptyState
                        icon={<Building size={22} />}
                        title={isAr ? 'مفيش عقارات بالفلتر ده' : 'No listings match'}
                        description={isAr ? 'غيّر الحالة أو النوع أو البحث.' : 'Change the status, type or search.'}
                      />
                    </td>
                  </tr>
                ) : (
                  pageRows.map((prop) => (
                    <PropertyTableRow
                      readOnly={readOnly}
                      key={prop.id}
                      prop={prop}
                      issues={issuesOf(prop)}
                      exclusive={exclusiveOf(prop)}
                      selected={selected.has(prop.id)}
                      onSelect={toggleOne}
                      isAr={isAr}
                      areas={areas}
                      handleStatusChange={handleStatusChange}
                      handleToggleVisibility={handleToggleVisibility}
                      handleOpenEdit={handleOpenEdit}
                      handleSoftDelete={handleSoftDelete}
                      handleRestore={handleRestore}
                      handlePermanentDelete={handlePermanentDelete}
                      onUpdateProperty={onUpdateProperty}
                      onFacebookPost={setFbPost}
                      onNotes={setNotesFor}
                      triggerToast={triggerToast}
                      setSlotEditing={setSlotEditing}
                      setOfferEditing={setOfferEditing}
                      setNotifierProperty={setNotifierProperty}
                      setNotifierEventType={setNotifierEventType}
                      syncIssue={unsyncedProperties[String(prop.id)] || null}
                      onRetrySync={readOnly ? undefined : retryPropertySync}
                      onDiscardLocal={cloudPropertyIds && !cloudPropertyIds.has(String(prop.id)) ? handleDiscardLocal : undefined}
                      onUploadInline={readOnly ? undefined : handleUploadInline}
                      inlineProgress={uploadingInline?.id === prop.id ? uploadingInline : null}
                      canApprove={canApprove && !readOnly}
                      meta={propMeta[String(prop.id)] || null}
                      onRequestReject={setRejecting}
                      potentialDuplicate={duplicatesMap.get(String(prop.id)) || null}
                      onMergeDuplicates={handleMergeDuplicates}
                    />
                  ))
                )}
              </tbody>
            </table>
          </div>
          {pageRows.length < filteredProperties.length && (
            <div className="crm-props__more-rows">
              <Button variant="secondary" onClick={() => setShown((n) => n + LIST_PAGE)}>
                {isAr
                  ? `اعرض ${Math.min(LIST_PAGE, filteredProperties.length - pageRows.length)} كمان`
                  : `Show ${Math.min(LIST_PAGE, filteredProperties.length - pageRows.length)} more`}
              </Button>
              <Button variant="ghost" onClick={() => setShown(filteredProperties.length)}>
                {isAr ? `اعرض الكل (${filteredProperties.length})` : `Show all (${filteredProperties.length})`}
              </Button>
            </div>
          )}
        </>
      )}

      {/* Add / Edit Modal */}
      {showAddModal && (
        <PropertyFormModal
          areas={areas}
          projects={projects}
          badgePresets={badgePresets}
          editingPropertyId={editingPropertyId}
          form={form}
          contactLead={linkedContactLead(form, leads)}
          saving={saving}
          canPublish={canApprove}
          handleAddCustomAmenity={handleAddCustomAmenity}
          handleDragLeave={handleDragLeave}
          handleDragOver={handleDragOver}
          handleDrop={handleDrop}
          handleFileUpload={handleFileUpload}
          handleRemoveCustomAmenity={handleRemoveCustomAmenity}
          handleRemoveImage={handleRemoveImage}
          handleSetPrimaryImage={handleSetPrimaryImage}
          handleSubmit={handleSubmit}
          handleUpdateCustomAmenity={handleUpdateCustomAmenity}
          isAr={isAr}
          isDraggingOver={isDraggingOver}
          isUploadingImages={isUploadingImages}
          setForm={setForm}
          setShowAddModal={setShowAddModal}
          draftAvailable={draftAvailable}
          onRestoreDraft={handleRestoreDraft}
          onDiscardDraft={handleDiscardDraft}
          setShowMapPicker={setShowMapPicker}
          uploadProgressText={uploadProgressText}
          teamMembers={teamMembers}
        />
      )}

      {/* 📍 Interactive GIS Rooftop Map Picker Modal */}
      {showMapPicker && (
        <InteractiveMapPickerModal
          isOpen={showMapPicker}
          onClose={() => setShowMapPicker(false)}
          initialCoordinates={form.coordinates || areaCenter(form.areaKey)}
          onConfirmCoordinates={(coords) => setForm(prev => ({ ...prev, coordinates: coords, locationExact: true }))}
          lang={lang}
          triggerToast={triggerToast}
        />
      )}

      {/* 💬 Smart WhatsApp Retargeting & Matched Leads Modal */}
      {notifierProperty && (
        <WhatsAppMatchNotifierModal
          isOpen={Boolean(notifierProperty)}
          onClose={() => setNotifierProperty(null)}
          property={notifierProperty}
          allProperties={properties}
          leads={leads}
          demands={demands}
          defaultEventType={notifierEventType}
          lang={lang}
          triggerToast={triggerToast}
        />
      )}
    </div>
  );
}
