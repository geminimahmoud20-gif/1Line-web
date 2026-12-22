import { useState, useMemo, useEffect, useRef } from 'react';
import { Building2, BarChart3, ChevronDown, ChevronUp, Columns3, Rows3, MessageSquare, Calendar, Car, Clock, Edit3, Trash2, ChevronRight, ChevronLeft, AlertTriangle, Search, FolderOpen, MoreHorizontal, ShieldAlert, TrendingUp, Users, Archive, Hourglass, CopyPlus, ArrowLeft, ArrowRight, Zap, FileText, Filter, Plus, Flame, Phone, Wallet, Sparkles, CheckCircle2, MapPin, Handshake, CheckCheck, PauseCircle, XCircle } from 'lucide-react';
import SiteVisitModal from './SiteVisitModal';
import FieldInspectionModal from './FieldInspectionModal';
import './crm-kanban.css';
import { getAreas } from '../../utils/areasData';
import AreaOptions from '../common/AreaOptions';
import { EMPTY_KANBAN_FILTERS, hasActiveKanbanFilters, activeKanbanFilterCount, matchesKanbanFilters } from '../../utils/kanbanFilters';
import { formatWhatsAppPhone } from '../../utils/matchingEngine';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { leadScore, isOpenLead, isSellerLead, isAccountLead, duplicatesById, pipelineOverviewOf, phoneMatchesQuery, firstContactPatch } from '../../utils/crmLeadViews';
import { auditContactUse } from '../../utils/contactAudit';
import { normalizeArabicText } from '../../utils/semanticSearchEngine';
import { pipelineKind, askingPriceOf } from '../../utils/leadPipeline';
import { ownerMessageFor } from '../../utils/ownerMessages';
import { clientRoleOf } from '../../utils/clientRole';
import { boardColumnOf, PROGRESS_STAGE_IDS } from '../../utils/dealStages';
import LostReasonModal from './LostReasonModal';
import StageDeliverableModal from './StageDeliverableModal';
import { validateStageTransition, HIGH_VALUE_DEAL_THRESHOLD, handoffToCrmTask } from '../../services/stateMachineEngine';
import { addTask } from '../../firebaseLazy';
import { formatPhoneNumber } from '../../utils/crmNoteSanitizer';
import { PageHeader, KpiRow, KpiTile, Chip, Button, Field, Input, useConfirm } from '../ui';
import { archivePrompt } from '../../utils/deleteConfirm';
import './kanban-redesign.css';
import './kanban-mobile.css';
import './kanban-decision.css';
import './client-card.css';
import { stageSinceMs, isStalled, daysLabel, shortMoney, moneyScale, STALE_DAYS, relativeTimeLabel } from '../../utils/pipelineCards';
import PhoneText from './PhoneText';
import { attentionOf, decisionList, attentionSummary, sortByAttention, BIG_DEAL } from '../../utils/dealSignals';
import { leadSituation, listingByLead } from '../../utils/leadSituation';
import { generatePlaybookTasksForStage } from '../../utils/tasks';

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

const leadInitials = (name) => {
  const clean = String(name || '').trim();
  if (!clean) return '؟';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return clean.slice(0, 2).toUpperCase();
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

export default function KanbanPipeline({
  leads = [],
  properties = [],
  onUpdateLead,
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
    if (next === 'buyer' || next === 'seller') lastPipelineRef.current = next;
    setFilterTypeState(next);
  };
  const isPhone = useMediaQuery('(max-width: 640px)');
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
  const PIPELINE_STAGES = showEndColumns ? BASE_OR_SELLER : BASE_OR_SELLER.slice(0, PROGRESS_COUNT);
  const phoneStageId = BASE_OR_SELLER.some((st) => st.id === phoneStage) ? phoneStage : BASE_OR_SELLER[0].id;
  const [searchQuery, setSearchQuery] = useState('');
  const [kanbanFilters, setKanbanFilters] = useState(EMPTY_KANBAN_FILTERS);
  const [tempFilter, setTempFilter] = useState('all');
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [boardSort, setBoardSort] = useState('attention');
  // «محتاج قرار»: show only the deals that need a person today
  const [onlyAttention, setOnlyAttention] = useState(false);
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

  // Executive summary toggle: can collapse KPI cards and decisions strip to give board full height
  const [showExecutiveSummary, setShowExecutiveSummary] = useState(() => {
    try {
      const saved = localStorage.getItem('crm_kanban_exec_summary');
      return saved !== null ? saved === '1' : true;
    } catch {
      return true;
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
  const collapseAll = () => setCollapsedStages(saveCollapsed(PIPELINE_STAGES.map((st) => st.id)));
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

  // Extract lead budget
  const getLeadBudget = (lead) => {
    // An owner's value is the price he asks, wherever it was saved
    const asked = isSellerLead(lead) ? askingPriceOf(lead) : 0;
    if (asked > 0) return asked;
    const b = lead.details?.budget || lead.budget || lead.details?.expectedPrice || lead.expectedPrice;
    if (b) {
      const num = parseInt(String(b).replace(/[^0-9]/g, ''));
      if (!isNaN(num) && num > 0) return num;
    }
    if (lead.estimatedAvg) return lead.estimatedAvg;
    // Unknown budget stays 0 — the old 2,500,000 default inflated stage totals with invented money
    return 0;
  };

  // Lead Type Badge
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

  // Which deals need a decision today, and the money sitting in them
  const attention = useMemo(() => attentionSummary(filteredLeads.filter(isOpenLead), { now, worth: getLeadBudget, columnOf: (l) => boardColumnOf(l.status) }), [filteredLeads, now]);
  const decisions = useMemo(() => decisionList(filteredLeads.filter(isOpenLead), { now, worth: getLeadBudget, limit: 5 }), [filteredLeads, now]);

  // Pre-grouped leads & metrics by stage in a single O(N) pass
  const { leadsByStage, stageStatsMap, totalActiveCount, endColumnsCount, weightedForecast, winRate } = useMemo(() => {
    const STAGE_WEIGHT = { new: 0.1, contacted: 0.25, site_visit: 0.45, negotiating: 0.75, closed: 1 };
    const groups = {};
    const stats = {};
    let activeTotal = 0;
    let forecast = 0;
    BASE_OR_SELLER.forEach((s) => {
      groups[s.id] = [];
      stats[s.id] = { count: 0, totalVolume: 0, budgetedCount: 0, unbudgetedCount: 0 };
    });
    filteredLeads.forEach((l) => {
      if (onlyAttention && !attentionOf(l, { now, value: getLeadBudget(l) })) return;
      const st = boardColumnOf(l.status);
      if (!groups[st]) {
        groups[st] = [];
        stats[st] = { count: 0, totalVolume: 0, budgetedCount: 0, unbudgetedCount: 0 };
      }
      groups[st].push(l);
      stats[st].count += 1;
      if (PROGRESS_STAGE_IDS.includes(st)) activeTotal += 1;
      const b = getLeadBudget(l);
      stats[st].totalVolume += b;
      if (b > 0) {
        stats[st].budgetedCount += 1;
        if (STAGE_WEIGHT[st] && st !== 'closed') {
          forecast += b * STAGE_WEIGHT[st];
        }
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
    const endCount = (stats.inactive?.count || 0) + (stats.lost?.count || 0);
    const wonCount = stats.closed?.count || 0;
    const lostCount = stats.lost?.count || 0;
    const decided = wonCount + lostCount;
    return {
      leadsByStage: groups,
      stageStatsMap: stats,
      totalActiveCount: activeTotal,
      endColumnsCount: endCount,
      weightedForecast: Math.round(forecast),
      winRate: decided > 0 ? Math.round((wonCount / decided) * 100) : 0
    };
  }, [filteredLeads, BASE_OR_SELLER, onlyAttention, now, boardSort]);

  // Clients who only registered an account: counted apart so none is forgotten
  const accountCount = useMemo(() => leads.filter((l) => !l.isArchived && isOpenLead(l) && matchesType(l, 'account')).length, [leads]);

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

  const STAGE_DEFAULT_OUTCOMES = {
    contacted: { id: 'reached', ar: 'تم التواصل والتأهيل' },
    site_visit: { id: 'viewing_set', ar: 'تم تحديد موعد معاينة' },
    negotiating: { id: 'offer', ar: 'تقديم عرض وتفاوض' },
    closed: { id: 'agreed', ar: 'اتفاق وحجز' }
  };

  // Blocks a transition that is missing its mandatory deliverable, showing StageDeliverableModal instead
  const stageOk = (lead, targetStageId) => {
    const validation = validateStageTransition(lead, targetStageId, {
      userRole: activeRole,
      isFounderApproved: lead.isFounderApproved || activeRole === 'super_admin'
    });
    if (!validation.allowed) {
      setBlockerModal({ isOpen: true, blockerInfo: validation, lead });
      if (triggerToast) triggerToast(validation.missingDeliverable, 'error');
      return null;
    }
    return validation;
  };

  const commitStageMove = (lead, targetStageId, { extraUpdates = {}, isBack = false, toastMsg = '' } = {}) => {
    if (!lead || !targetStageId || boardColumnOf(lead.status) === targetStageId) return false;
    if (targetStageId === 'lost') { setLostFor(lead); return false; }
    const validation = stageOk(lead, targetStageId);
    if (!validation) return false;
    if (!onUpdateLead) return false;

    const prevStageId = lead.status || 'new';
    const defOutcome = !isBack ? STAGE_DEFAULT_OUTCOMES[targetStageId] : null;
    let outcomePatch = {};
    if (defOutcome && !lead.outcomes?.some((o) => o.id === defOutcome.id)) {
      const entry = {
        id: defOutcome.id,
        at: new Date().toISOString(),
        by: String(currentUser?.uid || ''),
        n: String(currentUser?.displayName || 'مسؤول المبيعات').slice(0, 40)
      };
      outcomePatch = {
        outcomes: [...(lead.outcomes || []), entry].slice(-30),
        lastOutcome: defOutcome.id,
        lastOutcomeAt: entry.at
      };
    }

    const stageObj = stagesOfLead(lead).find((s) => s.id === targetStageId);
    const stageTitle = isAr ? stageObj?.title_ar || targetStageId : stageObj?.title_en || targetStageId;
    const nowIso = new Date().toISOString();

    const updates = {
      status: targetStageId,
      statusUpdatedAt: nowIso,
      lastActivityAt: nowIso,
      ...outcomePatch,
      ...(prevStageId === 'lost' ? { lostReason: null, lostNote: null, lostAt: null } : {}),
      ...extraUpdates
    };
    if (validation.nextTask) {
      updates.latestHandoffTask = validation.nextTask;
      const crmTask = handoffToCrmTask(validation.nextTask, lead, currentUser);
      if (crmTask) addTask(crmTask).catch(() => {});
    }
    if (!isBack) {
      const playbookTasks = generatePlaybookTasksForStage(lead, targetStageId, currentUser);
      if (playbookTasks.length > 0) {
        playbookTasks.forEach((pt) => { addTask(pt).catch(() => {}); });
      }
    }

    onUpdateLead(lead.id, updates, lead.version);

    if (triggerToast) {
      triggerToast(
        toastMsg || (isAr ? `تم نقل العميل بنجاح إلى مرحلة ${stageTitle}` : `Lead moved to ${stageTitle}`),
        isBack ? 'info' : 'success',
        {
          onUndo: () => {
            const undoAt = new Date().toISOString();
            onUpdateLead(lead.id, { status: prevStageId, statusUpdatedAt: undoAt, _undo: true, lastActivityAt: undoAt }, (lead.version || 0) + 1);
          },
          undoLabel: isAr ? 'تراجع' : 'Undo',
          duration: 6000
        }
      );
    }
    return true;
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
      commitStageMove(lead, prevStage.id, {
        isBack: true,
        toastMsg: isAr ? `تم إرجاع العميل إلى مرحلة: ${prevStage.title_ar}` : `Moved back to ${prevStage.title_en}`
      });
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

  const onWhatsAppClick = (lead) => {
    const cleanPhone = (lead.whatsapp || lead.phone || '').replace(/[^0-9]/g, '');
    const propTitle = getLocalizedPropertyType(lead.propertyType || lead.details?.propertyType);
    const areaTitle = getLocalizedArea(lead.area || lead.details?.area || lead.location);
    auditContactUse(lead, 'whatsapp');
    const contactPatch = firstContactPatch(lead);
    if (contactPatch && onUpdateLead) onUpdateLead(lead.id, contactPatch, lead.version);
    // An owner gets an owner's message for his stage (valuation, exclusive contract…), not a buyer's request wording
    const requestSummary = propTitle ? `${propTitle} في ${areaTitle}` : `طلبكم العقاري في ${areaTitle}`;
    const text = isSellerLead(lead)
      ? ownerMessageFor(lead, { areaName: areaTitle, propTypeName: propTitle || (isAr ? 'العقار' : 'property') }).msg
      : isAr
      ? `مرحباً أ. ${lead.name || 'العميل الكريم'}، معك مستشار شركة 1Line للحلول العقارية بسوهاج بخصوص ${requestSummary}. يسعدنا تزويدك بالتفاصيل.`
      : `Hello ${lead.name || ''}, this is 1Line Real Estate following up on your request${propTitle ? ` for ${propTitle}` : ''} in ${areaTitle}.`;
    window.open(`https://wa.me/${formatWhatsAppPhone(cleanPhone)}?text=${encodeURIComponent(text)}`, '_blank');
  };

  const handleScheduleVisit = (leadId, visitDetails) => {
    const lead = leads.find((l) => l.id === leadId);
    const visitPatch = {
      siteVisit: visitDetails,
      followUp: `معاينة مجدولة يوم ${visitDetails.visitDate} الساعة ${visitDetails.visitTime}`
    };
    if (lead && boardColumnOf(lead.status) !== 'site_visit') {
      const moved = commitStageMove(lead, 'site_visit', { extraUpdates: visitPatch });
      if (!moved && onUpdateLead) {
        onUpdateLead(leadId, { ...visitPatch, lastActivityAt: new Date().toISOString() }, lead.version);
      }
    } else if (onUpdateLead && lead) {
      onUpdateLead(leadId, { ...visitPatch, lastActivityAt: new Date().toISOString() }, lead.version);
    }
  };

  return (
    <div className="kanban-pipeline-wrapper crm-kanban">
      <PageHeader
        title={isAr ? 'مسار الصفقات' : 'Pipeline'}
        description={isAr ? 'اسحب الصفقة من مرحلة لمرحلة، أو افتحها علشان تسجّل مكالمة.' : 'Drag a deal between stages, or open it to log a call.'}
        actions={
          <div className="crm-kanban__head-actions">
            {onAddLeadClick && (
              <Button size="sm" icon={<Plus size={15} aria-hidden="true" />} onClick={onAddLeadClick}>
                {isAr ? 'صفقة جديدة' : 'New deal'}
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={toggleExecutiveSummary}
              icon={<BarChart3 size={15} aria-hidden="true" />}
            >
              {showExecutiveSummary
                ? (isAr ? 'إخفاء الملخص' : 'Hide summary')
                : (isAr ? 'إظهار الملخص' : 'Show summary')}
            </Button>
          </div>
        }
      />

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
              onClick={attention.count > 0 || onlyAttention ? () => setOnlyAttention((v) => !v) : undefined}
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
                  <button type="button" className="kb-decide__all" onClick={(e) => { e.preventDefault(); setOnlyAttention(true); }}>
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
                      title={`${lead.name || ''} · ${signal.label} · ${signal.next}`}
                    >
                      <span className="kb-decide__dot" aria-hidden="true" />
                      <span className="kb-decide__text">
                        <strong>{lead.name?.trim() || (isAr ? 'عميل بدون اسم' : 'Unnamed lead')}{value > 0 && <small> · <bdi>{shortMoney(value, isAr)}</bdi></small>}</strong>
                        <span className="kb-decide__sub">
                          <span className="kb-decide__sub-label">{signal.label}{signal.days ? (isAr ? ` (${signal.days} يوم)` : ` (${signal.days}d)`) : ''}</span>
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

      {/* 🚀 Dual Pipeline Selector: Buyers vs Sellers */}
      <div className="crm-kanban__pipeline-selector" role="tablist" aria-label={isAr ? 'مسار الصفقات' : 'Pipeline'}>
        <button
          type="button"
          role="tab"
          aria-selected={filterType === 'buyer'}
          className={`crm-kanban__pipeline-tab ${filterType === 'buyer' ? 'is-active' : ''}`}
          onClick={() => setFilterType('buyer')}
        >
          <span className="pipeline-tab__icon">🎯</span>
          <div className="pipeline-tab__info">
            <span className="pipeline-tab__title">{isAr ? 'مسار صفقات المشترين' : 'Buyer Deals Pipeline'}</span>
            <span className="pipeline-tab__desc">{isAr ? 'تأهيل المشترين، المعاينات الميدانية، التفاوض وحجز الوحدات' : 'Qualification, viewings, negotiation & deposit'}</span>
          </div>
          <span className="pipeline-tab__badge">
            {leads.filter((l) => isOpenLead(l) && matchesType(l, 'buyer')).length} {isAr ? 'صفقة' : 'deals'}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={filterType === 'seller'}
          className={`crm-kanban__pipeline-tab is-seller ${filterType === 'seller' ? 'is-active' : ''}`}
          onClick={() => setFilterType('seller')}
        >
          <span className="pipeline-tab__icon">🏠</span>
          <div className="pipeline-tab__info">
            <span className="pipeline-tab__title">{isAr ? 'مسار توريد العقارات (الملاك والبائعين)' : 'Property Supply Pipeline (Sellers)'}</span>
            <span className="pipeline-tab__desc">{isAr ? 'عروض البيع، معاينة وتثمين العقار، العقد الحصري، تم البيع' : 'New listings, valuation, exclusive contract & sold'}</span>
          </div>
          <span className="pipeline-tab__badge">
            {leads.filter((l) => isOpenLead(l) && matchesType(l, 'seller')).length} {isAr ? 'عقار' : 'listings'}
          </span>
        </button>
      </div>

      <div className="crm-kanban__toolbar">
        <div className="crm-kanban__views" role="group" aria-label={isAr ? 'تصفية الصفقات' : 'Filter deals'}>
          <Chip
            pressed={onlyAttention}
            count={attention.count}
            onClick={() => setOnlyAttention((v) => !v)}
            icon={<AlertTriangle size={14} aria-hidden="true" />}
          >
            {isAr ? 'محتاج قرار بس' : 'Needs a decision'}
          </Chip>
          {leads.filter((l) => isOpenLead(l) && matchesType(l, 'broker')).length > 0 && (
            <Chip
              pressed={filterType === 'broker'}
              count={leads.filter((l) => isOpenLead(l) && matchesType(l, 'broker')).length}
              onClick={() => setFilterType(filterType === 'broker' ? 'seller' : 'broker')}
            >
              {isAr ? 'وسطاء' : 'Brokers'}
            </Chip>
          )}
          {leads.filter((l) => isOpenLead(l) && matchesType(l, 'investor')).length > 0 && (
            <Chip
              pressed={filterType === 'investor'}
              count={leads.filter((l) => isOpenLead(l) && matchesType(l, 'investor')).length}
              onClick={() => setFilterType(filterType === 'investor' ? 'seller' : 'investor')}
            >
              {isAr ? 'مستثمرين' : 'Investors'}
            </Chip>
          )}
          {(accountCount > 0 || filterType === 'account') && (
            <Chip
              pressed={filterType === 'account'}
              count={accountCount}
              onClick={() => setFilterType(filterType === 'account' ? 'seller' : 'account')}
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
          {filterType !== 'all' ? (
            <button
              type="button"
              className="crm-kanban__show-all-btn"
              onClick={() => setFilterType('all')}
              title={isAr ? 'عرض كل الصفقات دون فرز بالمسار' : 'Show all'}
            >
              {isAr ? `عرض الكل (${leads.filter((l) => isOpenLead(l)).length})` : `All (${leads.filter((l) => isOpenLead(l)).length})`}
            </button>
          ) : (
            <Chip pressed onClick={() => setFilterType(lastPipelineRef.current)}>
              {isAr ? 'الكل معروض (انقر للعودة للمسار)' : 'Showing all (click to exit)'}
            </Chip>
          )}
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
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              aria-label={isAr ? 'بحث في الصفقات' : 'Search deals'}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isAr ? 'اسم أو تليفون...' : 'Name or phone...'}
            />
          </label>
          <select
            className="ui-select crm-kanban__sort"
            aria-label={isAr ? 'ترتيب البطاقات' : 'Sort cards'}
            value={boardSort}
            onChange={(e) => setBoardSort(e.target.value)}
          >
            <option value="attention">{isAr ? 'ترتيب: الأولوية' : 'Sort: Priority'}</option>
            <option value="value">{isAr ? 'الأعلى قيمة' : 'Highest value'}</option>
            <option value="score">{isAr ? 'الأعلى جدية' : 'Highest score'}</option>
            <option value="recent">{isAr ? 'الأحدث نشاطاً' : 'Most recent'}</option>
          </select>
          {/* Columns to toggle only exist in the desktop board; the phone view already shows one stage at a time */}
          <div className="crm-kanban__layout-desktop-only">
            <Chip pressed={compact} onClick={toggleCompact} icon={<Rows3 size={14} aria-hidden="true" />}>
              {isAr ? 'عرض مضغوط' : 'Compact'}
            </Chip>
            {collapsedStages.length < PIPELINE_STAGES.length ? (
              <Chip onClick={collapseAll} icon={<Columns3 size={14} aria-hidden="true" />}>
                {isAr ? 'طي الأعمدة' : 'Collapse all'}
              </Chip>
            ) : (
              <Chip onClick={expandAll} icon={<Columns3 size={14} aria-hidden="true" />}>
                {isAr ? 'فتح الأعمدة' : 'Expand all'}
              </Chip>
            )}
          </div>
          {(() => {
            const totalActiveFilterCount = activeKanbanFilterCount(kanbanFilters) + (tempFilter !== 'all' ? 1 : 0) + (ownerFilter !== 'all' ? 1 : 0);
            return (
              <details className="kb-more crm-kanban__filter" onToggle={placeMenu}>
                <summary className="ui-chip" aria-label={isAr ? 'فلتر المسار' : 'Pipeline filters'}>
                  <Filter size={14} aria-hidden="true" />
                  {isAr ? 'فلتر' : 'Filter'}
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
        </div>
      </div>

      {/* Interactive 5-stage funnel progress bar */}
      <div className="crm-kanban__funnel" role="navigation" aria-label={isAr ? 'توزيع مراحل البيع' : 'Stage funnel'}>
        {BASE_OR_SELLER.slice(0, PROGRESS_COUNT).map((st) => {
          const stCount = stageStatsMap[st.id]?.count || 0;
          const pct = totalActiveCount > 0 ? Math.round((stCount / totalActiveCount) * 100) : 0;
          return (
            <button
              key={st.id}
              type="button"
              className="crm-kanban__funnel-step"
              data-stage-id={st.id}
              onClick={() => {
                if (isPhone) {
                  setPhoneStage(st.id);
                } else {
                  if (collapsedStages.includes(st.id)) toggleStageCollapse(st.id);
                  const col = boardRef.current?.querySelector(`[data-stage-id="${st.id}"]`);
                  col?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
                }
              }}
              title={isAr ? `انتقل إلى ${st.title_ar} (${stCount})` : `Jump to ${st.title_en} (${stCount})`}
            >
              <span className="crm-kanban__funnel-name">{isAr ? st.title_ar : st.title_en}</span>
              <span className="crm-kanban__funnel-nums">
                <b>{stCount}</b>
                <small>{pct}%</small>
              </span>
            </button>
          );
        })}
      </div>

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
        <div className="crm-kanban__stagepick" role="tablist" aria-label={isAr ? 'المراحل' : 'Stages'}>
          {BASE_OR_SELLER.map((st) => (
            <button key={st.id} type="button" role="tab" aria-selected={phoneStageId === st.id} className={phoneStageId === st.id ? 'is-on' : ''} onClick={() => setPhoneStage(st.id)}>
              {isAr ? st.title_ar : st.title_en}<b>{(leadsByStage[st.id] || []).length}</b>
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
            if (collapsedStages.includes(s.id)) return '50px';
            const empty = !(leadsByStage[s.id] || []).length;
            if (compact) return empty ? 'minmax(145px, 0.55fr)' : 'minmax(205px, 1fr)';
            return empty ? 'minmax(195px, 0.65fr)' : 'minmax(255px, 1fr)';
          }).join(' ')
        }}
      >
        {(isPhone ? BASE_OR_SELLER.filter((st) => st.id === phoneStageId) : PIPELINE_STAGES).map((stage) => {
          const isCollapsed = !isPhone && collapsedStages.includes(stage.id);
          const allStageLeads = leadsByStage[stage.id] || [];
          const isFilteringActive = Boolean(searchQuery.trim() || hasActiveKanbanFilters(kanbanFilters) || onlyAttention);
          const isOpen = isFilteringActive || openStages.includes(stage.id);
          const stageLeads = isOpen ? allStageLeads : allStageLeads.slice(0, CARDS_PER_STAGE);
          const hiddenCount = allStageLeads.length - stageLeads.length;
          const { count, totalVolume, unbudgetedCount } = stageStatsMap[stage.id] || { count: 0, totalVolume: 0, unbudgetedCount: 0 };
          const isDragOver = dragOverStageId === stage.id;

          if (isCollapsed) {
            return (
              <div
                key={stage.id}
                data-stage-id={stage.id}
                className={`kanban-stage-column is-collapsed${isDragOver ? ' is-dragover' : ''}`}
                onDragOver={(e) => handleDragOver(e, stage.id)}
                onDragLeave={() => setDragOverStageId((prev) => (prev === stage.id ? null : prev))}
                onDrop={(e) => handleDrop(e, stage.id)}
                onClick={() => toggleStageCollapse(stage.id)}
                title={isAr ? `انقر لتوسيع مرحلة "${stage.title_ar}" (${count} صفقات)` : `Click to expand "${stage.title_en}" (${count})`}
              >
                <button
                  type="button"
                  className="kanban-stage-collapse-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleStageCollapse(stage.id);
                  }}
                  title={isAr ? 'توسيع المرحلة' : 'Expand stage'}
                >
                  <ChevronRight size={14} style={{ transform: isAr ? 'rotate(180deg)' : 'none' }} />
                </button>

                <span className="kanban-stage-collapsed-count">
                  {count}
                </span>

                <div className="kanban-stage-collapsed-title">
                  {isAr ? stage.title_ar : stage.title_en}
                </div>
              </div>
            );
          }

          return (
            <div
              key={stage.id}
              data-stage-id={stage.id}
              className={`kanban-stage-column${isDragOver ? ' is-dragover' : ''}`}
              onDragOver={(e) => handleDragOver(e, stage.id)}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) {
                  setDragOverStageId((prev) => (prev === stage.id ? null : prev));
                }
              }}
              onDrop={(e) => handleDrop(e, stage.id)}
            >
              {/* Stage Header */}
              <div className="kanban-stage-header">
                <div className="kb-col-bar" data-stage-id={stage.id}>
                  <div className="kb-col-bar__start">
                    <span className="kb-col-bar__icon">{stageIcon(stage.id)}</span>
                    <h2 className="kanban-stage-title">{isAr ? stage.title_ar : stage.title_en}</h2>
                    <span className="kanban-stage-count-pill">{count}</span>
                  </div>
                  <div className="kanban-stage-actions">
                    {onAddLeadClick && (
                      <button
                        type="button"
                        className="kb-col-bar__btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddLeadClick();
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
                        toggleStageCollapse(stage.id);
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
                  {attention.byStage[stage.id]?.count > 0 && (
                    <button type="button" className="kb-colrisk" onClick={() => setOnlyAttention(true)} title={isAr ? 'اعرض اللي محتاج قرار بس' : 'Show only deals that need a decision'}>
                      <AlertTriangle size={11} aria-hidden="true" />
                      {isAr ? `${attention.byStage[stage.id].count} محتاج قرار` : `${attention.byStage[stage.id].count} need action`}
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

                    const stageIndex = PIPELINE_STAGES.findIndex(s => s.id === boardColumnOf(lead.status));
                    const closeMenu = (e) => e.currentTarget.closest('details')?.removeAttribute('open');
                    const leadName = lead.name?.trim() || (isAr ? 'عميل بدون اسم' : 'Unnamed lead');

                    // Neutral card (audit DEF-10): the stage colour lives only on the column rule;
                    // state that needs attention is a single icon line, not another coloured box.
                    return (
                      <article
                        key={lead.id}
                        draggable
                        onDragStart={(e) => handleDragStart(e, lead.id)}
                        onDragEnd={handleDragEnd}
                        onClick={(e) => {
                          if (e.target.closest('button, a, details, summary, input, select')) return;
                          if (onOpenLead) onOpenLead(lead);
                          else onOpenEditLead?.(lead);
                        }}
                        data-stage={stage.id}
                        className={`kb-card animate-fadeIn ${draggedLeadId === lead.id ? 'is-dragging' : ''} ${isOverdue ? 'is-overdue' : ''}${signal ? ` has-signal is-${signal.tone}` : ''}`}
                        aria-label={`${leadName} — ${isAr ? stage.title_ar : stage.title_en}`}
                      >
                        <div className="kb-card-head">
                          <span className="kb-avatar" data-stage={stage.id} aria-hidden="true">
                            {leadInitials(leadName)}
                          </span>
                          <div className="kb-card-identity">
                            <button
                              type="button"
                              className="kb-name"
                              onClick={() => (onOpenLead ? onOpenLead(lead) : onOpenEditLead?.(lead))}
                              title={isAr ? 'فتح المعاينة السريعة للعميل' : 'Open lead'}
                            >
                              {leadName}
                            </button>
                            <p className="kb-meta">
                              {propType && (
                                <>
                                  <span>{propType}</span>
                                  <span aria-hidden="true">·</span>
                                </>
                              )}
                              <span>{area}</span>
                              {(() => {
                                const rawSize = lead.details?.minSize || lead.details?.size || lead.size;
                                const rawFin = lead.details?.financing || lead.financing;
                                const finLabel = rawFin === 'cash' || rawFin === 'كاش'
                                  ? (isAr ? 'كاش' : 'Cash')
                                  : (rawFin === 'installments' || rawFin === 'تقسيط' ? (isAr ? 'تقسيط' : 'Installments') : '');
                                return (
                                  <>
                                    {rawSize && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span>{rawSize} {isAr ? 'م²' : 'm²'}</span>
                                      </>
                                    )}
                                    {finLabel && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span>{finLabel}</span>
                                      </>
                                    )}
                                  </>
                                );
                              })()}
                              {pipelineKind(lead) !== 'seller' && (
                                <><span aria-hidden="true" className="kb-meta-score-sep">·</span><span className="kb-meta-score" title={leadScore(lead).reasons.join(' • ')}>{isAr ? `اهتمام ${leadScore(lead).score}%` : `${leadScore(lead).score}% score`}</span></>
                              )}
                            </p>
                          </div>

                          <details className="kb-more" onToggle={placeMenu}>
                            <summary className="kb-btn kb-btn--icon kb-card-menu-btn" aria-label={isAr ? 'إجراءات أخرى' : 'More actions'}>
                              <MoreHorizontal size={15} aria-hidden="true" />
                            </summary>
                            <div className="kb-menu">
                              <button type="button" onClick={(e) => { closeMenu(e); setInspectionLead(lead); }}>
                                <FileText size={14} aria-hidden="true" />
                                <span>{lead.siteVisitReport ? (isAr ? 'عرض تقرير الفحص والتثمين 📋' : 'View Inspection Report') : (isAr ? 'استمارة الفحص الميداني والتثمين 📋' : 'Field Inspection & Valuation 📋')}</span>
                              </button>
                              {stageIndex >= 0 && stageIndex < PROGRESS_COUNT - 1 && (
                                <button type="button" onClick={(e) => { closeMenu(e); handleMoveToNextStage(lead); }}>
                                  {isAr ? <ChevronLeft size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                                  {isAr ? `انقل لـ«${stagesOfLead(lead)[stageIndex + 1].title_ar}»` : `Move to ${stagesOfLead(lead)[stageIndex + 1].title_en}`}
                                </button>
                              )}
                              {/* Direct Jump To Any Stage (excluding current and next-stage which has its own button above) */}
                              <div className="kb-menu-header">
                                <span className="kb-menu-header-label">
                                  {isAr ? 'نقل مباشر إلى مرحلة:' : 'Direct Move to:'}
                                </span>
                                {stagesOfLead(lead)
                                  .filter((s, idx) => s.id !== boardColumnOf(lead.status) && !(stageIndex >= 0 && stageIndex < PROGRESS_COUNT - 1 && idx === stageIndex + 1))
                                  .map((targetStage) => (
                                  <button
                                    key={targetStage.id}
                                    type="button"
                                    onClick={(e) => {
                                      closeMenu(e);
                                      handleMoveToSpecificStage(lead, targetStage.id);
                                    }}
                                  >
                                    <span className="kb-menu-dot" data-stage-id={targetStage.id} aria-hidden="true" />
                                    <span>{isAr ? targetStage.title_ar : targetStage.title_en}</span>
                                  </button>
                                ))}
                              </div>

                              <button type="button" onClick={(e) => { closeMenu(e); setSchedulingVisitLead(lead); }}>
                                <Car size={14} aria-hidden="true" />{isAr ? 'حجز موعد معاينة' : 'Schedule visit'}
                              </button>
                              {onOpenEditLead && (
                                <button type="button" onClick={(e) => { closeMenu(e); onOpenEditLead(lead); }}>
                                  <Edit3 size={14} aria-hidden="true" />{isAr ? 'تعديل البيانات' : 'Edit'}
                                </button>
                              )}
                              <button type="button" disabled={stageIndex <= 0 || stageIndex >= PROGRESS_COUNT} onClick={(e) => { closeMenu(e); handleMoveToPrevStage(lead); }}>
                                {isAr ? <ChevronRight size={14} aria-hidden="true" /> : <ChevronLeft size={14} aria-hidden="true" />}{isAr ? 'إرجاع للمرحلة السابقة' : 'Previous stage'}
                              </button>
                              {onUpdateLead && (
                                <button type="button" onClick={(e) => { closeMenu(e); handleArchive(lead); }}>
                                  <Archive size={14} aria-hidden="true" />{isAr ? 'أرشفة (إخفاء، مش مسح)' : 'Archive (hide)'}
                                </button>
                              )}
                              {onDeleteLead && (
                                <button type="button" className="is-danger" onClick={(e) => { closeMenu(e); handleDeleteLead(lead); }}>
                                  <Trash2 size={14} aria-hidden="true" />{isAr ? 'حذف العميل' : 'Delete'}
                                </button>
                              )}
                            </div>
                          </details>
                        </div>

                        <div className="kb-card-rows">
                          <div className="kb-card-row">
                            <Wallet size={13} className="kb-row-icon" aria-hidden="true" />
                            {budget > 0 ? (
                              <span className="kb-value-amount"><bdi>{budget.toLocaleString('en-US')}</bdi><small>{isAr ? 'ج.م' : 'EGP'}</small></span>
                            ) : (
                              <span className="kb-value-empty">{pipelineKind(lead) === 'seller' ? (isAr ? 'السعر المطلوب: —' : 'Asking price: —') : (isAr ? 'الميزانية: —' : 'Budget: —')}</span>
                            )}
                          </div>
                          <div className="kb-card-row">
                            <Phone size={13} className="kb-row-icon" aria-hidden="true" />
                            <PhoneText leadId={lead.id} value={formatPhoneNumber(lead.whatsapp || lead.phone)} surface="kanban" isAr={isAr} className="kb-phone" />
                          </div>
                          {lead.nextFollowUpAt && (
                            <p className="kb-flag"><Calendar size={13} aria-hidden="true" />{isAr ? 'متابعة:' : 'Follow-up:'} {new Date(lead.nextFollowUpAt).toLocaleString(isAr ? 'ar-EG-u-nu-latn' : 'en-US', { dateStyle: 'short', timeStyle: 'short' })}</p>
                          )}
                          {lead.siteVisit && (
                            <p className="kb-flag"><Car size={13} aria-hidden="true" />{isAr ? 'معاينة:' : 'Visit:'} {lead.siteVisit.visitDate} ({lead.siteVisit.visitTime})</p>
                          )}
                        </div>

                        {situation && (
                          <div
                            className={`kb-situation is-${situation.tone}`}
                            title={`${situation.label}${situation.at ? ` · ${relativeTimeLabel(situation.at, now, isAr)}` : ''}`}
                          >
                            <span className="kb-situation__dot" aria-hidden="true" />
                            <span className="kb-situation__text">
                              <strong className="kb-situation__prefix">{isAr ? 'آخر نتيجة:' : 'Last:'}</strong> {situation.label}
                            </span>
                            {situation.at && (
                              <span className="kb-situation__time">{relativeTimeLabel(situation.at, now, isAr)}</span>
                            )}
                          </div>
                        )}

                        {signal && (!situation || signal.id !== 'new_overdue') && (
                          <p className={`kb-reason is-${signal.tone}`}>
                            <span className="kb-reason__why">{stalled && signal.id === 'stalled' ? <Hourglass size={12} aria-hidden="true" /> : <AlertTriangle size={12} aria-hidden="true" />}{signal.label}{signal.days ? (isAr ? ` · ${signal.days} يوم` : ` · ${signal.days}d`) : ''}</span>
                            <span className="kb-reason__next">{signal.next}</span>
                          </p>
                        )}

                        {(() => {
                          const cleanNote = lead.notes ? String(lead.notes).split('\n').map((s) => s.trim()).find((s) => s && !s.startsWith('[')) : '';
                          if (!cleanNote) return null;
                          return <span className="kb-note" title={cleanNote}>{cleanNote}</span>;
                        })()}

                        <div className="kb-card-top kb-card-tags">
                          {(filterType === 'all' || filterType === 'investor' || filterType === 'account') && <span className="kb-type">{typeBadge.label}</span>}
                          {/* The offers board holds owners and brokers: each card says which (owner, valuation request, broker) */}
                          {filterType === 'seller' && <span className="kb-type">{isAr ? clientRoleOf(lead).ar : clientRoleOf(lead).en}</span>}
                          {(lead.temperature === 'hot' || lead.temperature === 'warm') && (
                            <span className={`kb-temp-pill is-${lead.temperature}`}>
                              {lead.temperature === 'hot' && <Flame size={11} aria-hidden="true" />}
                              {lead.temperature === 'hot' ? (isAr ? 'ساخن' : 'Hot') : (isAr ? 'دافئ' : 'Warm')}
                            </span>
                          )}
                          {lead.brokerId && (
                            <span className="kb-type" title={isAr ? 'الصفقة دي جايه عن طريق وسيط؛ شوف ملفه من تبويب ملف الوسيط' : 'This deal came through a broker'}>
                              {isAr ? 'عن طريق وسيط' : 'Via broker'}
                            </span>
                          )}
                          {(sameNumber.has(lead.id) || lead.returningClient) && (
                            <span className="kb-dup" title={isAr ? (lead.returningClient ? 'عميل راجع: اتحوّل لنفس الموظف اللي كان معاه طلبه القديم.' : 'نفس رقم الموبايل عنده طلبات تانية: غالبًا نفس الشخص. افتح «مكررين بالرقم» في العملاء عشان تدمجهم.') : 'The same phone has other requests: probably the same person. Merge them from the Leads tab.'}>
                              <CopyPlus size={11} aria-hidden="true" />
                              {lead.returningClient
                                ? (isAr ? 'عميل راجع' : 'Returning client')
                                : (isAr ? `نفس الرقم · ${sameNumber.get(lead.id).length + 1} طلبات` : `Same number · ${sameNumber.get(lead.id).length + 1}`)}
                            </span>
                          )}
                          {budget >= BIG_DEAL && (
                            <span
                              className="kb-high-value-pill"
                              title={isAr ? 'صفقة كبرى (≥ 5 مليون ج) تتطلب اعتماد المؤسس' : 'High value (5M+) requires Founder sign-off'}
                            >
                              <ShieldAlert size={11} aria-hidden="true" />
                              {isAr ? 'صفقة كبرى +5 مليون' : '5M+ deal'}
                            </span>
                          )}
                          {isPropRejected && (
                            <span
                              className="kb-high-value-pill kb-high-value-pill--danger"
                              title={isAr ? 'تم رفض العقار المربوط بهذا العميل من الإدارة' : 'Property was rejected by management'}
                            >
                              <ShieldAlert size={11} aria-hidden="true" />
                              {isAr ? 'العقار مرفوض' : 'Property rejected'}
                            </span>
                          )}
                          {ownerOfLead(lead) && <span className="kb-owner">{ownerOfLead(lead)}</span>}
                          {inStage && !signal && (
                            <span
                              className={`kb-time${stalled ? ' is-stalled' : ''}`}
                              title={isAr ? `في المرحلة دي ${inStage}${STALE_DAYS[stage.id] ? ` (الحد ${STALE_DAYS[stage.id]} أيام)` : ''}` : `In this stage ${inStage}`}
                            >
                              {stalled ? <Hourglass size={11} aria-hidden="true" /> : <Clock size={11} aria-hidden="true" />}
                              {isAr ? (inStage === 'النهارده' ? 'النهارده' : inStage) : inStage}
                            </span>
                          )}
                        </div>

                        {isAccountLead(lead) && onUpdateLead && (
                          <div className="kb-classify" role="group" aria-label={isAr ? 'حدّد نوع العميل' : 'Set the client type'}>
                            <span>{isAr ? 'عايز إيه؟' : 'Wants to:'}</span>
                            {CLIENT_TYPES.map((t) => (
                              <button key={t.id} type="button" onClick={() => handleClassify(lead, t.id)}>{isAr ? t.ar : t.en}</button>
                            ))}
                          </div>
                        )}

                        <div className="kb-actions">
                          <button type="button" className="kb-btn kb-btn--wa" onClick={() => onWhatsAppClick(lead)} title={isAr ? 'محادثة فورية عبر واتساب' : 'WhatsApp'}>
                            <MessageSquare size={14} aria-hidden="true" /><span>{isAr ? 'واتساب' : 'WhatsApp'}</span>
                          </button>
                          {onOpenLead && (
                            <button type="button" className="kb-btn" onClick={() => onOpenLead(lead)} title={isAr ? 'افتح ملف العميل وسجّل مكالمة' : 'Open the lead'}>
                              <FolderOpen size={14} aria-hidden="true" /><span>{isAr ? 'فتح' : 'Open'}</span>
                            </button>
                          )}
                          {stageIndex >= 0 && stageIndex < PROGRESS_COUNT - 1 && (
                            <button
                              type="button"
                              className="kb-btn kb-btn--next"
                              onClick={() => handleMoveToNextStage(lead)}
                              title={isAr ? `نقل سريع لـ«${stagesOfLead(lead)[stageIndex + 1].title_ar}»` : `Advance to ${stagesOfLead(lead)[stageIndex + 1].title_en}`}
                            >
                              {isAr ? <ChevronLeft size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                              <span>{isAr ? 'التالي' : 'Next'}</span>
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })
                )}
                {(hiddenCount > 0 || (isOpen && allStageLeads.length > CARDS_PER_STAGE)) && (
                  <button
                    type="button"
                    className="kanban-stage-more"
                    aria-expanded={isOpen}
                    onClick={() => toggleStageOpen(stage.id)}
                  >
                    {isOpen ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
                    {isOpen
                      ? (isAr ? 'عرض أقل' : 'Show less')
                      : (isAr ? `عرض ${hiddenCount} كمان` : `Show ${hiddenCount} more`)}
                  </button>
                )}
                {onAddLeadClick && (
                  <button
                    type="button"
                    className="kanban-col-add"
                    onClick={onAddLeadClick}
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
          onScheduleVisit={handleScheduleVisit}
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
            onUpdateLead?.(lostFor.id, {
              status: 'lost',
              lostReason,
              lostNote,
              lostAt: new Date().toISOString(),
              statusUpdatedAt: new Date().toISOString(),
              lastActivityAt: new Date().toISOString()
            }, lostFor.version);
            triggerToast?.(isAr ? 'اتسجلت خسارة مع السبب' : 'Marked as lost', 'info');
            setLostFor(null);
          }}
        />
      )}

      {blockerModal && (
        <StageDeliverableModal
          isOpen={blockerModal.isOpen}
          blockerInfo={blockerModal.blockerInfo}
          lead={blockerModal.lead}
          onClose={() => setBlockerModal(null)}
          onOpenDeliverableAction={(lead) => onOpenLead?.(lead)}
        />
      )}
    </div>
  );
}
