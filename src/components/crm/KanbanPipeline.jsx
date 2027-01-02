import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { Building2, BarChart3, ChevronDown, ChevronUp, Columns3, Rows3, MessageSquare, ChevronRight, ChevronLeft, AlertTriangle, Search, ShieldAlert, TrendingUp, Users, ArrowLeft, ArrowRight, Zap, Filter, Plus, Sparkles, CheckCircle2, MapPin, Handshake, CheckCheck, PauseCircle, XCircle } from 'lucide-react';
import { useProperties } from '../../context/PropertiesContext';
import SiteVisitModal from './SiteVisitModal';
import FieldInspectionModal from './FieldInspectionModal';
import KanbanCard from './KanbanCard';
import './crm-kanban.css';
import { getAreas } from '../../utils/areasData';
import AreaOptions from '../common/AreaOptions';
import { EMPTY_KANBAN_FILTERS, hasActiveKanbanFilters, activeKanbanFilterCount, matchesKanbanFilters } from '../../utils/kanbanFilters';
import { formatWhatsAppPhone } from '../../utils/matchingEngine';
import { telHref } from '../../utils/telHref';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { leadScore, isOpenLead, isSellerLead, isAccountLead, duplicatesById, firstContactPatch, isSignupOnly, pipelineOverviewOf, phoneMatchesQuery } from '../../utils/crmLeadViews';
import { auditContactUse } from '../../utils/contactAudit';
import { normalizeArabicText } from '../../utils/semanticSearchEngine';
import { pipelineKind } from '../../utils/leadPipeline';
import { clientMessageFor } from '../../utils/clientMessage';
import { useOnline } from '../../hooks/useOnline';
import { boardColumnOf, stageOf, PROGRESS_STAGE_IDS, SHORT_STAGE_LABELS } from '../../utils/dealStages';
import LostReasonModal from './LostReasonModal';
import StageOutcomeModal from './StageOutcomeModal';
import StageDeliverableModal from './StageDeliverableModal';
import { validateStageTransition, HIGH_VALUE_DEAL_THRESHOLD, handoffToCrmTask } from '../../services/stateMachineEngine';
import { addTask, removeTask, updateTask } from '../../firebaseLazy';
import { isManagerRole, outcomeEntry, outcomesSinceEntry } from '../../utils/stageGate';
import { moveBlock, outcomeChoices, outcomeFields, saveStageMove, OUTCOME_OF_DELIVERABLE } from '../../utils/stageMove';
import { dueWhatsAppTask, markWhatsAppOpened } from '../../utils/pendingWhatsApp';
import { boardValue, STAGE_PROBABILITY } from '../../utils/commission';
import { useTasks } from '../../hooks/useTasks';
import { userDisplayName } from '../../utils/assignees';
import { KpiRow, KpiTile, Chip, Field, Input, useConfirm } from '../ui';
import { archivePrompt } from '../../utils/deleteConfirm';
import './kanban-redesign.css';
import './kanban-mobile.css';
import './kanban-decision.css';
import './client-card.css';
import { stageSinceMs, isStalled, daysLabel, shortMoney, moneyScale } from '../../utils/pipelineCards';
import { attentionOf, signalText, decisionList, attentionSummary, sortByAttention } from '../../utils/dealSignals';
import { leadSituation, listingByLead } from '../../utils/leadSituation';
import { completion, generatePlaybookTasksForStage, dayKeyFrom } from '../../utils/tasks';

const CARDS_PER_STAGE = 5;

const STAGE_ICONS = {
  new: Sparkles,
  contacted: CheckCircle2,
  site_visit: MapPin,
  negotiating: Handshake,
  closed: CheckCheck,
  inactive: PauseCircle,
  lost: XCircle
};

const stageIcon = (stageId) => {
  const Icon = STAGE_ICONS[stageId] || Sparkles;
  return <Icon size={15} aria-hidden="true" />;
};

// Seven columns: five steps ending in «إغلاق» (a lead in the old «توقيع وحجز» step sits there too), then
// غير متفاعل and خسارة. Same status ids as before (utils/dealStages).
const BASE_STAGES = [
  { id: 'new', title_ar: 'عملاء محتملين', title_en: 'Leads', color: 'var(--crm-info)', bg: 'var(--crm-info-soft)' },
  { id: 'contacted', title_ar: 'مؤهل (تأهيل الطلب)', title_en: 'Qualified', color: 'var(--crm-violet)', bg: 'var(--crm-violet-soft)' },
  { id: 'site_visit', title_ar: 'معاينة وزيارة', title_en: 'Meeting / viewing', color: 'var(--crm-accent-text)', bg: 'var(--crm-warn-soft)' },
  { id: 'negotiating', title_ar: 'تفاوض وعروض', title_en: 'Negotiation', color: 'var(--crm-warn)', bg: 'var(--crm-warn-soft)' },
  { id: 'closed', title_ar: 'إغلاق وحجز', title_en: 'Closed', color: 'var(--crm-positive)', bg: 'var(--crm-positive-soft)' },
  { id: 'inactive', title_ar: 'غير متفاعل', title_en: 'Unresponsive', color: 'var(--crm-muted)', bg: 'var(--crm-line)' },
  { id: 'lost', title_ar: 'خسارة', title_en: 'Lost', color: 'var(--crm-danger)', bg: 'var(--crm-danger-soft)' }
];
// The first five columns are steps forward; «next» and «back» only move inside them
const PROGRESS_COUNT = PROGRESS_STAGE_IDS.length;

// Seven stages tailored for seller / owner supply pipeline
const SELLER_COLUMNS = [
  { id: 'new', title_ar: 'عروض بيع جديدة', title_en: 'New listings', color: 'var(--crm-info)', bg: 'var(--crm-info-soft)' },
  { id: 'contacted', title_ar: 'مؤهل (تأكيد العقار)', title_en: 'Qualified (verified)', color: 'var(--crm-violet)', bg: 'var(--crm-violet-soft)' },
  { id: 'site_visit', title_ar: 'معاينة وتثمين', title_en: 'Inspection & valuation', color: 'var(--crm-accent-text)', bg: 'var(--crm-warn-soft)' },
  { id: 'negotiating', title_ar: 'معروض للبيع وتفاوض', title_en: 'Listed & negotiating', color: 'var(--crm-warn)', bg: 'var(--crm-warn-soft)' },
  { id: 'closed', title_ar: 'تم البيع بنجاح', title_en: 'Closed (sold)', color: 'var(--crm-positive)', bg: 'var(--crm-positive-soft)' },
  { id: 'inactive', title_ar: 'غير متفاعل', title_en: 'Unresponsive', color: 'var(--crm-muted)', bg: 'var(--crm-line)' },
  { id: 'lost', title_ar: 'تراجع المالك / خسارة', title_en: 'Lost / withdrawn', color: 'var(--crm-danger)', bg: 'var(--crm-danger-soft)' }
];
/** A lead's own stage names: an owner's card offers «معروض للبيع», not «تفاوض» */
const stagesOfLead = (lead) => (pipelineKind(lead) === 'seller' ? SELLER_COLUMNS : BASE_STAGES);
// Buyers / owners / investors / brokers chips: an owner is anyone who came to sell or value (isSellerLead)
const matchesType = (l, type) => {
  if (type === 'all') return true;
  if (type === 'broker') return l.type === 'broker' || l.clientType === 'broker' || l.details?.sellerRole === 'broker' || (Array.isArray(l.tags) && l.tags.includes('broker'));
  if (type === 'investor') return l.type === 'investor' || l.clientType === 'investor' || (Array.isArray(l.tags) && l.tags.includes('investor'));
  if (type === 'seller') return isSellerLead(l);
  // Someone who only registered an account has not said whether they buy or sell: their own list until they do
  if (type === 'account') return !isSellerLead(l) && isAccountLead(l);
  if (type === 'buyer') return !isSellerLead(l) && !isAccountLead(l) && l.type !== 'investor' && l.type !== 'broker';
  return l.type === type;
};

const PROPERTY_TYPE_NAMES = {
  apartment: 'شقة سكنية',
  retail: 'محل تجاري',
  villa: 'فيلا / تاون هاوس',
  office: 'مكتب / عيادة',
  land: 'قطعة أرض',
  building: 'عمارة كاملة',
  clinic: 'عيادة طبية',
  chalet: 'شاليه',
  commercial: 'تجاري (محلات ومعارض)',
  residential: 'سكني (شقق وفيلات)',
  administrative: 'مقر إداري / عيادة'
};

const AREA_NAMES = {
  thakafa: 'حي الثقافة',
  east: 'حي شرق',
  west: 'حي غرب',
  new_sohag: 'سوهاج الجديدة',
  corniche: 'كورنيش النيل',
  city: 'سيتي والشبان',
  kawthar: 'مدينة الكوثر',
  akhmeem: 'أخميم',
  tahta: 'طهطا',
  girga: 'جرجا',
  araba: 'عرابة أبيدوس'
};

// The same value the card's commission is worked out on. Unknown stays 0: no invented money in the totals
const getLeadBudget = boardValue;

export default function KanbanPipeline({
  leads = [],
  properties = [],
  onUpdateLead,
  canArchive = false,
  onDeleteLead,
  onOpenEditLead,
  onOpenLead,
  onAddLeadClick,
  lang = 'ar',
  triggerToast,
  activeRole = 'sales_agent',
  currentUser
}) {
  // Leads sharing a phone: the same person asking more than once shows up as several cards, so say so on each
  const sameNumber = useMemo(() => duplicatesById(leads), [leads]);
  const propertiesByLead = useMemo(() => listingByLead(properties, leads), [properties, leads]);
  const [draggedLeadId, setDraggedLeadId] = useState(null);
  const [dragOverStageId, setDragOverStageId] = useState(null);
  const [schedulingVisitLead, setSchedulingVisitLead] = useState(null);
  const [inspectionLead, setInspectionLead] = useState(null);
  // A lead dropped on «خسارة» asks why first
  const [lostFor, setLostFor] = useState(null);
  const [blockerModal, setBlockerModal] = useState(null);
  // Two separate pipelines: requests (buyers) and offers (owners and brokers), each with its own stages and card
  const [filterType, setFilterTypeState] = useState('buyer');
  const lastPipelineRef = useRef('buyer');
  const setFilterType = (next) => {
    if (['buyer', 'seller', 'all'].includes(next)) lastPipelineRef.current = next;
    setFilterTypeState(next);
    setAttentionIn(''); // the columns are other columns now
  };
  const isPhone = useMediaQuery('(max-width: 640px)');
  const { tasks: allTasks } = useTasks();
  const [phoneStage, setPhoneStage] = useState('new');
  // Columns read as an owner's pipeline when only owners or brokers are shown
  const [showEndColumns, setShowEndColumns] = useState(() => {
    try { return localStorage.getItem('oneline_kanban_end_cols') === '1'; } catch { return false; }
  });
  const toggleEndColumns = () => setShowEndColumns((prev) => {
    try { localStorage.setItem('oneline_kanban_end_cols', prev ? '0' : '1'); } catch { /* ignore */ }
    return !prev;
  });
  const BASE_OR_SELLER = (filterType === 'seller' || filterType === 'broker') ? SELLER_COLUMNS : BASE_STAGES;
  // On the desktop board, the merged "الكل" tab keeps buyer and owner leads on two separate sets of
  // columns — each worded for its own side — instead of one set of buyer-worded columns holding
  // both (a lead's own type badge alone wasn't enough: the column itself read as buyer-only).
  // Phone mode (one stage at a time, picked from BASE_OR_SELLER below) keeps its existing buyer-only
  // wording for "الكل" for now — a second, smaller fix if it also needs splitting.
  const isAllSplitView = !isPhone && filterType === 'all';
  const sidedStages = (list, kind) => (showEndColumns ? list : list.slice(0, PROGRESS_COUNT)).map((s) => ({ ...s, kind }));
  const PIPELINE_STAGES = isAllSplitView
    ? [...sidedStages(BASE_STAGES, 'buyer'), ...sidedStages(SELLER_COLUMNS, 'seller')]
    : (showEndColumns ? BASE_OR_SELLER : BASE_OR_SELLER.slice(0, PROGRESS_COUNT));
  // The column's own data key (buyer/seller "new" no longer collide in the split "الكل" view);
  // drag-and-drop still targets the plain stage id, which is the lead's real status value.
  const colKey = (stage) => (stage.kind ? `${stage.kind}:${stage.id}` : stage.id);
  const phoneStageId = BASE_OR_SELLER.some((st) => st.id === phoneStage) ? phoneStage : BASE_OR_SELLER[0].id;
  const [searchQuery, setSearchQuery] = useState('');
  const [kanbanFilters, setKanbanFilters] = useState(EMPTY_KANBAN_FILTERS);
  const [tempFilter, setTempFilter] = useState('all');
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [boardSort, setBoardSort] = useState('attention');
  // «محتاج قرار»: show only the deals that need a person today
  // '' = everyone, 'all' = on the whole board, otherwise the one column it was asked for in
  const [attentionIn, setAttentionIn] = useState('');
  const onlyAttention = attentionIn === 'all';
  const toggleAttention = (where) => setAttentionIn((v) => (v === where ? '' : where));
  const [collapsedStages, setCollapsedStages] = useState(() => {
    try {
      const saved = localStorage.getItem('oneline_kanban_collapsed_stages');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Each column shows the first few deals; "show all" opens the rest (per column, not saved)
  const [openStages, setOpenStages] = useState([]);
  const toggleStageOpen = (stageId) => setOpenStages((prev) => (prev.includes(stageId) ? prev.filter((id) => id !== stageId) : [...prev, stageId]));

  // Compact view: narrower columns and shorter cards, so more stages fit on one screen
  const [compact, setCompact] = useState(() => {
    try { return localStorage.getItem('oneline_kanban_compact') === '1'; } catch { return false; }
  });
  const toggleCompact = () => setCompact((prev) => {
    try { localStorage.setItem('oneline_kanban_compact', prev ? '0' : '1'); } catch { /* ignore storage error */ }
    return !prev;
  });

  // Executive summary toggle: collapsed by default so the Kanban board sits above the fold
  const [showExecutiveSummary, setShowExecutiveSummary] = useState(() => {
    try {
      const saved = localStorage.getItem('crm_kanban_exec_summary');
      return saved === '1';
    } catch {
      return false;
    }
  });
  const toggleExecutiveSummary = () => setShowExecutiveSummary((prev) => {
    try { localStorage.setItem('crm_kanban_exec_summary', prev ? '0' : '1'); } catch { /* storage unavailable */ }
    return !prev;
  });

  const saveCollapsed = (next) => {
    try { localStorage.setItem('oneline_kanban_collapsed_stages', JSON.stringify(next)); } catch { /* ignore storage error */ }
    return next;
  };
  const collapseAll = () => setCollapsedStages(saveCollapsed(PIPELINE_STAGES.map((st) => colKey(st))));
  const expandAll = () => setCollapsedStages(saveCollapsed([]));

  // A second scrollbar above the board, kept in sync, so wide boards scroll without going to the bottom
  const boardRef = useRef(null);
  const topBarRef = useRef(null);
  const topTrackRef = useRef(null);
  const [boardWidth, setBoardWidth] = useState(0);
  useEffect(() => {
    if (topTrackRef.current) topTrackRef.current.style.width = `${boardWidth}px`;
  }, [boardWidth]);
  useEffect(() => {
    const board = boardRef.current;
    if (!board || typeof ResizeObserver === 'undefined') return undefined;
    const measure = () => setBoardWidth(board.scrollWidth > board.clientWidth + 1 ? board.scrollWidth : 0);
    const ro = new ResizeObserver(measure);
    ro.observe(board);
    measure();
    return () => ro.disconnect();
  }, [collapsedStages, compact]);
  // The echo scroll on the other bar finds the positions already equal and stops there
  const syncScroll = (from, to) => {
    if (from && to && Math.abs(to.scrollLeft - from.scrollLeft) >= 1) to.scrollLeft = from.scrollLeft;
  };

  const toggleStageCollapse = (stageId) => {
    setCollapsedStages(prev => {
      const next = prev.includes(stageId) ? prev.filter(id => id !== stageId) : [...prev, stageId];
      try { localStorage.setItem('oneline_kanban_collapsed_stages', JSON.stringify(next)); } catch { /* ignore storage error */ }
      return next;
    });
  };

  const isAr = lang === 'ar';
  const confirm = useConfirm();

  const allAreas = useMemo(() => getAreas(), []);

  // Format and localize property type (returns null for general tags that duplicate the top card badge)
  const getLocalizedPropertyType = (typeKey) => {
    if (!typeKey) return null;
    const cleanKey = String(typeKey).trim().toLowerCase();
    if (cleanKey === 'buyer' || cleanKey === 'request' || cleanKey === 'lead' || cleanKey === 'seller') {
      return null;
    }
    if (PROPERTY_TYPE_NAMES[cleanKey]) {
      return isAr ? PROPERTY_TYPE_NAMES[cleanKey] : typeKey;
    }
    return typeKey;
  };

  // Format and localize area
  const getLocalizedArea = (areaKey) => {
    if (!areaKey) return isAr ? 'سوهاج' : 'Sohag';
    const cleanKey = String(areaKey).trim().toLowerCase();
    if (AREA_NAMES[cleanKey]) {
      return isAr ? AREA_NAMES[cleanKey] : areaKey;
    }
    const found = allAreas.find(a => a.id === cleanKey || a.id === areaKey);
    if (found) {
      return isAr ? (found.name_ar || found.label_ar) : (found.name_en || found.label_en);
    }
    // An unknown internal key (e.g. "new_area_2") must not reach the card as raw text
    return /^[a-z0-9_-]+$/i.test(String(areaKey)) ? (isAr ? 'سوهاج' : 'Sohag') : areaKey;
  };

  // Lead Type Badge. `lead.type` alone misses an owner/seller tagged another way (valuation,
  // seller_instant, details.sellerRole/askingPrice, a sell-portal source, …) — isSellerLead() is
  // the same check the buyer/seller counts and filters above already use, so the badge agrees with
  // them instead of calling a seller a "مشتري" under the merged "الكل" tab.
  const getLeadTypeBadge = (lead) => {
    const type = lead.type || 'buyer';
    switch (type) {
      case 'seller':
        return { label: isAr ? 'بائع (عرض عقار)' : 'Seller', bg: 'var(--crm-warn-soft)', color: 'var(--crm-warn)', border: 'var(--crm-warn-line)' };
      case 'account':
        return { label: isAr ? 'تسجيل حساب · لم يحدد' : 'Account only', bg: 'var(--crm-warn-soft)', color: 'var(--crm-warn)', border: 'var(--crm-warn-line)' };
      case 'investor':
        return { label: isAr ? 'مستثمر' : 'Investor', bg: 'var(--crm-violet-soft)', color: 'var(--crm-violet)', border: 'var(--crm-violet-line)' };
      case 'broker':
        return { label: isAr ? 'وسيط عقاري' : 'Broker', bg: 'var(--crm-info-soft)', color: 'var(--crm-info)', border: 'var(--crm-info-line)' };
      case 'buyer':
      default:
        if (isSellerLead(lead)) {
          return { label: isAr ? 'بائع (عرض عقار)' : 'Seller', bg: 'var(--crm-warn-soft)', color: 'var(--crm-warn)', border: 'var(--crm-warn-line)' };
        }
        return { label: isAr ? 'مشتري' : 'Buyer', bg: 'var(--crm-info-soft)', color: 'var(--crm-info)', border: 'var(--crm-info-line)' };
    }
  };

  // "More" menus are <details> disclosures: close them on outside click, Esc, or when the page
  // or board scrolls (the menu is pinned to the screen, so it would drift off its card)
  useEffect(() => {
    const closeAll = (e) => {
      document.querySelectorAll('.kb-more[open]').forEach((d) => {
        if (e.type === 'keydown' ? e.key === 'Escape' : !d.contains(e.target)) d.removeAttribute('open');
      });
    };
    document.addEventListener('click', closeAll);
    document.addEventListener('keydown', closeAll);
    document.addEventListener('scroll', closeAll, true);
    return () => {
      document.removeEventListener('click', closeAll);
      document.removeEventListener('keydown', closeAll);
      document.removeEventListener('scroll', closeAll, true);
    };
  }, []);

  // Opened menus sit on the screen next to their "…" button: below it when there is room,
  // above it otherwise, and never past the screen edges
  const placeMenu = (e) => {
    const details = e.currentTarget;
    if (!details.open) return;
    const menu = details.querySelector('.kb-menu');
    const btn = details.querySelector('summary');
    if (!menu || !btn) return;
    const r = btn.getBoundingClientRect();
    const h = menu.offsetHeight;
    const w = menu.offsetWidth;
    const gap = 6;
    const fitsBelow = r.bottom + gap + h <= window.innerHeight - 8;
    const top = fitsBelow ? r.bottom + gap : Math.max(8, r.top - gap - h);
    const left = Math.min(Math.max(8, isAr ? r.left : r.right - w), window.innerWidth - w - 8);
    menu.style.top = `${Math.round(top)}px`;
    menu.style.left = `${Math.round(left)}px`;
    menu.style.visibility = 'visible';
  };
  const boardOwners = useMemo(() => {
    const names = new Set();
    leads.forEach((l) => {
      if (l.isArchived) return;
      const o = l.ownerName || l.claimedBy || (l.assignedTo && l.assignedTo !== 'Unassigned' ? l.assignedTo : '');
      if (o) names.add(o);
    });
    return [...names].sort((a, b) => a.localeCompare(b, 'ar'));
  }, [leads]);

  const ownerOfLead = (l) => l.ownerName || l.claimedBy || (l.assignedTo && l.assignedTo !== 'Unassigned' ? l.assignedTo : '');

  const filteredLeads = useMemo(() => {
    return leads.filter(l => {
      // Archived (hidden test or duplicate) requests stay out of the board
      if (l.isArchived) return false;
      if (!matchesType(l, filterType)) return false;
      // A bare sign-up is not on the board: its own view, or a search, still finds it
      if (filterType !== 'account' && !searchQuery.trim() && isSignupOnly(l)) return false;
      if (tempFilter !== 'all' && (l.temperature || '') !== tempFilter) return false;
      if (ownerFilter === 'unassigned') {
        if (ownerOfLead(l)) return false;
      } else if (ownerFilter !== 'all') {
        if (ownerOfLead(l) !== ownerFilter) return false;
      }
      if (searchQuery.trim()) {
        const q = normalizeArabicText(searchQuery);
        const qDigits = q.replace(/\D/g, '');
        const nameMatch = normalizeArabicText(l.name).includes(q);
        const phoneMatch = [l.phone, l.whatsapp, l.altPhone].some((p) => phoneMatchesQuery(p, qDigits));
        const areaMatch = normalizeArabicText(l.area || l.details?.area || l.location).includes(q);
        const propTypeMatch = normalizeArabicText(l.propertyType || l.details?.propertyType).includes(q);
        if (!nameMatch && !phoneMatch && !areaMatch && !propTypeMatch) return false;
      }
      if (!matchesKanbanFilters(l, kanbanFilters, allAreas, getLeadBudget(l))) return false;
      return true;
    });
  }, [leads, filterType, tempFilter, ownerFilter, searchQuery, kanbanFilters, allAreas]);

  // On a phone the picked pill is the only place the stage's name shows: keep it in view
  const stagePickRef = useRef(null);
  useEffect(() => {
    stagePickRef.current?.querySelector('.is-on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [phoneStageId, filterType, isPhone]);

  // Clock for overdue calculations
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);

  // Auto-sync status of leads whose converted listing was rejected by management. `autoSyncedRef`
  // remembers which leads this tab already sent to «خسارة» so the effect never re-fires the same
  // write while the optimistic update is still in flight (every stage save on the board changes the
  // whole `leads` array reference, re-running this effect over every lead, every time) - that pile-up
  // of redundant onUpdateLead calls was freezing the UI on save.
  const autoSyncedRef = useRef(new Set());
  useEffect(() => {
    if (!onUpdateLead || !propertiesByLead) return;
    leads.forEach((l) => {
      if (l.status !== 'lost' && !autoSyncedRef.current.has(l.id)) {
        const prop = propertiesByLead.get(String(l.id));
        if (prop && (prop.approval === 'rejected' || prop.status === 'rejected')) {
          autoSyncedRef.current.add(l.id);
          onUpdateLead(l.id, {
            status: 'lost',
            lostReason: 'property_rejected',
            lostReasonDetails: 'تم رفض العقار من قِبل الإدارة',
            _bypassGate: true,
            _forceStage: true
          });
        }
      }
    });
  }, [leads, propertiesByLead, onUpdateLead]);

  // The column a client sits in: in the «الكل» view a buyer's «new» and an owner's «new» are two columns
  const columnKeyOf = useCallback((l) => (isAllSplitView ? `${isSellerLead(l) ? 'seller' : 'buyer'}:${boardColumnOf(l.status)}` : boardColumnOf(l.status)), [isAllSplitView]);
  // Which deals need a decision today, and the money sitting in them
  const attention = useMemo(() => attentionSummary(filteredLeads.filter(isOpenLead), { now, worth: getLeadBudget, columnOf: columnKeyOf }), [filteredLeads, now, columnKeyOf]);
  const decisions = useMemo(() => decisionList(filteredLeads.filter(isOpenLead), { now, worth: getLeadBudget, limit: 5 }), [filteredLeads, now]);

  const urgentIds = useMemo(() => new Set(decisions.slice(0, isPhone ? 2 : undefined).map((d) => d.lead.id)), [decisions, isPhone]);

  // Pre-grouped leads & metrics by stage in a single O(N) pass
  const { leadsByStage, stageStatsMap, totalActiveCount, endColumnsCount, weightedForecast, winRate } = useMemo(() => {
    const groups = {};
    const stats = {};
    let activeTotal = 0;
    let forecast = 0;
    let wonCount = 0;
    const initStages = isAllSplitView
      ? [...BASE_STAGES.map((s) => ({ ...s, kind: 'buyer' })), ...SELLER_COLUMNS.map((s) => ({ ...s, kind: 'seller' }))]
      : BASE_OR_SELLER;
    initStages.forEach((s) => {
      groups[colKey(s)] = [];
      stats[colKey(s)] = { count: 0, totalVolume: 0, budgetedCount: 0, unbudgetedCount: 0 };
    });
    filteredLeads.forEach((l) => {
      const rawStatus = l.status || 'new';
      const stId = boardColumnOf(rawStatus);
      const st = columnKeyOf(l);
      if ((attentionIn === 'all' || attentionIn === st) && !(isOpenLead(l) && attentionOf(l, { now, value: getLeadBudget(l) }))) return;
      if (!groups[st]) {
        groups[st] = [];
        stats[st] = { count: 0, totalVolume: 0, budgetedCount: 0, unbudgetedCount: 0 };
      }
      groups[st].push(l);
      stats[st].count += 1;
      if (rawStatus === 'closed') wonCount += 1;
      if (PROGRESS_STAGE_IDS.includes(stId)) activeTotal += 1;
      const b = getLeadBudget(l);
      stats[st].totalVolume += b;
      if (b > 0) {
        stats[st].budgetedCount += 1;
        // The same odds as the commission forecast and the reports
        if (isOpenLead(l)) forecast += b * (STAGE_PROBABILITY[stageOf(rawStatus)] || 0);
      } else {
        stats[st].unbudgetedCount += 1;
      }
    });
    Object.keys(groups).forEach((k) => {
      if (boardSort === 'value') {
        groups[k] = [...groups[k]].sort((a, b) => getLeadBudget(b) - getLeadBudget(a));
      } else if (boardSort === 'score') {
        groups[k] = [...groups[k]].sort((a, b) => leadScore(b).score - leadScore(a).score);
      } else if (boardSort === 'recent') {
        const ts = (x) => new Date(x.lastActivityAt || x.statusUpdatedAt || x.createdAt || 0).getTime() || 0;
        groups[k] = [...groups[k]].sort((a, b) => ts(b) - ts(a));
      } else {
        groups[k] = sortByAttention(groups[k], { now, worth: getLeadBudget });
      }
    });
    // Both sides of the «الكل» view (buyer:lost and seller:lost)
    const sum = (id) => Object.entries(stats).reduce((n, [k, v]) => (k === id || k.endsWith(`:${id}`) ? n + v.count : n), 0);
    const lostCount = sum('lost');
    const endCount = sum('inactive') + lostCount;
    const decided = wonCount + lostCount;
    return {
      leadsByStage: groups,
      stageStatsMap: stats,
      totalActiveCount: activeTotal,
      endColumnsCount: endCount,
      weightedForecast: Math.round(forecast),
      winRate: decided > 0 ? Math.round((wonCount / decided) * 100) : 0
    };
  }, [filteredLeads, BASE_OR_SELLER, isAllSplitView, columnKeyOf, attentionIn, now, boardSort]);

  const { leadsHasMore, leadsError, loadMoreLeads } = useProperties();
  const online = useOnline();
  // Only the newest clients are loaded: a count of them is «at least»
  const shown = (n) => (leadsHasMore !== false && n > 0 ? `${n}+` : n);
  // What each tab and chip holds, by the same rules as the board. Every open client is in exactly one of the first
  // five, so «الكل» is their sum. A bare sign-up is only in «حسابات جديدة», the one view that shows it
  const tabCounts = useMemo(() => {
    const c = { buyer: 0, seller: 0, investorOnly: 0, brokerOnly: 0, accountOnBoard: 0, all: 0, broker: 0, investor: 0, account: 0 };
    leads.forEach((l) => {
      if (!isOpenLead(l)) return;
      if (matchesType(l, 'account')) c.account += 1;
      if (isSignupOnly(l)) return;
      c.all += 1;
      if (matchesType(l, 'broker')) c.broker += 1;
      if (matchesType(l, 'investor')) c.investor += 1;
      if (matchesType(l, 'seller')) c.seller += 1;
      else if (matchesType(l, 'account')) c.accountOnBoard += 1;
      else if (matchesType(l, 'buyer')) c.buyer += 1;
      else if (l.type === 'broker') c.brokerOnly += 1;
      else c.investorOnly += 1;
    });
    return c;
  }, [leads]);
  const allIsMadeOf = [
    [tabCounts.buyer, 'مشتري', 'buyers'], [tabCounts.seller, 'مالك', 'owners'], [tabCounts.investorOnly, 'مستثمر', 'investors'],
    [tabCounts.brokerOnly, 'وسيط', 'brokers'], [tabCounts.accountOnBoard, 'لسه ما حدّدش', 'undecided']
  ].filter(([n]) => n > 0).map(([n, ar, en]) => `${n} ${lang === 'ar' ? ar : en}`).join(' + ');

  // Executive pipeline metrics overview. Open deals only (not won, lost or archived), counted the same way
  // as the dashboard, and once per phone — two open leads for the same number are an un-merged duplicate
  // (the same client's second form), not two real deals, and would otherwise inflate every total here.
  const pipelineOverview = useMemo(
    () => pipelineOverviewOf(filteredLeads, { worth: getLeadBudget, highValueAt: HIGH_VALUE_DEAL_THRESHOLD }),
    [filteredLeads]
  );

  // Drag & Drop + Unified Stage Transition Handlers
  const handleDragStart = (e, leadId) => {
    setDraggedLeadId(leadId);
    e.dataTransfer.setData('text/plain', leadId);
  };

  const handleDragEnd = () => {
    setDraggedLeadId(null);
    setDragOverStageId(null);
  };

  const handleDragOver = (e, stageId) => {
    e.preventDefault();
    if (stageId && dragOverStageId !== stageId) setDragOverStageId(stageId);
  };

  // Blocks a transition that is missing its mandatory deliverable, showing StageDeliverableModal instead
  const stageOk = (lead, targetStageId, waiting) => {
    const validation = validateStageTransition(lead, targetStageId, {
      userRole: activeRole,
      isFounderApproved: lead.isFounderApproved || activeRole === 'super_admin'
    });
    if (!validation.allowed) {
      setBlockerModal({ isOpen: true, blockerInfo: validation, lead, targetStageId, ...waiting });
      if (triggerToast) triggerToast(validation.missingDeliverable, 'error');
      return null;
    }
    return validation;
  };

  const me = { uid: currentUser?.uid, name: userDisplayName(currentUser) };
  // The latest copies, for an Undo tapped after the list has changed
  const latest = useRef({ leads, onUpdateLead });
  useEffect(() => { latest.current = { leads, onUpdateLead }; }, [leads, onUpdateLead]);
  // «حصل إيه؟»: a move waiting for the person to say what happened
  const [outcomeFor, setOutcomeFor] = useState(null);

  /** Saves a move (with the outcome a person gave), then says so. Nothing is announced or created when it is refused */
  const saveMove = async (lead, updates, { before = lead, entry = null, tasks = [], message, tone = 'success' }) => {
    const nowIso = new Date().toISOString();
    const { _logAction: happened, ...outcome } = entry ? outcomeFields(lead, entry) : {};
    const log = [updates._logAction, happened].filter(Boolean).join(' · ');
    const saved = await saveStageMove({
      lead,
      before,
      entry,
      tasks,
      updates: { statusUpdatedAt: nowIso, lastActivityAt: nowIso, ...outcome, ...updates, ...(log ? { _logAction: log } : {}) },
      onUpdateLead: (...args) => latest.current.onUpdateLead(...args),
      latest: (id) => latest.current.leads.find((l) => l.id === id),
      addTask,
      removeTask
    });
    if (!saved) return false;
    triggerToast?.(message, tone, { onUndo: async () => {
        if (await saved.undo() === 'moved') triggerToast?.(isAr ? 'العميل اتنقل تاني بعد الخطوة دي. ارجع في آخر نقلة بس.' : 'The client has moved again since. Only the latest move can be undone.', 'error');
      }, undoLabel: isAr ? 'تراجع' : 'Undo', duration: 6000 });
    return true;
  };

  /**
   * Moves a client, asking for what is missing first: the stage's requirement, then what happened with the client.
   * `before` is the client as saved; `lead` may also hold a requirement just filled in (extraUpdates).
   */
  const commitStageMove = (lead, targetStageId, { before = lead, extraUpdates = {}, entry = null, isBack = false } = {}) => {
    if (!lead || !onUpdateLead || !targetStageId || boardColumnOf(lead.status) === targetStageId) return false;
    if (targetStageId === 'lost') { setLostFor(lead); return false; }
    const candidate = entry ? { ...lead, ...outcomeFields(lead, entry) } : lead;
    const block = moveBlock(candidate, targetStageId, { isManager: isManagerRole(activeRole) });
    if (block.code === 'manager') { triggerToast?.(block.message, 'error'); return false; }
    const validation = stageOk(lead, targetStageId, { before, extraUpdates });
    if (!validation) return false;
    if (block.code === 'outcome') { setOutcomeFor({ lead, before, targetStageId, extraUpdates }); return false; }
    if (block.code) { triggerToast?.(block.message, 'error'); return false; }

    const stageObj = stagesOfLead(lead).find((s) => s.id === targetStageId);
    const stageTitle = isAr ? stageObj?.title_ar || targetStageId : stageObj?.title_en || targetStageId;
    return saveMove(lead, {
      status: targetStageId,
      ...(lead.status === 'lost' ? { lostReason: null, lostNote: null, lostAt: null } : {}),
      ...(validation.nextTask ? { latestHandoffTask: validation.nextTask } : {}),
      ...extraUpdates
    }, {
      before,
      entry,
      tasks: [handoffToCrmTask(validation.nextTask, lead, currentUser), ...(isBack ? [] : generatePlaybookTasksForStage(lead, targetStageId, currentUser))],
      message: isBack
        ? (isAr ? `رجع العميل لمرحلة «${stageTitle}»` : `Moved back to ${stageTitle}`)
        : (isAr ? `اتنقل العميل لمرحلة «${stageTitle}»` : `Lead moved to ${stageTitle}`),
      tone: isBack ? 'info' : 'success'
    });
  };

  const handleDrop = (e, targetStageId) => {
    e.preventDefault();
    const leadId = e.dataTransfer.getData('text/plain') || draggedLeadId;
    if (leadId) {
      const targetLead = leads.find((l) => l.id === leadId);
      commitStageMove(targetLead, targetStageId);
    }
    setDraggedLeadId(null);
    setDragOverStageId(null);
  };

  const handleMoveToNextStage = (lead) => {
    const list = stagesOfLead(lead);
    const currentIndex = list.findIndex((s) => s.id === boardColumnOf(lead.status));
    if (currentIndex >= 0 && currentIndex < PROGRESS_COUNT - 1) {
      commitStageMove(lead, list[currentIndex + 1].id);
    }
  };

  const handleMoveToPrevStage = (lead) => {
    const list = stagesOfLead(lead);
    const currentIndex = list.findIndex((s) => s.id === boardColumnOf(lead.status));
    if (currentIndex > 0 && currentIndex < PROGRESS_COUNT) {
      const prevStage = list[currentIndex - 1];
      commitStageMove(lead, prevStage.id, { isBack: true });
    }
  };

  const handleMoveToSpecificStage = (lead, targetStageId) => {
    commitStageMove(lead, targetStageId);
  };

  const handleDeleteLead = async (lead) => {
    if (!onDeleteLead || !lead) return;
    const ok = await confirm({
      title: isAr ? 'تأكيد حذف العميل' : 'Confirm Delete Lead',
      message: isAr
        ? `هل أنت متأكد من حذف العميل "${lead.name || 'بدون اسم'}" نهائياً؟ لا يمكن التراجع عن هذا الإجراء.`
        : `Permanently delete lead "${lead.name || 'Unnamed'}"? This cannot be undone.`,
      confirmLabel: isAr ? 'حذف نهائي' : 'Delete',
      tone: 'danger'
    });
    if (!ok) return;
    onDeleteLead(lead.id);
    triggerToast?.(isAr ? 'تم حذف العميل بنجاح من مسار المبيعات' : 'Lead deleted successfully', 'info');
  };

  // Test or duplicate deals: archived (hidden here and in the inbox, restorable from the leads table)
  const handleArchive = async (lead) => {
    if (!onUpdateLead) return;
    if (!(await confirm(archivePrompt({ name: lead.name, isAr })))) return;
    onUpdateLead(lead.id, { isArchived: true, lastActivityAt: new Date().toISOString() }, lead.version);
    triggerToast?.(isAr ? 'اتنقل للأرشيف واتخفى من المسار' : 'Archived', 'info', {
      onUndo: () => onUpdateLead(lead.id, { isArchived: false, lastActivityAt: new Date().toISOString() }, (lead.version || 0) + 1),
      undoLabel: isAr ? 'تراجع' : 'Undo',
      duration: 6000
    });
  };

  // One tap sets what an account-only client turned out to want; the card moves to that board
  const CLIENT_TYPES = [
    { id: 'buyer', ar: 'مشتري', en: 'Buyer' },
    { id: 'seller', ar: 'بائع / مالك', en: 'Seller' },
    { id: 'investor', ar: 'مستثمر', en: 'Investor' }
  ];
  const handleClassify = (lead, type) => {
    if (!onUpdateLead) return;
    const prev = lead.type || 'account';
    const label = CLIENT_TYPES.find((t) => t.id === type);
    onUpdateLead(lead.id, { type, lastActivityAt: new Date().toISOString() }, lead.version);
    triggerToast?.(isAr ? `اتحدّد: ${label?.ar || type}` : `Set to ${label?.en || type}`, 'success', {
      onUndo: () => onUpdateLead(lead.id, { type: prev, _undo: true, lastActivityAt: new Date().toISOString() }, (lead.version || 0) + 1),
      undoLabel: isAr ? 'تراجع' : 'Undo',
      duration: 6000
    });
  };

  // A call is logged the way the client file logs it: it counts as the first reply, closes the «اتصال» task
  // that was due, and the outcome is asked on the way back (CallOutcomePrompt, through auditContactUse)
  const onCallClick = (lead) => {
    auditContactUse(lead, 'call');
    if (!onUpdateLead) return;
    const at = new Date().toISOString();
    const today = dayKeyFrom();
    const dueTask = allTasks.find((t) => t.status === 'open' && String(t.leadId) === String(lead.id) && t.kind === 'call' && String(t.dueAt || '').slice(0, 10) <= today);
    const patch = firstContactPatch(lead, at) || { lastActivityAt: at };
    onUpdateLead(lead.id, { ...patch, _logAction: dueTask ? `اتصال بالعميل — اتقفلت مهمة: ${dueTask.title}` : 'اتصال بالعميل' }, lead.version);
    if (dueTask) updateTask(dueTask.id, completion(me));
  };
  const isMine = (l) => (l.ownerUid ? l.ownerUid === currentUser?.uid : ownerOfLead(l) === me.name);

  const onWhatsAppClick = (lead) => {
    auditContactUse(lead, 'whatsapp');
    // Opening WhatsApp is not a contact yet: «بعتّ الرسالة؟» asks on the way back (WhatsAppSentPrompt), and only
    // «أيوه» records it and closes the WhatsApp task that was due
    if (onUpdateLead) markWhatsAppOpened(lead, { task: dueWhatsAppTask(allTasks, lead.id, dayKeyFrom()) });
    // An owner gets an owner's message for his stage (valuation, exclusive contract…); a buyer gets a
    // buyer's message for his own stage (shortlist, viewing, negotiation…), not one flat request wording
    const text = clientMessageFor(lead, { agentName: userDisplayName(currentUser) }).msg;
    window.open(`https://wa.me/${formatWhatsAppPhone(lead.whatsapp || lead.phone || '')}?text=${encodeURIComponent(text)}`, '_blank');
  };

  return (
    <div className="kanban-pipeline-wrapper crm-kanban">
      {showExecutiveSummary && (
        <div className="crm-kanban__exec-summary">
          <KpiRow label={isAr ? 'ملخص المسار' : 'Pipeline summary'}>
            <KpiTile
              label={filterType === 'seller' ? (isAr ? 'عقارات معروضة نشطة' : 'Active listings') : (filterType === 'buyer' ? (isAr ? 'مشترين نشطين' : 'Active buyers') : (isAr ? 'إجمالي الصفقات المفتوحة' : 'Open deals'))}
              value={filteredLeads.filter(isOpenLead).length}
              hint={winRate > 0 ? (isAr ? `معدل الإغلاق ${winRate}%` : `${winRate}% win rate`) : (pipelineOverview.activeCount !== filteredLeads.filter(isOpenLead).length && isAr ? `${pipelineOverview.activeCount} عميل فريد` : undefined)}
              tone="info"
              icon={<Users size={16} />}
            />
            {filterType === 'account' ? (
            <KpiTile
              label={isAr ? 'لسه ما حدّدوش عايزين إيه' : 'Not decided yet'}
              value={filteredLeads.filter(isOpenLead).length}
              tone="warning"
              hint={isAr ? 'اتصل واسأل: شراء ولا بيع؟' : 'Call and ask: buy or sell?'}
              icon={<Building2 size={16} />}
            />
            ) : filterType === 'seller' ? (
            <KpiTile
              label={isAr ? 'قيمة العروض المعروضة' : 'Listed value'}
              value={moneyScale(pipelineOverview.supplyVol, isAr).value}
              digits={1}
              unit={moneyScale(pipelineOverview.supplyVol, isAr).unit}
              hint={weightedForecast > 0 ? (isAr ? `التوقع المرجّح: ${shortMoney(weightedForecast, true)} ج.م` : `Weighted: ${shortMoney(weightedForecast, false)}`) : undefined}
              emptyText={isAr ? 'مفيش أسعار متسجّلة' : 'No prices yet'}
              tone="primary"
              icon={<Building2 size={16} />}
            />
            ) : (
            <KpiTile
              label={isAr ? 'ميزانيات المشترين' : 'Buyers\' budgets'}
              value={moneyScale(pipelineOverview.totalVol, isAr).value}
              digits={1}
              unit={moneyScale(pipelineOverview.totalVol, isAr).unit}
              hint={weightedForecast > 0 ? (isAr ? `التوقع المرجّح: ${shortMoney(weightedForecast, true)} ج.م` : `Weighted: ${shortMoney(weightedForecast, false)}`) : undefined}
              emptyText={isAr ? 'مفيش ميزانيات متسجّلة' : 'No budgets yet'}
              tone="primary"
              icon={<TrendingUp size={16} />}
            />
            )}
            <KpiTile
              label={isAr ? 'محتاج قرار النهارده' : 'Needs a decision'}
              value={attention.count}
              tone={attention.danger > 0 ? 'danger' : attention.count > 0 ? 'warning' : 'success'}
              hint={attention.count > 0
                ? (attention.value > 0 ? (isAr ? `${shortMoney(attention.value, true)} ج.م معرّضة للضياع` : `${shortMoney(attention.value, false)} EGP at risk`) : (isAr ? 'اضغط تشوفهم' : 'Tap to see them'))
                : (isAr ? 'مفيش صفقة متأخرة' : 'Nothing is late')}
              icon={<AlertTriangle size={16} />}
              onClick={attention.count > 0 || onlyAttention ? () => toggleAttention('all') : undefined}
            />
            <KpiTile
              label={isAr ? 'صفقات كبيرة (5 مليون+)' : 'Large deals (5M+)'}
              value={pipelineOverview.highValue}
              tone="accent"
              icon={<ShieldAlert size={16} />}
            />
          </KpiRow>

          {/* The few deals to act on first — collapsible bar so the board stays above the fold */}
          {decisions.length > 0 && !onlyAttention && (
            <details className="kb-decide" aria-label={isAr ? 'قرارات النهارده' : 'Decisions for today'}>
              <summary className="kb-decide__title">
                <Zap size={15} aria-hidden="true" />
                <span>{isAr ? 'ابدأ بيهم النهارده' : 'Start with these today'}</span>
                <span className="kb-decide__count">{decisions.length}</span>
                {attention.count > decisions.length && (
                  <button type="button" className="kb-decide__all" onClick={(e) => { e.preventDefault(); setAttentionIn('all'); }}>
                    {isAr ? `تصفية الكل (${attention.count})` : `Filter all (${attention.count})`}
                  </button>
                )}
                <ChevronDown size={15} className="kb-decide__chev" aria-hidden="true" />
              </summary>
              <ul className="kb-decide__list">
                {decisions.map(({ lead, value, signal }) => (
                  <li key={lead.id} className={`kb-decide__row is-${signal.tone}`}>
                    <button
                      type="button"
                      className="kb-decide__main"
                      onClick={() => (onOpenLead ? onOpenLead(lead) : onOpenEditLead?.(lead))}
                      title={`${lead.name || ''} · ${signalText(signal, isAr)} · ${signal.next}`}
                    >
                      <span className="kb-decide__dot" aria-hidden="true" />
                      <span className="kb-decide__text">
                        <strong>{lead.name?.trim() || (isAr ? 'عميل بدون اسم' : 'Unnamed lead')}{value > 0 && <small> · <bdi>{shortMoney(value, isAr)}</bdi></small>}</strong>
                        <span className="kb-decide__sub">
                          <span className="kb-decide__sub-label">{signalText(signal, isAr)}</span>
                          <span className="kb-decide__sub-dot">·</span>
                          <span className="kb-decide__sub-next">{signal.next}</span>
                        </span>
                      </span>
                      {isAr ? <ArrowLeft size={15} aria-hidden="true" /> : <ArrowRight size={15} aria-hidden="true" />}
                    </button>
                    <button type="button" className="kb-decide__wa" onClick={() => onWhatsAppClick(lead)} aria-label={isAr ? `واتساب ${lead.name || ''}` : `WhatsApp ${lead.name || ''}`} title={isAr ? 'واتساب' : 'WhatsApp'}>
                      <MessageSquare size={15} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      {/* Unified Command Bar: Pipeline Switcher + Search/Controls */}
      <div className="kb-command-bar">
        <div className="kb-seg" role="tablist" aria-label={isAr ? 'مسار الصفقات' : 'Pipeline'}>
          <button
            type="button"
            role="tab"
            aria-selected={filterType === 'buyer'}
            className={`kb-seg__btn ${filterType === 'buyer' ? 'is-active' : ''}`}
            onClick={() => setFilterType('buyer')}
          >
            <span>{isAr ? 'المشترين' : 'Buyers'}</span>
            <b><bdi dir="ltr">{shown(tabCounts.buyer)}</bdi></b>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filterType === 'seller'}
            className={`kb-seg__btn is-seller ${filterType === 'seller' ? 'is-active' : ''}`}
            onClick={() => setFilterType('seller')}
          >
            <span>{isAr ? 'الملاك والعروض' : 'Sellers'}</span>
            <b><bdi dir="ltr">{shown(tabCounts.seller)}</bdi></b>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filterType === 'all'}
            title={allIsMadeOf}
            className={`kb-seg__btn ${filterType === 'all' ? 'is-active' : ''}`}
            onClick={() => setFilterType('all')}
          >
            <span>{isAr ? 'الكل' : 'All'}</span>
            <b><bdi dir="ltr">{shown(tabCounts.all)}</bdi></b>
          </button>
        </div>

        <div className="kb-filter-strip" role="group" aria-label={isAr ? 'تصفية سريعة' : 'Quick filters'}>
          <Chip
            pressed={onlyAttention}
            count={attention.count}
            className={attention.count > 0 ? 'kb-chip-count-warn' : undefined}
            onClick={() => toggleAttention('all')}
            icon={<AlertTriangle size={13} aria-hidden="true" />}
          >
            {isAr ? 'محتاج قرار' : 'Needs action'}
          </Chip>
          {(tabCounts.broker > 0 || filterType === 'broker') && (
            <Chip
              pressed={filterType === 'broker'}
              count={tabCounts.broker}
              onClick={() => setFilterType(filterType === 'broker' ? lastPipelineRef.current : 'broker')}
            >
              {isAr ? 'وسطاء' : 'Brokers'}
            </Chip>
          )}
          {(tabCounts.investor > 0 || filterType === 'investor') && (
            <Chip
              pressed={filterType === 'investor'}
              count={tabCounts.investor}
              onClick={() => setFilterType(filterType === 'investor' ? lastPipelineRef.current : 'investor')}
            >
              {isAr ? 'مستثمرين' : 'Investors'}
            </Chip>
          )}
          {(tabCounts.account > 0 || filterType === 'account') && (
            <Chip
              pressed={filterType === 'account'}
              count={tabCounts.account}
              onClick={() => setFilterType(filterType === 'account' ? lastPipelineRef.current : 'account')}
            >
              {isAr ? 'حسابات جديدة' : 'New accounts'}
            </Chip>
          )}
          <Chip
            pressed={showEndColumns}
            count={endColumnsCount}
            onClick={toggleEndColumns}
          >
            {isAr ? 'خسارة وراكد' : 'Lost & inactive'}
          </Chip>
          {leadsHasMore === null && !leadsError && (
            <span className="crm-kanban__note" role="status">
              {online
                ? (isAr ? 'بنحمّل باقي العملاء…' : 'Loading the other clients…')
                : (isAr ? `من غير نت: ${leads.length} عميل محفوظين على الجهاز` : `Offline: ${leads.length} clients saved on this device`)}
            </span>
          )}
          {(leadsHasMore || (leadsHasMore === null && leadsError)) && (
            <span className="crm-kanban__note" role="note">
              {isAr ? `محسوب على أحدث ${leads.length} عميل بس` : `Counted on the newest ${leads.length} clients only`}
              <button type="button" className="ui-btn ui-btn--secondary ui-btn--sm" onClick={() => loadMoreLeads()}>{isAr ? 'حمّل عملاء أقدم' : 'Load older clients'}</button>
            </span>
          )}
          {filterType === 'all' && allIsMadeOf.includes('+') && <span className="crm-kanban__note">{allIsMadeOf}</span>}
          {(hasActiveKanbanFilters(kanbanFilters) || tempFilter !== 'all' || ownerFilter !== 'all' || searchQuery.trim()) && (
            <button
              type="button"
              className="crm-kanban__show-all-btn"
              onClick={() => {
                setKanbanFilters(EMPTY_KANBAN_FILTERS);
                setTempFilter('all');
                setOwnerFilter('all');
                setSearchQuery('');
              }}
            >
              {isAr ? 'مسح الفلاتر ×' : 'Clear filters ×'}
            </button>
          )}
        </div>
        <div className="crm-kanban__layout" role="group" aria-label={isAr ? 'شكل العرض والبحث' : 'Layout and search'}>
          <label className="crm-kanban__search">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              aria-label={isAr ? 'بحث في الصفقات' : 'Search deals'}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isPhone ? (isAr ? 'بحث...' : 'Search...') : (isAr ? 'اسم أو تليفون...' : 'Name or phone...')}
            />
          </label>
          <label className="crm-kanban__sortby">
          <span>{isAr ? 'ترتيب' : 'Sort'}</span>
          <span className="ui-select-wrap">
          <select
            className="ui-select crm-kanban__sort"
            aria-label={isAr ? 'ترتيب البطاقات' : 'Sort cards'}
            value={boardSort}
            onChange={(e) => setBoardSort(e.target.value)}
          >
            <option value="attention">{isAr ? 'الأولوية' : 'Priority'}</option>
            <option value="value">{isAr ? 'الأعلى قيمة' : 'Highest value'}</option>
            <option value="score">{isAr ? 'الأعلى جدية' : 'Highest score'}</option>
            <option value="recent">{isAr ? 'الأحدث نشاطاً' : 'Most recent'}</option>
          </select>
          <ChevronDown className="ui-select-wrap__chev" size={14} aria-hidden="true" />
          </span>
          </label>
          {(() => {
            const totalActiveFilterCount = activeKanbanFilterCount(kanbanFilters) + (tempFilter !== 'all' ? 1 : 0) + (ownerFilter !== 'all' ? 1 : 0);
            return (
              <details className="kb-more crm-kanban__filter" onToggle={placeMenu}>
                <summary className="ui-chip" aria-label={isAr ? 'فلتر المسار' : 'Pipeline filters'}>
                  <Filter size={14} aria-hidden="true" />
                  <span className="kb-lbl">{isAr ? 'فلتر' : 'Filter'}</span>
                  {totalActiveFilterCount > 0 && (
                    <span className="ui-count">{totalActiveFilterCount}</span>
                  )}
                </summary>
                <div className="kb-menu kb-menu--filter">
                  <div className="kb-menu--filter__row">
                    <Field label={isAr ? 'الاهتمام' : 'Temp'} hideLabel>
                      <select
                        className="ui-select"
                        aria-label={isAr ? 'درجة الاهتمام' : 'Temperature'}
                        value={tempFilter}
                        onChange={(e) => setTempFilter(e.target.value)}
                      >
                        <option value="all">{isAr ? 'كل الحرارات' : 'Any temp'}</option>
                        <option value="hot">{isAr ? 'ساخن 🔥' : 'Hot'}</option>
                        <option value="warm">{isAr ? 'دافئ' : 'Warm'}</option>
                        <option value="cold">{isAr ? 'بارد' : 'Cold'}</option>
                      </select>
                    </Field>
                    <Field label={isAr ? 'المسؤول' : 'Agent'} hideLabel>
                      <select
                        className="ui-select"
                        aria-label={isAr ? 'المسؤول' : 'Agent'}
                        value={ownerFilter}
                        onChange={(e) => setOwnerFilter(e.target.value)}
                      >
                        <option value="all">{isAr ? 'كل المسؤولين' : 'All agents'}</option>
                        <option value="unassigned">{isAr ? 'من غير مسؤول' : 'Unassigned'}</option>
                        {boardOwners.map((name) => (
                          <option key={name} value={name}>{name}</option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  <Field label={isAr ? 'المنطقة' : 'Area'} hideLabel>
                    <select
                      className="ui-select"
                      value={kanbanFilters.areaId}
                      onChange={(e) => setKanbanFilters((f) => ({ ...f, areaId: e.target.value }))}
                    >
                      <option value="">{isAr ? 'كل المناطق' : 'All areas'}</option>
                      <AreaOptions areas={allAreas} isAr={isAr} />
                    </select>
                  </Field>
                  <div className="kb-menu--filter__row">
                    <Input
                      type="number" min="0" inputMode="numeric"
                      label={isAr ? 'أقل مساحة (م²)' : 'Min size (m²)'}
                      value={kanbanFilters.minSize}
                      onChange={(e) => setKanbanFilters((f) => ({ ...f, minSize: e.target.value }))}
                    />
                    <Input
                      type="number" min="0" inputMode="numeric"
                      label={isAr ? 'أعلى مساحة (م²)' : 'Max size (m²)'}
                      value={kanbanFilters.maxSize}
                      onChange={(e) => setKanbanFilters((f) => ({ ...f, maxSize: e.target.value }))}
                    />
                  </div>
                  <div className="kb-menu--filter__row">
                    <Input
                      type="number" min="0" inputMode="numeric"
                      label={isAr ? 'أقل سعر (ج.م)' : 'Min price (EGP)'}
                      value={kanbanFilters.minPrice}
                      onChange={(e) => setKanbanFilters((f) => ({ ...f, minPrice: e.target.value }))}
                    />
                    <Input
                      type="number" min="0" inputMode="numeric"
                      label={isAr ? 'أعلى سعر (ج.م)' : 'Max price (EGP)'}
                      value={kanbanFilters.maxPrice}
                      onChange={(e) => setKanbanFilters((f) => ({ ...f, maxPrice: e.target.value }))}
                    />
                  </div>
                  {totalActiveFilterCount > 0 && (
                    <button
                      type="button"
                      className="kb-menu--filter__clear"
                      onClick={() => {
                        setKanbanFilters(EMPTY_KANBAN_FILTERS);
                        setTempFilter('all');
                        setOwnerFilter('all');
                      }}
                    >
                      {isAr ? 'مسح الفلاتر' : 'Clear filters'}
                    </button>
                  )}
                </div>
              </details>
            );
          })()}
          <div className="crm-kanban__layout-desktop-only">
            <Chip pressed={compact} onClick={toggleCompact} icon={<Rows3 size={14} aria-hidden="true" />}>
              {isAr ? 'مضغوط' : 'Compact'}
            </Chip>
            {collapsedStages.length < PIPELINE_STAGES.length ? (
              <Chip onClick={collapseAll} icon={<Columns3 size={14} aria-hidden="true" />}>
                {isAr ? 'طي' : 'Collapse'}
              </Chip>
            ) : (
              <Chip onClick={expandAll} icon={<Columns3 size={14} aria-hidden="true" />}>
                {isAr ? 'فتح' : 'Expand'}
              </Chip>
            )}
          </div>
          <Chip pressed={showExecutiveSummary} onClick={toggleExecutiveSummary} icon={<BarChart3 size={14} aria-hidden="true" />}>
            <span className="kb-lbl">{isAr ? 'الملخص' : 'Summary'}</span>
          </Chip>
        </div>
      </div>

      {/* Quick Filter Strip */}

      {/* Quick drop bar when dragging a card and end columns (inactive / lost) are tucked away */}
      {!isPhone && !showEndColumns && draggedLeadId && (
        <div className="crm-kanban__drop-bar" role="region" aria-label={isAr ? 'إفلات سريع' : 'Quick drop'}>
          <div
            className={`crm-kanban__drop-zone is-inactive${dragOverStageId === 'inactive' ? ' is-dragover' : ''}`}
            onDragOver={(e) => handleDragOver(e, 'inactive')}
            onDragLeave={() => setDragOverStageId((prev) => (prev === 'inactive' ? null : prev))}
            onDrop={(e) => handleDrop(e, 'inactive')}
          >
            {isAr ? 'اسحب هنا لنقل الصفقة إلى «غير متفاعل»' : 'Drop here to mark Unresponsive'}
          </div>
          <div
            className={`crm-kanban__drop-zone is-lost${dragOverStageId === 'lost' ? ' is-dragover' : ''}`}
            onDragOver={(e) => handleDragOver(e, 'lost')}
            onDragLeave={() => setDragOverStageId((prev) => (prev === 'lost' ? null : prev))}
            onDrop={(e) => handleDrop(e, 'lost')}
          >
            {isAr ? 'اسحب هنا لتسجيل «خسارة» مع السبب' : 'Drop here to mark Lost'}
          </div>
        </div>
      )}

      {/* On a phone one stage fills the screen, picked from the row of stages above it */}
      {isPhone && (
        <div ref={stagePickRef} className="crm-kanban__stagepick" role="tablist" aria-label={isAr ? 'المراحل' : 'Stages'}>
          {BASE_OR_SELLER.map((st) => (
            <button key={st.id} type="button" role="tab" aria-selected={phoneStageId === st.id} className={phoneStageId === st.id ? 'is-on' : ''} onClick={() => setPhoneStage(st.id)}>
              {isAr ? st.title_ar : st.title_en}<b><bdi dir="ltr">{shown((leadsByStage[st.id] || []).length)}</bdi></b>
            </button>
          ))}
        </div>
      )}

      {/* Synced top horizontal scrollbar when board overflows */}
      {!isPhone && boardWidth > 0 && (
        <div
          ref={topBarRef}
          className="crm-kanban__topscroll"
          onScroll={() => syncScroll(topBarRef.current, boardRef.current)}
          aria-hidden="true"
        >
          <div ref={topTrackRef} />
        </div>
      )}

      {/* Kanban Stages Board */}
      <div
        ref={boardRef}
        className={`kanban-board-scroll-container${compact ? ' is-compact' : ''}${isPhone ? ' is-phone' : ''}`}
        onScroll={() => syncScroll(boardRef.current, topBarRef.current)}
        style={{
          display: 'grid',
          gridTemplateColumns: isPhone ? 'minmax(0, 1fr)' : PIPELINE_STAGES.map((s) => {
            if (collapsedStages.includes(colKey(s))) return '46px';
            const empty = !(leadsByStage[colKey(s)] || []).length;
            const first = s.id === 'new'; // its head also holds «+»
            if (compact) return empty ? `minmax(${first ? 190 : 135}px, 0.45fr)` : 'minmax(220px, 1fr)';
            return empty ? `minmax(${first ? 215 : 155}px, 0.5fr)` : 'minmax(276px, 1fr)';
          }).join(' ')
        }}
      >
        {(isPhone ? BASE_OR_SELLER.filter((st) => st.id === phoneStageId) : PIPELINE_STAGES).map((stage) => {
          const stageKey = colKey(stage);
          const isCollapsed = !isPhone && collapsedStages.includes(stageKey);
          const allStageLeads = leadsByStage[stageKey] || [];
          const isFilteringActive = Boolean(searchQuery.trim() || hasActiveKanbanFilters(kanbanFilters) || onlyAttention || attentionIn === stageKey);
          const isOpen = isFilteringActive || openStages.includes(stageKey);
          const stageLeads = isOpen ? allStageLeads : allStageLeads.slice(0, CARDS_PER_STAGE);
          const hiddenCount = allStageLeads.length - stageLeads.length;
          const { count, totalVolume, unbudgetedCount } = stageStatsMap[stageKey] || { count: 0, totalVolume: 0, unbudgetedCount: 0 };
          const isDragOver = dragOverStageId === stageKey;
          // A new client starts at the first stage (the lock opens the others), on the side the column belongs to
          const canAddHere = Boolean(onAddLeadClick) && stage.id === 'new' && filterType !== 'account';
          const addType = stage.kind || (['seller', 'broker', 'investor'].includes(filterType) ? filterType : 'buyer');
          const needAction = attention.byStage[stageKey]?.count || 0;

          if (isCollapsed) {
            return (
              <div
                key={stageKey}
                data-stage-id={stage.id}
                className={`kanban-stage-column is-collapsed${isDragOver ? ' is-dragover' : ''}`}
                onDragOver={(e) => handleDragOver(e, stageKey)}
                onDragLeave={() => setDragOverStageId((prev) => (prev === stageKey ? null : prev))}
                onDrop={(e) => handleDrop(e, stage.id)}
                onClick={() => toggleStageCollapse(stageKey)}
                title={isAr ? `انقر لتوسيع مرحلة "${stage.title_ar}" (${count} صفقات)` : `Click to expand "${stage.title_en}" (${count})`}
              >
                <button
                  type="button"
                  className="kanban-stage-collapse-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleStageCollapse(stageKey);
                  }}
                  title={isAr ? 'توسيع المرحلة' : 'Expand stage'}
                >
                  <ChevronRight size={14} style={{ transform: isAr ? 'rotate(180deg)' : 'none' }} />
                </button>

                <span className="kanban-stage-collapsed-count">
                  <bdi dir="ltr">{shown(count)}</bdi>
                </span>

                <div className="kanban-stage-collapsed-title">
                  {isAr ? stage.title_ar : stage.title_en}
                </div>
              </div>
            );
          }

          return (
            <div
              key={stageKey}
              data-stage-id={stage.id}
              className={`kanban-stage-column${isDragOver ? ' is-dragover' : ''}`}
              onDragOver={(e) => handleDragOver(e, stageKey)}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) {
                  setDragOverStageId((prev) => (prev === stageKey ? null : prev));
                }
              }}
              onDrop={(e) => handleDrop(e, stage.id)}
            >
              {/* Stage Header */}
              <div className="kanban-stage-header">
                <div className="kb-col-bar" data-stage-id={stage.id}>
                  <div className="kb-col-bar__start">
                    <span className="kb-col-bar__icon">{stageIcon(stage.id)}</span>
                    <h2 className="kanban-stage-title" title={isAr ? stage.title_ar : stage.title_en}>{isAr ? stage.title_ar : stage.title_en}</h2>
                    <span className="kanban-stage-count-pill"><bdi dir="ltr">{shown(count)}</bdi></span>
                  </div>
                  <div className="kanban-stage-actions">
                    {canAddHere && (
                      <button
                        type="button"
                        className="kb-col-bar__btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddLeadClick(addType);
                        }}
                        title={isAr ? 'إضافة صفقة جديدة' : 'Add deal'}
                        aria-label={isAr ? 'إضافة صفقة جديدة' : 'Add deal'}
                      >
                        <Plus size={14} aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      className="kb-col-bar__btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleStageCollapse(stageKey);
                      }}
                      title={isAr ? 'طي هذا العمود لتقليل العرض' : 'Collapse column'}
                      aria-label={isAr ? 'طي العمود' : 'Collapse'}
                    >
                      <ChevronLeft size={14} className={isAr ? '' : 'kb-flip-ltr'} aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <div className="kb-col-sub">
                  <span className="kanban-stage-volume-sub">
                    {totalVolume > 0 ? (
                      <>
                        <bdi>{shortMoney(totalVolume, isAr)}</bdi>{isAr ? ' ج.م' : ' EGP'}
                        {unbudgetedCount > 0 && (
                          <span className="kanban-stage-volume-note">
                            {isAr ? ` · ${unbudgetedCount} بدون ميزانية` : ` · ${unbudgetedCount} unbudgeted`}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="kanban-stage-volume-note">
                        {count > 0 ? (isAr ? 'بدون ميزانيات' : 'No budgets yet') : (isAr ? 'فاضية' : 'Empty')}
                      </span>
                    )}
                  </span>
                  {(needAction > 0 || attentionIn === stageKey) && (
                    <button type="button" className={`kb-colrisk${attentionIn === stageKey ? ' is-on' : ''}`} aria-pressed={attentionIn === stageKey} onClick={() => toggleAttention(stageKey)} title={isAr ? 'اعرض اللي محتاج قرار في العمود ده بس' : 'Show only this column\'s deals that need a decision'}>
                      <AlertTriangle size={11} aria-hidden="true" />
                      {isAr ? `${needAction} محتاج قرار` : `${needAction} need action`}
                    </button>
                  )}
                </div>
                <progress
                  className="kb-col-meter"
                  value={totalActiveCount > 0 ? Math.min(100, Math.round((count / totalActiveCount) * 100)) : 0}
                  max={100}
                  aria-label={isAr ? `نسبة المرحلة ${stage.title_ar}` : `${stage.title_en} share`}
                />
              </div>

              {/* Cards Container */}
              <div className="kanban-cards-container">
                {stageLeads.length === 0 ? (
                  <div className="kanban-drop-empty">
                    {isAr ? 'اسحب بطاقة عميل إلى هنا' : 'Drop leads here'}
                  </div>
                ) : (
                  stageLeads.map((lead) => {
                    const budget = getLeadBudget(lead);
                    const propTypeRaw = lead.propertyType || lead.details?.propertyType;
                    const areaRaw = lead.area || lead.details?.area || lead.details?.district || lead.location;
                    const propType = getLocalizedPropertyType(propTypeRaw);
                    const area = getLocalizedArea(areaRaw);
                    const typeBadge = getLeadTypeBadge(lead);
                    const sinceMs = stageSinceMs(lead);
                    const inStage = Number.isFinite(sinceMs) ? daysLabel(now - sinceMs, isAr) : '';
                    const stalled = isStalled(lead, now);
                    // One reason per deal, with the next step; replaces the separate overdue/stalled boxes
                    const signal = attentionOf(lead, { now, value: budget });
                    const isOverdue = signal?.tone === 'danger';
                    const linkedProp = propertiesByLead.get(String(lead.id)) || null;
                    const isPropRejected = linkedProp?.approval === 'rejected' || linkedProp?.status === 'rejected';
                    const situation = leadSituation(lead, linkedProp);

                    // The lead's own stage list (buyer or seller wording), not PIPELINE_STAGES: in the
                    // split "الكل" view that array holds both sides' "new"/"contacted"/... ids, and a
                    // plain id search would always resolve to whichever side comes first in the array.
                    const stageIndex = stagesOfLead(lead).findIndex(s => s.id === boardColumnOf(lead.status));

                    return (
                      <KanbanCard
                        key={lead.id}
                        lead={lead}
                        stage={stage}
                        stagesForLead={stagesOfLead(lead)}
                        stageIndex={stageIndex}
                        isAr={isAr}
                        now={now}
                        filterType={filterType}
                        budget={budget}
                        propType={propType}
                        area={area}
                        typeBadge={typeBadge}
                        inStage={inStage}
                        stalled={stalled}
                        signal={signal}
                        isOverdue={isOverdue}
                        isUrgent={urgentIds.has(lead.id)}
                        isPropRejected={isPropRejected}
                        situation={situation}
                        sameNumber={sameNumber}
                        ownerName={boardOwners.length > 1 && !(isPhone && isMine(lead)) ? ownerOfLead(lead) : ''}
                        noOwner={!ownerOfLead(lead)}
                        isDragging={draggedLeadId === lead.id}
                        onDragStart={handleDragStart}
                        onDragEnd={handleDragEnd}
                        onOpenLead={onOpenLead}
                        onOpenEditLead={onOpenEditLead}
                        onWhatsAppClick={onWhatsAppClick}
                        isPhone={isPhone}
                        callHref={isPhone ? telHref(lead.phone || lead.whatsapp) : ''}
                        onCallClick={onCallClick}
                        nextLabel={(isAr && SHORT_STAGE_LABELS[isSellerLead(lead) ? 'seller' : 'buyer'][stagesOfLead(lead)[stageIndex + 1]?.id]) || stagesOfLead(lead)[stageIndex + 1]?.[isAr ? 'title_ar' : 'title_en'] || ''}
                        onMoveToNextStage={handleMoveToNextStage}
                        onMoveToPrevStage={handleMoveToPrevStage}
                        onMoveToSpecificStage={handleMoveToSpecificStage}
                        onScheduleVisit={setSchedulingVisitLead}
                        onInspectLead={setInspectionLead}
                        onArchive={canArchive ? handleArchive : null}
                        onAskDelete={onDeleteLead ? handleDeleteLead : null}
                        onUpdateLead={onUpdateLead}
                        onClassify={handleClassify}
                        clientTypes={CLIENT_TYPES}
                        placeMenu={placeMenu}
                      />
                    );
                  })
                )}
                {(hiddenCount > 0 || (isOpen && allStageLeads.length > CARDS_PER_STAGE)) && (
                  <button
                    type="button"
                    className="kanban-stage-more"
                    aria-expanded={isOpen}
                    onClick={() => toggleStageOpen(stageKey)}
                  >
                    {isOpen ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
                    {isOpen
                      ? (isAr ? 'عرض أقل' : 'Show less')
                      : (isAr ? `عرض ${hiddenCount} كمان` : `Show ${hiddenCount} more`)}
                  </button>
                )}
                {canAddHere && stageLeads.length === 0 && (
                  <button
                    type="button"
                    className="kanban-col-add"
                    onClick={() => onAddLeadClick(addType)}
                    title={isAr ? 'إضافة صفقة جديدة' : 'Add deal'}
                    aria-label={isAr ? `إضافة صفقة في ${stage.title_ar}` : `Add deal to ${stage.title_en}`}
                  >
                    <Plus size={15} aria-hidden="true" />
                    <span>{isAr ? 'إضافة صفقة' : 'Add deal'}</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Schedule Visit Modal */}
      {schedulingVisitLead && (
        <SiteVisitModal
          isOpen={Boolean(schedulingVisitLead)}
          onClose={() => setSchedulingVisitLead(null)}
          lead={schedulingVisitLead}
          properties={properties}
          leads={leads}
          onUpdateLead={onUpdateLead}
          activeRole={activeRole}
          lang={lang}
          triggerToast={triggerToast}
        />
      )}

      {/* Field Inspection & Valuation Modal */}
      {inspectionLead && (
        <FieldInspectionModal
          isOpen={Boolean(inspectionLead)}
          onClose={() => setInspectionLead(null)}
          lead={inspectionLead}
          properties={properties}
          onSaveReport={onUpdateLead}
          lang={lang}
          triggerToast={triggerToast}
          currentUser={currentUser}
        />
      )}

      {/* 1Line OS Lost Reason Modal */}
      {lostFor && (
        <LostReasonModal
          lead={lostFor}
          isAr={isAr}
          onCancel={() => setLostFor(null)}
          onConfirm={({ lostReason, lostNote }) => {
            // The reason is what happened, so it is logged too when nothing else was in this stage
            const entry = outcomesSinceEntry(lostFor).length ? null : outcomeEntry('closed_reason', me, { reason: lostReason, note: lostNote });
            saveMove(lostFor, { status: 'lost', lostReason, lostNote, lostAt: new Date().toISOString() }, {
              entry, tone: 'info', message: isAr ? 'اتسجلت خسارة مع السبب' : 'Marked as lost'
            });
            setLostFor(null);
          }}
        />
      )}

      {outcomeFor && (
        <StageOutcomeModal
          lead={outcomeFor.lead}
          stageName={stagesOfLead(outcomeFor.lead).find((s) => s.id === outcomeFor.targetStageId)?.[isAr ? 'title_ar' : 'title_en'] || ''}
          choices={outcomeChoices(outcomeFor.lead, outcomeFor.targetStageId)}
          isAr={isAr}
          onCancel={() => setOutcomeFor(null)}
          onConfirm={(id, note) => {
            const { lead, before, targetStageId, extraUpdates } = outcomeFor;
            setOutcomeFor(null);
            commitStageMove(lead, targetStageId, { before, extraUpdates, entry: outcomeEntry(id, me, { note }) });
          }}
        />
      )}

      {blockerModal && (
        <StageDeliverableModal
          key={blockerModal.blockerInfo.deliverableKey}
          isOpen={blockerModal.isOpen}
          blockerInfo={blockerModal.blockerInfo}
          lead={blockerModal.lead}
          onClose={() => setBlockerModal(null)}
          onOpenDeliverableAction={(lead) => onOpenLead?.(lead)}
          onCompleteDeliverable={(targetLead, key, fields) => {
            const { targetStageId, before, extraUpdates } = blockerModal;
            setBlockerModal(null);
            if (targetStageId) {
              const lead = { ...targetLead, ...fields };
              // The report, the offer or the price just written is what happened: it is not asked again
              const need = moveBlock(lead, targetStageId, { isManager: isManagerRole(activeRole) }).code === 'outcome';
              const happened = outcomeChoices(lead, targetStageId).includes(OUTCOME_OF_DELIVERABLE[key]) ? OUTCOME_OF_DELIVERABLE[key] : '';
              commitStageMove(lead, targetStageId, { before, extraUpdates: { ...extraUpdates, ...fields, _logAction: [extraUpdates?._logAction, fields._logAction].filter(Boolean).join(' · ') }, entry: need && happened ? outcomeEntry(happened, me) : null });
            } else {
              onUpdateLead?.(targetLead.id, fields, targetLead.version);
            }
          }}
        />
      )}
    </div>
  );
}
