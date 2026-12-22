import { ALL_STATUSES, STAGE_NAMES } from '../../utils/stages';
import {
  Download, Trash2, Clock, Plus, UserPlus, SlidersHorizontal, Search, X, RotateCcw, ChevronDown,
  Copy, Upload, Columns3, Rows3, Timer, CopyPlus, Plane, Ban, CalendarClock,
  Megaphone, Globe, MessageCircle, Users, Share2, FileUp, PenLine, CircleHelp
} from 'lucide-react';
import { formatFollowUp, formatBudget, campaignLabel } from '../../utils/crmLabels';
import DeskOptions from './DeskOptions';
import useTeamMembers from '../../hooks/useTeamMembers';
import { assigneeValue, assignmentUpdates, personFor } from '../../utils/assignees';
import OwnerPerformance from './OwnerPerformance';
import { leadSituation } from '../../utils/leadSituation';
import { ownersTable } from '../../utils/ownerPerformance';
import ExportMenu from './ExportMenu';
import DataImportModal from './DataImportModal';
import { getAreas } from '../../utils/areasData';
import { useState, useMemo, useEffect, useRef } from 'react';
import LostReasonModal from './LostReasonModal';
import MergeLeadsModal from './MergeLeadsModal';
import MergeAllModal from './MergeAllModal';
import { planDuplicateMerges } from '../../utils/dedupePlan';
import { guardStage, lastOutcomeLabel, outcomesOf } from '../../utils/stageGate';
import StageDeliverableModal from './StageDeliverableModal';
import { validateStageTransition, handoffToCrmTask } from '../../services/stateMachineEngine';
import { addTask } from '../../firebaseLazy';
import { useTasks } from '../../hooks/useTasks';
import { nextTaskFor, bucketOf, dueLabel, generatePlaybookTasksForStage } from '../../utils/tasks';
import { needsDetails, LEAD_SOURCES, LEAD_SORTS, LOST_REASONS, leadSourceKey, waitingMs, responseSlaMs, escalationLevel, isOverdue, isDueToday, isUnassigned, isStale, localDayKey, getLeadVisitDate, getLeadVisitSlot, isViewingLead, isSellerLead, isAccountLead, isBuyerLead, leadCreatedMs, leadCampaign } from '../../utils/crmLeadViews';
import { useProperties } from '../../context/PropertiesContext';
import LeadTableRowActions from './LeadTableRowActions';
import { formatPhoneNumber } from '../../utils/crmNoteSanitizer';
import { leadScore, LEAD_SCORE_HIGH } from '../../utils/crmLeadViews';
import { PageHeader, Button, Chip, Select, Badge, Avatar, EmptyState } from '../ui';
import { cx } from '../ui/cx';
import './leads-tab.css';
import './client-card.css';
import PhoneText from './PhoneText';
import { auditPhoneCopy } from '../../utils/contactAudit';
const MORE_FILTER_KEYS = ['incomplete', 'converted', 'not_fit', 'qualified', 'account', 'stale', 'dupes', 'archived', 'won', 'inactive', 'lost'];
const PAGE_SIZE = 50;

const COLUMN_OPTIONS = [
  { key: 'requirements', ar: 'المواصفات والميزانية', en: 'Requirements & budget' },
  { key: 'score', ar: 'الجدية والحرارة', en: 'Score & temperature' },
  { key: 'status', ar: 'المرحلة', en: 'Stage' },
  { key: 'lastOutcome', ar: 'آخر نتيجة', en: 'Last outcome' },
  { key: 'nextAction', ar: 'المتابعة التالية', en: 'Next follow-up' },
  { key: 'agent', ar: 'المسؤول', en: 'Owner' }
];

const STAGE_OPTIONS = ALL_STATUSES.map((value) => ({ value, ...STAGE_NAMES[value] }));

const TEMPERATURES = {
  hot: { ar: 'ساخن', en: 'Hot', tone: 'danger' },
  warm: { ar: 'دافئ', en: 'Warm', tone: 'warning' },
  cold: { ar: 'بارد', en: 'Cold', tone: 'info' }
};

const FIVE_MIN = 5 * 60 * 1000;

/** A new client nobody answered yet: counts down the first five minutes using shared parent clock */
function FiveMinuteTimer({ since, now, isAr }) {
  const left = FIVE_MIN - (now - since);
  if (!since || left <= 0) return null;
  const m = Math.floor(left / 60000);
  const sec = String(Math.floor((left % 60000) / 1000)).padStart(2, '0');
  return (
    <span className={`crm-lead-chip ${left < 60000 ? 'is-late' : 'is-waiting'}`} title={isAr ? 'الرد في أول 5 دقايق بيفرق: كلّمه دلوقتي' : 'Reply within the first 5 minutes'}>
      <Timer size={12} aria-hidden="true" /><bdi dir="ltr">{m}:{sec}</bdi> {isAr ? 'للرد' : 'to reply'}
    </span>
  );
}

export default function LeadsTab({
  activeRole,
  areaFilter,
  filteredLeads,
  getLocalizedArea,
  getLocalizedPropertyType,
  handleBulkAssign,
  handleBulkDelete,
  handleBulkExportSelected,
  handleClaimLead,
  handleDeleteLeadClick,
  handleExportCSV,
  handleOpenEditLead,
  handleToggleSelectAll,
  handleToggleSelectOne,
  isAr,
  isSuperAdmin,
  canDeleteLeads,
  kbdIndex,
  lang,
  leadFilter,
  leads,
  onConvertToProperty,
  onDispatchLeadClick,
  onUpdateLead,
  onImportLeads,
  onWhatsAppClick,
  searchQuery,
  selectedLeadIds,
  setAreaFilter,
  setKbdIndex,
  setLeadFilter,
  setQuickDrawerLead,
  setSearchQuery,
  setSelectedLeadIds,
  setShowAddLeadModal,
  setTemperatureFilter,
  setViewingProfileLead,
  temperatureFilter,
  triggerToast,
  duplicateIds = new Map(),
  onMergeLeads,
  onDismissDuplicates,
  onMergeAllDuplicates,
  canMergeLeads = false,
  sourceFilter = 'all',
  setSourceFilter,
  dateFilter = 'all',
  setDateFilter,
  ownerFilter = 'all',
  setOwnerFilter,
  situations = new Map(),
  listingByLead = new Map(),
  leadSort = 'waiting',
  setLeadSort,
  canEdit = true,
  canExport = false,
  canClaimLead = () => false,
  canCloseDeals = true
}) {
  const [lostFor, setLostFor] = useState(null);
  const [blockerModal, setBlockerModal] = useState(null);
  const [mergeGroup, setMergeGroup] = useState(null);
  const [mergeAllOpen, setMergeAllOpen] = useState(false);
  const [pageLimit, setPageLimit] = useState(PAGE_SIZE);
  const mergePlans = useMemo(() => (mergeAllOpen ? planDuplicateMerges(leads) : []), [mergeAllOpen, leads]);

  useEffect(() => {
    setPageLimit(PAGE_SIZE);
  }, [leadFilter, temperatureFilter, sourceFilter, dateFilter, areaFilter, ownerFilter, searchQuery, leadSort]);

  const visibleLeads = useMemo(() => filteredLeads.slice(0, pageLimit), [filteredLeads, pageLimit]);
  const visibleIdSet = useMemo(() => new Set(filteredLeads.map((x) => x.id)), [filteredLeads]);
  const visibleSelectedIds = useMemo(() => selectedLeadIds.filter((id) => visibleIdSet.has(id)), [selectedLeadIds, visibleIdSet]);

  // Column Visibility state & persistence
  const DEFAULT_VISIBLE_COLUMNS = {
    requirements: true,
    score: true,
    status: true,
    lastOutcome: true,
    nextAction: true,
    agent: true,
  };
  const STORAGE_KEY_COLUMNS = 'oneline_crm_leads_columns';

  const [visibleColumns, setVisibleColumns] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_COLUMNS);
      if (saved) {
        return {
          ...DEFAULT_VISIBLE_COLUMNS,
          ...JSON.parse(saved)
        };
      }
    } catch (_e) {
      // fallback
    }
    return DEFAULT_VISIBLE_COLUMNS;
  });

  const [showColumnPicker, setShowColumnPicker] = useState(false);
  // Compact rows (about 8 clients a screen instead of 3) are the default on a big screen; the choice is remembered
  const [compact, setCompact] = useState(() => {
    try { const v = localStorage.getItem('oneline_leads_density'); return v ? v === 'compact' : true; } catch { return true; }
  });
  const toggleDensity = () => setCompact((c) => {
    try { localStorage.setItem('oneline_leads_density', c ? 'comfortable' : 'compact'); } catch { /* storage blocked */ }
    return !c;
  });
  const columnPickerRef = useRef(null);

  const toggleColumn = (key) => {
    setVisibleColumns((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem(STORAGE_KEY_COLUMNS, JSON.stringify(next));
      } catch (_e) {
        // storage disabled
      }
      return next;
    });
  };

  const resetColumns = () => {
    setVisibleColumns(DEFAULT_VISIBLE_COLUMNS);
    try {
      localStorage.removeItem(STORAGE_KEY_COLUMNS);
    } catch (_e) {
      // storage disabled
    }
  };

  useEffect(() => {
    if (!showColumnPicker) return;
    const handleClickOutside = (e) => {
      if (columnPickerRef.current && !columnPickerRef.current.contains(e.target)) {
        setShowColumnPicker(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setShowColumnPicker(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showColumnPicker]);

  const totalVisibleCols = 3 + // Checkbox (1), Client Profile (1), Actions (1)
    (visibleColumns.requirements ? 1 : 0) +
    (leadFilter === 'viewing_request' ? 1 : 0) +
    (visibleColumns.score ? 1 : 0) +
    (visibleColumns.status ? 1 : 0) +
    (visibleColumns.lastOutcome ? 1 : 0) +
    (visibleColumns.nextAction ? 1 : 0) +
    (visibleColumns.agent ? 1 : 0);

  // The open tasks, for «المتابعة التالية» — indexed once by leadId to avoid O(N*T) scans per render
  const { tasks: allTasks } = useTasks();
  const nextTaskByLead = useMemo(() => {
    const map = new Map();
    for (const l of filteredLeads) {
      const t = nextTaskFor(allTasks, l.id);
      if (t) map.set(String(l.id), t);
    }
    return map;
  }, [allTasks, filteredLeads]);
  // Clock for the "no reply for …" badges; ticks every minute, or every second only while a visible lead is under 5m
  const [now, setNow] = useState(() => Date.now());
  const hasActiveFiveMin = useMemo(
    () => visibleLeads.some((l) => { const w = waitingMs(l, now); return w > 0 && w < FIVE_MIN; }),
    [visibleLeads, now]
  );
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), hasActiveFiveMin ? 1000 : 60000);
    return () => clearInterval(t);
  }, [hasActiveFiveMin]);
  const counts = useMemo(() => {
    const open = leads.filter((l) => !l.isArchived && l.status !== 'lost');
    const viewings = open.filter(isViewingLead);
    const sellers = open.filter(isSellerLead);
    const accounts = open.filter(isAccountLead);
    const unanswered = open.filter((l) => (!l.status || l.status === 'new') && !l.firstContactedAt && !l.lastContactedAt);

    return {
      all: open.length,
      fresh: open.filter((l) => !l.status || l.status === 'new').length,
      unanswered: unanswered.length,
      viewings: viewings.length,
      viewingUnanswered: viewings.filter((l) => (!l.status || l.status === 'new') && !l.firstContactedAt).length,
      sellers: sellers.length,
      sellerUnanswered: sellers.filter((l) => (!l.status || l.status === 'new') && !l.firstContactedAt).length,
      brokers: open.filter((l) => l.type === 'broker' || l.clientType === 'broker' || l.details?.sellerRole === 'broker').length,
      investors: open.filter((l) => l.type === 'investor' || l.clientType === 'investor').length,
      accounts: accounts.length,
      accountUnanswered: accounts.filter((l) => (!l.status || l.status === 'new') && !l.firstContactedAt).length,
      buyers: open.filter(isBuyerLead).length,
      awaiting: open.filter((l) => waitingMs(l, now) > 0).length,
      late: open.filter((l) => waitingMs(l, now) > responseSlaMs(l)).length,
      dupes: open.filter((l) => duplicateIds.has(l.id)).length,
      overdue: open.filter((l) => isOverdue(l, localDayKey(now))).length,
      // What the «متابعة النهارده» chip lists: a follow-up due today or already late (filterLeads 'due')
      due: open.filter((l) => isDueToday(l, localDayKey(now)) || isOverdue(l, localDayKey(now))).length,
      unassigned: open.filter(isUnassigned).length,
      stale: open.filter((l) => isStale(l, now)).length,
      lost: leads.filter((l) => !l.isArchived && l.status === 'lost').length,
      incomplete: leads.filter(needsDetails).length,
      converted: leads.filter((l) => !l.isArchived && situations.get(l.id) === 'converted').length,
      notFit: leads.filter((l) => !l.isArchived && situations.get(l.id) === 'not_fit').length,
      won: leads.filter((l) => !l.isArchived && l.status === 'closed').length,
      inactive: leads.filter((l) => !l.isArchived && l.status === 'inactive').length,
      archived: leads.filter((l) => l.isArchived).length
    };
  }, [leads, duplicateIds, situations, now]);

  const renderVisitBadge = (l) => {
    const vd = getLeadVisitDate(l);
    if (!vd) return <span className="crm-empty-value">—</span>;
    const vs = getLeadVisitSlot(l);
    const todayKey = localDayKey(now);
    const tomorrowKey = localDayKey(now + 86400000);
    const vdKey = localDayKey(vd);

    const isToday = vdKey === todayKey || String(vd).includes(todayKey) || String(vd).includes('اليوم');
    const isTomorrow = vdKey === tomorrowKey || String(vd).includes(tomorrowKey) || String(vd).includes('بكرة') || String(vd).includes('غدا');
    const isPast = vdKey && vdKey < todayKey;

    const when = `${vd}${vs ? ` · ${vs}` : ''}`;
    const icon = <CalendarClock size={12} aria-hidden="true" />;
    if (isToday) return <Badge tone="danger" icon={icon}>{isAr ? `النهارده · ${when}` : `Today · ${when}`}</Badge>;
    if (isTomorrow) return <Badge tone="warning" icon={icon}>{isAr ? `بكرة · ${when}` : `Tomorrow · ${when}`}</Badge>;
    if (isPast) return <Badge icon={icon}>{isAr ? `فات · ${when}` : `Past · ${when}`}</Badge>;
    return <Badge tone="accent" icon={icon}>{when}</Badge>;
  };
  const fmtWait = (ms) => {
    const m = Math.floor(ms / 60000);
    if (m < 60) return isAr ? `${m} د` : `${m}m`;
    const h = Math.floor(m / 60);
    if (h < 48) return isAr ? `${h} س` : `${h}h`;
    return isAr ? `${Math.floor(h / 24)} يوم` : `${Math.floor(h / 24)}d`;
  };
  // One icon per source, so where a client came from reads at a glance (ads are tinted: they get the 15-minute reply target)
  const SOURCE_ICONS = { website: Globe, whatsapp: MessageCircle, ads: Megaphone, broker: Users, referral: Share2, import: FileUp, manual: PenLine, other: CircleHelp };
  const renderSource = (lead) => {
    const key = leadSourceKey(lead);
    const Icon = SOURCE_ICONS[key] || CircleHelp;
    return <span className={`crm-lead-chip is-source is-source-${key}`}><Icon size={12} aria-hidden="true" />{sourceLabel(lead)}</span>;
  };
  const sourceLabel = (l) => { const s = LEAD_SOURCES.find((x) => x.id === leadSourceKey(l)); return s ? (isAr ? s.ar : s.en) : ''; };
  const openMerge = (l) => {
    const ids = [l.id, ...(duplicateIds.get(l.id) || [])];
    setMergeGroup(leads.filter((x) => ids.includes(x.id)));
  };
  const [importOpen, setImportOpen] = useState(false);
  const { leadsHasMore, loadMoreLeads, searchAllLeads } = useProperties();
  // People on the team, for «المسؤول» by name (falls back to the names already holding leads)
  const teamMembers = useTeamMembers(leads);
  const [serverSearching, setServerSearching] = useState(false);
  // The list holds the newest clients only; this looks the term up across all of them on the server
  const runServerSearch = async () => {
    const term = searchQuery.trim();
    if (term.length < 2 || serverSearching) return;
    setServerSearching(true);
    const res = await searchAllLeads(term);
    setServerSearching(false);
    if (!res.ok) {
      triggerToast?.(res.error === 'index'
        ? (isAr ? 'البحث بالاسم لسه محتاج تفعيل (نشر فهارس قاعدة البيانات).' : 'Name search needs the database indexes published.')
        : (isAr ? 'تعذّر البحث، جرّب تاني.' : 'Search failed, try again.'), 'error');
      return;
    }
    triggerToast?.(res.leads.length
      ? (isAr ? `لقينا ${res.leads.length} عميل وضفناهم للقائمة${hasActiveFilters ? ' (لو مش ظاهرين، امسح الفلاتر)' : ''}` : `Found ${res.leads.length} and added them to the list${hasActiveFilters ? ' (clear filters if hidden)' : ''}`)
      : (isAr ? 'مفيش عميل بالاسم أو الرقم ده' : 'No client matches'), res.leads.length ? 'success' : 'info');
  };

  const hasActiveFilters = (ownerFilter && ownerFilter !== 'all') || leadFilter !== 'all' || temperatureFilter !== 'all' || (sourceFilter && sourceFilter !== 'all') || (dateFilter && dateFilter !== 'all') || (areaFilter && areaFilter !== 'all') || Boolean(searchQuery);
  // Dropdown filters set (the views row and search show their own state)
  const activeFilterCount = [ownerFilter && ownerFilter !== 'all', temperatureFilter !== 'all', sourceFilter && sourceFilter !== 'all', dateFilter && dateFilter !== 'all', areaFilter && areaFilter !== 'all'].filter(Boolean).length;
  const resetFilters = () => {
    setLeadFilter('all');
    setTemperatureFilter('all');
    setSourceFilter?.('all');
    setDateFilter?.('all');
    setAreaFilter?.('all');
    setOwnerFilter?.('all');
    setSearchQuery?.('');
  };
  const [showFilters, setShowFilters] = useState(false);
  // Who holds the clients: the owner filter's options, with how many open clients each has
  const owners = useMemo(() => ownersTable(leads, teamMembers), [leads, teamMembers]);
  const ownerOptions = useMemo(() => [
    { value: 'all', label: isAr ? 'كل المسؤولين' : 'All owners' },
    ...owners.filter((o) => o.key !== 'none').map((o) => ({ value: o.key, label: `${o.name} (${o.stats.open})` })),
    ...(owners.some((o) => o.key === 'none') ? [{ value: 'none', label: isAr ? 'من غير مسؤول' : 'No owner' }] : [])
  ], [owners, isAr]);

  const kpiStats = useMemo(() => {
    const total = leads.length;
    const hot = leads.filter(l => l.temperature === 'hot').length;
    const due = counts.due || counts.overdue || 0;
    const unanswered = counts.unanswered || 0;
    const won = leads.filter(l => l.status === 'closed').length;
    const lost = leads.filter(l => l.status === 'lost').length;
    const decided = won + lost;
    const winRate = decided > 0 ? Math.round((won / decided) * 100) : 0;
    return { total, hot, due, unanswered, won, decided, winRate };
  }, [leads, counts]);

  // The temperature is picked from a list in the row (one tap to open, one to choose), not cycled
  const setTemperature = (lead, nextTemp) => {
    if (!canEdit || !onUpdateLead || nextTemp === (lead.temperature || '')) return;
    onUpdateLead(lead.id, { temperature: nextTemp, lastActivityAt: new Date().toISOString() }, lead.version);
    const tempLabels = { hot: isAr ? 'ساخن' : 'Hot', warm: isAr ? 'دافئ' : 'Warm', cold: isAr ? 'بارد' : 'Cold', '': isAr ? 'مش محددة' : 'Not set' };
    triggerToast?.(isAr ? `تم ضبط درجة الاهتمام: ${tempLabels[nextTemp]}` : `Temperature: ${tempLabels[nextTemp]}`, 'info');
  };

  const renderHighlighted = (text, query) => {
    if (!query || !query.trim() || !text) return text;
    const q = query.trim();
    try {
      const parts = String(text).split(new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'));
      if (parts.length === 1) return text;
      return (
        <>
          {parts.map((part, idx) => 
            part.toLowerCase() === q.toLowerCase() ? (
              <mark key={idx} className="crm-search-highlight">{part}</mark>
            ) : (
              part
            )
          )}
        </>
      );
    } catch {
      return text;
    }
  };

  const handleBulkStatusChange = async (newStatus) => {
    if (!visibleSelectedIds.length || !onUpdateLead) return;
    let moved = 0;
    for (const id of visibleSelectedIds) {
      const l = leads.find(x => x.id === id);
      if (!l || !guardStage(l, { status: newStatus, ...(newStatus === 'lost' ? { lostReason: 'pending' } : {}) }, { role: activeRole })) continue;
      const check = validateStageTransition(l, newStatus, { userRole: activeRole, isFounderApproved: l.isFounderApproved || activeRole === 'super_admin' });
      if (!check.allowed) continue;
      const nowIso = new Date().toISOString();
      const updates = {
        status: newStatus,
        ...(l.status === 'lost' && newStatus !== 'lost' ? { lostReason: null, lostNote: null, lostAt: null } : {}),
        statusUpdatedAt: nowIso,
        lastActivityAt: nowIso
      };
      if (check.nextTask) {
        updates.latestHandoffTask = check.nextTask;
        const crmTask = handoffToCrmTask(check.nextTask, l, null);
        if (crmTask) addTask(crmTask).catch(() => {});
      }
      const playbookTasks = generatePlaybookTasksForStage(l, newStatus, null);
      if (playbookTasks.length > 0) playbookTasks.forEach((pt) => addTask(pt).catch(() => {}));
      const ok = await onUpdateLead(id, updates, l.version);
      if (ok !== false) moved += 1;
    }
    const stageNames = Object.fromEntries(STAGE_OPTIONS.map((st) => [st.value, st.ar]));
    const skipped = visibleSelectedIds.length - moved;
    triggerToast?.(
      isAr
        ? `اتنقل ${moved} عميل إلى: ${stageNames[newStatus] || newStatus}${skipped ? `. ${skipped} ما اتنقلوش: لازم تسجّل نتيجة النشاط أو تستكمل المطلوب للمرحلة لكل واحد (أو الرجوع للمدير).` : ''}`
        : `Moved ${moved}${skipped ? `, ${skipped} not moved (outcome or stage requirements missing)` : ''}`,
      skipped ? 'info' : 'success'
    );
    if (moved) setSelectedLeadIds([]);
  };

  const handleBulkTempChange = async (newTemp) => {
    if (!visibleSelectedIds.length || !onUpdateLead) return;
    let done = 0;
    for (const id of visibleSelectedIds) {
      const l = leads.find(x => x.id === id);
      if (!l) continue;
      const ok = await onUpdateLead(id, {
        temperature: newTemp,
        lastActivityAt: new Date().toISOString()
      }, l.version);
      if (ok !== false) done += 1;
    }
    const tempLabels = { hot: 'ساخن', warm: 'دافئ', cold: 'بارد' };
    triggerToast?.(isAr ? `تم ضبط حرارة ${done} عميل إلى: ${tempLabels[newTemp] || newTemp}` : `Updated temperature for ${done} leads`, done ? 'success' : 'error');
  };

  return (
    <div className={cx('crm-table-container crm-leads', compact && 'is-compact')}>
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
              lastActivityAt: new Date().toISOString()
            }, lostFor.version);
            triggerToast?.(isAr ? 'اتسجلت كصفقة خسرانة مع السبب' : 'Marked as lost', 'info');
            setLostFor(null);
          }}
        />
      )}
      {mergeGroup && (
        <MergeLeadsModal
          group={mergeGroup}
          isAr={isAr}
          canMerge={canMergeLeads && !!onMergeLeads}
          onCancel={() => setMergeGroup(null)}
          onMerge={async (keepId, otherIds) => { await onMergeLeads(keepId, otherIds); setMergeGroup(null); }}
          onDismiss={onDismissDuplicates ? async (ids) => { await onDismissDuplicates(ids); setMergeGroup(null); } : undefined}
        />
      )}
      {mergeAllOpen && (
        <MergeAllModal
          plans={mergePlans}
          isAr={isAr}
          onCancel={() => setMergeAllOpen(false)}
          onConfirm={async () => { const ok = await onMergeAllDuplicates(mergePlans); if (ok) setMergeAllOpen(false); return ok; }}
        />
      )}
      {blockerModal && (
        <StageDeliverableModal
          isOpen={blockerModal.isOpen}
          blockerInfo={blockerModal.blockerInfo}
          lead={blockerModal.lead}
          onClose={() => setBlockerModal(null)}
          onOpenDeliverableAction={(lead) => setQuickDrawerLead(lead)}
        />
      )}
      {importOpen && (
        <DataImportModal
          entity="leads"
          existingLeads={leads}
          areas={getAreas()}
          onImport={(plan) => onImportLeads(plan.items.filter((x) => x.action === 'new').map((x) => x.lead))}
          onClose={() => setImportOpen(false)}
        />
      )}
      <PageHeader
        title={isAr ? 'العملاء' : 'Clients'}
        description={(
          <span className="crm-leads__stats">
            <span><b>{leads.length}</b> {isAr ? 'عميل' : 'clients'}</span>
            {counts.archived > 0 && <span><b>{counts.archived}</b> {isAr ? 'مؤرشف' : 'archived'}</span>}
            {counts.lost > 0 && <span><b>{counts.lost}</b> {isAr ? 'خسارة' : 'lost'}</span>}
            <span><b>{filteredLeads.length}</b> {isAr ? 'ظاهر بالفلتر' : 'shown'}</span>
            <span>{isAr ? 'نسبة الإغلاق' : 'Win rate'} <b><bdi>{kpiStats.winRate}%</bdi></b></span>
          </span>
        )}
        actions={(
          <>
            {canEdit && (
              <Button icon={<UserPlus size={16} aria-hidden="true" />} onClick={() => setShowAddLeadModal(true)}>
                {isAr ? 'عميل جديد' : 'New client'}
              </Button>
            )}
            {onImportLeads && (
              <Button variant="secondary" className="crm-leads__import" icon={<Upload size={16} aria-hidden="true" />} onClick={() => setImportOpen(true)} aria-label={isAr ? 'استيراد عملاء' : 'Import clients'}>
                <span className="crm-leads__lbl">{isAr ? 'استيراد' : 'Import'}</span>
              </Button>
            )}
            {canExport && (
              <ExportMenu
                label={isAr ? 'تصدير' : 'Export'}
                disabled={filteredLeads.length === 0}
                onExport={(format) => handleExportCSV(filteredLeads, format)}
              />
            )}
          </>
        )}
      />

      {/* Desktop: the numbers that decide the day, each one a shortcut to its list */}
      <div className="crm-leads__kpis" role="group" aria-label={isAr ? 'ملخص العملاء' : 'Clients summary'}>
        <button type="button" className={`crm-kpi ${leadFilter === 'all' ? 'is-on' : ''}`} onClick={() => setLeadFilter('all')}>
          <span className="crm-kpi__label">{isAr ? 'إجمالي العملاء' : 'Clients'}</span>
          <b className="crm-kpi__value">{leads.length}{leadsHasMore ? '+' : ''}</b>
          <small>{isAr ? `${filteredLeads.length} ظاهر بالفلتر` : `${filteredLeads.length} shown`}{counts.lost > 0 ? ` · ${counts.lost} ${isAr ? 'خسارة' : 'lost'}` : ''}{leadsHasMore ? (isAr ? ' · محمّل الأحدث فقط' : ' · newest loaded') : ''}</small>
        </button>
        <button type="button" className={`crm-kpi ${counts.late > 0 ? 'is-danger' : ''} ${leadFilter === 'unanswered' ? 'is-on' : ''}`} onClick={() => setLeadFilter('unanswered')}>
          <span className="crm-kpi__label">{isAr ? 'مستني أول رد' : 'Awaiting reply'}</span>
          <b className="crm-kpi__value">{counts.unanswered}</b>
          <small>{counts.late > 0 ? (isAr ? `${counts.late} اتأخر الرد عليهم` : `${counts.late} waiting too long`) : (isAr ? 'مفيش حد اتأخر' : 'Nobody late')}</small>
        </button>
        <button type="button" className={`crm-kpi ${counts.overdue > 0 ? 'is-warn' : ''} ${leadFilter === 'due' ? 'is-on' : ''}`} onClick={() => setLeadFilter('due')}>
          <span className="crm-kpi__label">{isAr ? 'متابعات النهارده' : 'Follow-ups today'}</span>
          <b className="crm-kpi__value">{counts.due}</b>
          <small>{counts.overdue > 0 ? (isAr ? `${counts.overdue} متأخرة` : `${counts.overdue} overdue`) : (isAr ? 'في ميعادها' : 'On time')}</small>
        </button>
        <div className="crm-kpi is-static">
          <span className="crm-kpi__label">{isAr ? 'نسبة الإغلاق' : 'Win rate'}</span>
          <b className="crm-kpi__value"><bdi>{kpiStats.winRate}%</bdi></b>
          <small>{kpiStats.decided > 0 ? (isAr ? `${kpiStats.won} من ${kpiStats.decided} قرار نهائي` : `${kpiStats.won} of ${kpiStats.decided} decided`) : (isAr ? 'من القرارات النهائية' : 'Of final decisions')}</small>
        </div>
      </div>

      {(counts.late > 0 || counts.due > 0) && (
        <div className="crm-leads__urgent" role="status">
          {counts.late > 0 && (
            <button type="button" className="crm-leads__urgent-btn is-late" onClick={() => setLeadFilter('unanswered')}>
              {isAr ? `${counts.late} عميل اتأخر الرد عليه` : `${counts.late} waiting too long`}
            </button>
          )}
          {counts.due > 0 && (
            <button type="button" className="crm-leads__urgent-btn" onClick={() => setLeadFilter('due')}>
              {isAr ? `${counts.due} متابعة النهارده أو متأخرة` : `${counts.due} follow-ups due`}
            </button>
          )}
        </div>
      )}

      <div className="crm-leads__views" role="group" aria-label={isAr ? 'عرض العملاء' : 'Client views'}>
        <Chip pressed={leadFilter === 'all'} count={counts.all} onClick={() => setLeadFilter('all')}>{isAr ? 'الكل' : 'All'}</Chip>
        <Chip pressed={leadFilter === 'unanswered'} count={counts.unanswered} className={counts.unanswered > 0 ? 'is-alert' : undefined} onClick={() => setLeadFilter('unanswered')}>
          {isAr ? 'مستني أول رد' : 'Awaiting reply'}
        </Chip>
        <Chip pressed={leadFilter === 'viewing_request'} count={counts.viewings} onClick={() => { setLeadFilter('viewing_request'); setLeadSort?.('visit_date'); }}>
          {isAr ? 'طلبات معاينة' : 'Viewings'}
        </Chip>
        <Chip pressed={leadFilter === 'due'} count={counts.due} className={counts.overdue > 0 ? 'is-alert' : undefined} onClick={() => setLeadFilter('due')}>
          {counts.overdue > 0 ? (isAr ? 'متابعات متأخرة' : 'Overdue') : (isAr ? 'متابعة النهارده' : 'Due today')}
        </Chip>
        {counts.unassigned > 0 && (
          <Chip pressed={leadFilter === 'unassigned'} count={counts.unassigned} onClick={() => setLeadFilter('unassigned')}>{isAr ? 'من غير مسؤول' : 'Unassigned'}</Chip>
        )}
        <Chip pressed={leadFilter === 'buyer'} count={counts.buyers} onClick={() => setLeadFilter('buyer')}>{isAr ? 'شراء' : 'Buyers'}</Chip>
        <Chip pressed={leadFilter === 'seller'} count={counts.sellers} onClick={() => setLeadFilter('seller')}>{isAr ? 'بيع' : 'Sellers'}</Chip>
        <Chip pressed={leadFilter === 'broker'} count={counts.brokers} onClick={() => setLeadFilter('broker')}>{isAr ? 'وسطاء' : 'Brokers'}</Chip>
        <Chip pressed={leadFilter === 'investor'} count={counts.investors} onClick={() => setLeadFilter('investor')}>{isAr ? 'مستثمرين' : 'Investors'}</Chip>
        <Select
          hideLabel
          className="crm-leads__more"
          label={isAr ? 'حالات تانية' : 'More views'}
          value={MORE_FILTER_KEYS.includes(leadFilter) ? leadFilter : ''}
          onChange={(e) => e.target.value && setLeadFilter(e.target.value)}
          placeholder={isAr ? 'حالات تانية' : 'More views'}
          options={[
            { value: 'incomplete', label: isAr ? `ملاك بياناتهم ناقصة (${counts.incomplete})` : `Owners missing details (${counts.incomplete})` },
            { value: 'converted', label: isAr ? `اتحوّلوا لعقارات (${counts.converted})` : `Made into listings (${counts.converted})` },
            { value: 'not_fit', label: isAr ? `غير مناسب (${counts.notFit})` : `Not a fit (${counts.notFit})` },
            { value: 'qualified', label: isAr ? 'جدية عالية' : 'High score' },
            { value: 'account', label: isAr ? `حسابات جديدة (${counts.accounts})` : `Accounts (${counts.accounts})` },
            ...(counts.stale > 0 ? [{ value: 'stale', label: isAr ? `راكدين (${counts.stale})` : `Stale (${counts.stale})` }] : []),
            ...(counts.dupes > 0 ? [{ value: 'dupes', label: isAr ? `مكررين بالرقم (${counts.dupes})` : `Duplicates (${counts.dupes})` }] : []),
            { value: 'archived', label: isAr ? `مؤرشفين (${counts.archived})` : `Archived (${counts.archived})` },
            { value: 'won', label: isAr ? `صفقات ناجحة (${counts.won})` : `Won (${counts.won})` },
            { value: 'inactive', label: isAr ? `غير متفاعل (${counts.inactive})` : `Unresponsive (${counts.inactive})` },
            { value: 'lost', label: isAr ? `خسارة (${counts.lost})` : `Lost (${counts.lost})` }
          ]}
        />
      </div>

      {leadFilter === 'dupes' && canMergeLeads && onMergeAllDuplicates && counts.dupes > 1 && (
        <div className="crm-leads__dupebar">
          <span>{isAr ? 'نفس العميل ملا أكتر من فورم؟ ادمجهم في ملف واحد، وكل طلب بيتسجل في سجل أحداثه.' : 'One client, several forms? Merge them into one file; each request goes into its history.'}</span>
          <Button size="sm" onClick={() => setMergeAllOpen(true)}>{isAr ? 'دمج كل المكرر' : 'Merge all duplicates'}</Button>
        </div>
      )}

      {setOwnerFilter && owners.length > 1 && (
        <OwnerPerformance
          isAr={isAr}
          leads={leads}
          owners={owners}
          tasks={allTasks}
          people={teamMembers}
          ownerFilter={ownerFilter}
          onPickOwner={setOwnerFilter}
          onPickView={setLeadFilter}
          onOpenLead={setQuickDrawerLead}
          leadFilter={leadFilter}
          now={now}
        />
      )}

      <div className="crm-leads__toolbar">
        <label className="crm-leads__search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            aria-label={isAr ? 'بحث في العملاء' : 'Search clients'}
            placeholder={isAr ? 'اسم، تليفون، وسم...' : 'Name, phone, tag...'}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') runServerSearch(); }}
          />
        </label>
        {searchQuery.trim().length >= 2 && (
          <Button variant="secondary" loading={serverSearching} icon={<Search size={16} aria-hidden="true" />} onClick={runServerSearch} title={isAr ? 'يدوّر في كل العملاء على السيرفر، مش بس اللي ظاهرين' : 'Searches every client on the server'}>
            {isAr ? 'دوّر في الكل' : 'Search all'}
          </Button>
        )}
        {setLeadSort && (
          <Select
            hideLabel
            className="crm-leads__sort"
            label={isAr ? 'الترتيب' : 'Sort'}
            value={leadSort}
            onChange={(e) => setLeadSort(e.target.value)}
            options={LEAD_SORTS.map((o) => ({ value: o.id, label: isAr ? `ترتيب: ${o.ar}` : `Sort: ${o.en}` }))}
          />
        )}
        <Button variant="secondary" className="crm-leads__density" icon={<Rows3 size={16} aria-hidden="true" />} aria-pressed={compact} onClick={toggleDensity} title={isAr ? 'صفوف مضغوطة: عملاء أكتر في الشاشة' : 'Compact rows: more clients per screen'}>
          {compact ? (isAr ? 'مضغوط' : 'Compact') : (isAr ? 'مريح' : 'Comfortable')}
        </Button>
        <div className="crm-leads__cols" ref={columnPickerRef}>
          <Button variant="secondary" icon={<Columns3 size={16} aria-hidden="true" />} aria-expanded={showColumnPicker} onClick={() => setShowColumnPicker((v) => !v)}>
            {isAr ? 'الأعمدة' : 'Columns'}
          </Button>
          {showColumnPicker && (
            <div className="crm-leads__cols-menu" role="group" aria-label={isAr ? 'الأعمدة الظاهرة' : 'Visible columns'}>
              {COLUMN_OPTIONS.map((col) => (
                <label key={col.key} className="crm-leads__cols-item">
                  <input type="checkbox" checked={!!visibleColumns[col.key]} onChange={() => toggleColumn(col.key)} />
                  <span>{isAr ? col.ar : col.en}</span>
                </label>
              ))}
              <div className="crm-leads__cols-foot">
                <span>{isAr ? 'الاسم والإجراءات ظاهرين دايماً' : 'Name and actions always show'}</span>
                <Button variant="ghost" size="sm" onClick={resetColumns}>{isAr ? 'إظهار الكل' : 'Show all'}</Button>
              </div>
              <p className="crm-leads__cols-keys">{isAr ? 'اختصارات: J / K للتنقل · Enter للفتح · W واتساب · S الحالة' : 'Shortcuts: J / K move · Enter open · W WhatsApp · S status'}</p>
            </div>
          )}
        </div>
        <Button
          variant="secondary"
          className="crm-leads__filters-toggle"
          icon={<SlidersHorizontal size={16} aria-hidden="true" />}
          aria-expanded={showFilters}
          aria-controls="crm-leads-filters"
          onClick={() => setShowFilters((v) => !v)}
        >
          {isAr ? 'فلاتر' : 'Filters'}{activeFilterCount ? ` (${activeFilterCount})` : ''}
        </Button>
        {hasActiveFilters && (
          <Button variant="ghost" size="sm" icon={<RotateCcw size={15} aria-hidden="true" />} onClick={resetFilters}>
            {isAr ? 'امسح الفلاتر' : 'Clear filters'}
          </Button>
        )}
        <div id="crm-leads-filters" className={cx('crm-leads__filters', showFilters && 'is-open')}>
          <Select
            hideLabel
            label={isAr ? 'درجة الاهتمام' : 'Temperature'}
            value={temperatureFilter}
            onChange={(e) => setTemperatureFilter(e.target.value)}
            options={[
              { value: 'all', label: isAr ? 'كل درجات الاهتمام' : 'Any temperature' },
              { value: 'hot', label: isAr ? 'ساخن' : 'Hot' },
              { value: 'warm', label: isAr ? 'دافئ' : 'Warm' },
              { value: 'cold', label: isAr ? 'بارد' : 'Cold' },
              { value: 'unknown', label: isAr ? 'مش محددة' : 'Not set' }
            ]}
          />
          {setOwnerFilter && owners.length > 1 && (
            <Select
              hideLabel
              className="crm-leads__owner"
              label={isAr ? 'المسؤول' : 'Owner'}
              value={ownerFilter}
              onChange={(e) => setOwnerFilter(e.target.value)}
              options={ownerOptions}
            />
          )}
          {setSourceFilter && (
            <Select
              hideLabel
              label={isAr ? 'المصدر' : 'Source'}
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              options={[{ value: 'all', label: isAr ? 'كل المصادر' : 'All sources' }, ...LEAD_SOURCES.map((s) => ({ value: s.id, label: isAr ? s.ar : s.en }))]}
            />
          )}
          {setDateFilter && (
            <Select
              hideLabel
              label={isAr ? 'تاريخ الإضافة' : 'Date added'}
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              options={[
                { value: 'all', label: isAr ? 'أي وقت' : 'Any time' },
                { value: 'today', label: isAr ? 'النهارده' : 'Today' },
                { value: '7d', label: isAr ? 'آخر 7 أيام' : 'Last 7 days' },
                { value: '30d', label: isAr ? 'آخر 30 يوم' : 'Last 30 days' },
                { value: 'month', label: isAr ? 'الشهر ده' : 'This month' }
              ]}
            />
          )}
          <Select
            hideLabel
            label={isAr ? 'المنطقة' : 'Area'}
            value={areaFilter}
            onChange={(e) => setAreaFilter(e.target.value)}
            options={[{ value: 'all', label: isAr ? 'كل المناطق' : 'All areas' }, ...getAreas().filter((a) => a.id !== 'all').map((a) => ({ value: a.id, label: isAr ? a.name_ar : (a.name_en || a.name_ar) }))]}
          />
        </div>
      </div>

      {(searchQuery.trim() || temperatureFilter !== 'all' || ownerFilter !== 'all' || sourceFilter !== 'all' || dateFilter !== 'all' || areaFilter !== 'all') && (
        <div className="crm-leads__active-filters" role="region" aria-label={isAr ? 'الفلاتر النشطة' : 'Active filters'}>
          {searchQuery.trim() && (
            <button type="button" className="crm-leads__active-pill" onClick={() => setSearchQuery('')}>
              <span>{isAr ? `بحث: ${searchQuery.trim()}` : `Search: ${searchQuery.trim()}`}</span>
              <X size={13} aria-hidden="true" />
            </button>
          )}
          {temperatureFilter !== 'all' && (
            <button type="button" className="crm-leads__active-pill" onClick={() => setTemperatureFilter('all')}>
              <span>{isAr ? `الاهتمام: ${TEMPERATURES[temperatureFilter]?.ar || temperatureFilter}` : `Temp: ${TEMPERATURES[temperatureFilter]?.en || temperatureFilter}`}</span>
              <X size={13} aria-hidden="true" />
            </button>
          )}
          {ownerFilter !== 'all' && setOwnerFilter && (
            <button type="button" className="crm-leads__active-pill" onClick={() => setOwnerFilter('all')}>
              <span>{isAr ? `المسؤول: ${ownerOptions.find((o) => o.value === ownerFilter)?.label || ownerFilter}` : `Owner: ${ownerOptions.find((o) => o.value === ownerFilter)?.label || ownerFilter}`}</span>
              <X size={13} aria-hidden="true" />
            </button>
          )}
          {sourceFilter !== 'all' && setSourceFilter && (
            <button type="button" className="crm-leads__active-pill" onClick={() => setSourceFilter('all')}>
              <span>{isAr ? `المصدر: ${LEAD_SOURCES.find((s) => s.id === sourceFilter)?.ar || sourceFilter}` : `Source: ${LEAD_SOURCES.find((s) => s.id === sourceFilter)?.en || sourceFilter}`}</span>
              <X size={13} aria-hidden="true" />
            </button>
          )}
          {dateFilter !== 'all' && setDateFilter && (
            <button type="button" className="crm-leads__active-pill" onClick={() => setDateFilter('all')}>
              <span>{isAr ? `الفترة: ${dateFilter}` : `Date: ${dateFilter}`}</span>
              <X size={13} aria-hidden="true" />
            </button>
          )}
          {areaFilter !== 'all' && (
            <button type="button" className="crm-leads__active-pill" onClick={() => setAreaFilter('all')}>
              <span>{isAr ? `المنطقة: ${getLocalizedArea(areaFilter)}` : `Area: ${getLocalizedArea(areaFilter)}`}</span>
              <X size={13} aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {visibleSelectedIds.length > 0 && (
        <div className="crm-leads__bulk" role="region" aria-label={isAr ? 'إجراءات على المحدد' : 'Bulk actions'}>
          <span className="crm-leads__bulk-count">
            {isAr ? `${visibleSelectedIds.length} عميل محدد` : `${visibleSelectedIds.length} selected`}
          </span>
          {canEdit && (
            <span className="ui-select-wrap">
              {/* DeskOptions renders <option>s grouped by desk, so this one stays a plain select with the kit's look */}
              <select
                className="ui-select"
                aria-label={isAr ? 'تعيين مسؤول للمحدد' : 'Assign selected'}
                value=""
                onChange={(e) => { if (e.target.value) handleBulkAssign(e.target.value, teamMembers); }}
              >
                <option value="" disabled>{isAr ? 'تعيين مسؤول' : 'Assign to'}</option>
                <DeskOptions role={activeRole} lang={lang} people={teamMembers} />
              </select>
              <ChevronDown size={16} className="ui-select-wrap__chev" aria-hidden="true" />
            </span>
          )}
          {canEdit && (
            <Select
              hideLabel
              label={isAr ? 'نقل للمرحلة' : 'Move to stage'}
              value=""
              onChange={(e) => { if (e.target.value) handleBulkStatusChange(e.target.value); }}
              placeholder={isAr ? 'نقل للمرحلة' : 'Move to stage'}
              options={STAGE_OPTIONS.filter((s) => s.value !== 'lost').map((s) => ({ value: s.value, label: isAr ? s.ar : s.en }))}
            />
          )}
          {canEdit && (
            <Select
              hideLabel
              label={isAr ? 'درجة الاهتمام' : 'Temperature'}
              value=""
              onChange={(e) => { if (e.target.value) handleBulkTempChange(e.target.value); }}
              placeholder={isAr ? 'درجة الاهتمام' : 'Temperature'}
              options={[
                { value: 'hot', label: isAr ? 'ساخن' : 'Hot' },
                { value: 'warm', label: isAr ? 'دافئ' : 'Warm' },
                { value: 'cold', label: isAr ? 'بارد' : 'Cold' }
              ]}
            />
          )}
          {canExport && (
            <ExportMenu
              label={isAr ? 'تصدير' : 'Export'}
              onExport={(format) => handleBulkExportSelected(format)}
            />
          )}
          {(canDeleteLeads ?? isSuperAdmin) && (
            <Button variant="danger" size="sm" icon={<Trash2 size={16} aria-hidden="true" />} onClick={handleBulkDelete}>{isAr ? 'حذف' : 'Delete'}</Button>
          )}
          <Button variant="ghost" size="sm" icon={<X size={16} aria-hidden="true" />} onClick={() => setSelectedLeadIds([])}>{isAr ? 'إلغاء التحديد' : 'Clear'}</Button>
        </div>
      )}

      {/* Leads Table */}
      <div className="crm-table-scroll-wrapper">
        <table className="crm-table" data-kbd="leads">
        <thead>
          <tr>
            <th className="crm-th--check">
              <input
                type="checkbox"
                className="crm-check-input"
                checked={filteredLeads.length > 0 && filteredLeads.every((x) => selectedLeadIds.includes(x.id))}
                aria-label={isAr ? 'تحديد كل العملاء الظاهرين' : 'Select all visible leads'}
                onChange={() => handleToggleSelectAll(filteredLeads)}
              />
            </th>
            <th className="crm-th--client">{isAr ? 'العميل والملف الشخصي' : 'Client Profile'}</th>
            {visibleColumns.requirements && <th className="crm-th--specs">{isAr ? 'المواصفات والميزانية' : 'Requirements'}</th>}
            {leadFilter === 'viewing_request' && <th className="crm-th--schedule">{isAr ? 'الميعاد المطلوب' : 'Requested Schedule'}</th>}
            {visibleColumns.score && <th className="crm-th--score">{isAr ? 'الجدية والحرارة' : 'Score & Temp'}</th>}
            {visibleColumns.status && <th className="crm-th--status">{isAr ? 'الحالة' : 'Status'}</th>}
            {visibleColumns.lastOutcome && <th className="crm-th--outcome">{isAr ? 'آخر نتيجة' : 'Last outcome'}</th>}
            {visibleColumns.nextAction && <th className="crm-th--next">{isAr ? 'المتابعة التالية' : 'Next follow-up'}</th>}
            {visibleColumns.agent && <th className="crm-th--agent">{isAr ? 'المسؤول' : 'Agent'}</th>}
            <th className="crm-th--actions">{isAr ? 'الإجراءات' : 'Actions'}</th>
          </tr>
        </thead>
        <tbody>
          {serverSearching ? (
            <>
              {[1, 2, 3, 4].map((idx) => (
                <tr key={`skeleton-${idx}`} className="crm-skeleton-row">
                  <td style={{ textAlign: 'center' }}>
                    <div className="crm-skeleton-line" style={{ width: '18px', height: '18px', borderRadius: '4px' }} />
                  </td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <div className="crm-skeleton-avatar" />
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        <div className="crm-skeleton-line" style={{ width: '120px', height: '14px' }} />
                        <div className="crm-skeleton-line" style={{ width: '80px', height: '11px' }} />
                      </div>
                    </div>
                  </td>
                  {visibleColumns.requirements && <td><div className="crm-skeleton-line" style={{ width: '100px', height: '14px' }} /></td>}
                  {leadFilter === 'viewing_request' && <td><div className="crm-skeleton-line" style={{ width: '90px', height: '14px' }} /></td>}
                  {visibleColumns.score && <td><div className="crm-skeleton-pill" style={{ width: '60px' }} /></td>}
                  {visibleColumns.status && <td><div className="crm-skeleton-pill" style={{ width: '70px' }} /></td>}
                  {visibleColumns.lastOutcome && <td><div className="crm-skeleton-line" style={{ width: '90px', height: '13px' }} /></td>}
                  {visibleColumns.nextAction && <td><div className="crm-skeleton-line" style={{ width: '90px', height: '13px' }} /></td>}
                  {visibleColumns.agent && <td><div className="crm-skeleton-line" style={{ width: '80px', height: '13px' }} /></td>}
                  <td><div className="crm-skeleton-line" style={{ width: '70px', height: '24px' }} /></td>
                </tr>
              ))}
            </>
          ) : filteredLeads.length === 0 ? (
            <tr>
              <td colSpan={totalVisibleCols} className="crm-leads__empty-cell">
                <EmptyState
                  title={hasActiveFilters ? (isAr ? 'مفيش عملاء بالفلتر ده' : 'No clients match') : (isAr ? 'لسه مفيش عملاء هنا' : 'No clients here yet')}
                  description={hasActiveFilters ? (isAr ? 'غيّر البحث أو امسح الفلاتر.' : 'Change the search or clear the filters.') : (isAr ? 'ضيف أول عميل أو استورد ملف.' : 'Add your first client or import a file.')}
                  action={hasActiveFilters
                    ? <Button variant="secondary" size="sm" icon={<RotateCcw size={16} aria-hidden="true" />} onClick={resetFilters}>{isAr ? 'امسح الفلاتر' : 'Clear filters'}</Button>
                    : (canEdit ? <Button size="sm" icon={<UserPlus size={16} aria-hidden="true" />} onClick={() => setShowAddLeadModal(true)}>{isAr ? 'عميل جديد' : 'New client'}</Button> : null)}
                />
              </td>
            </tr>
          ) : (
            visibleLeads.map((l, rowIndex) => {
              const isSelected = selectedLeadIds.includes(l.id);
              const temp = l.temperature || '';
              const waited = waitingMs(l, now);
              const dupCount = (duplicateIds.get(l.id) || []).length;

              return (
                <tr
                  key={l.id}
                  data-lead-id={l.id}
                  className={`crm-lead-row ${rowIndex === kbdIndex ? 'is-kbd-active' : ''} ${temp === 'hot' ? 'is-hot' : ''} ${isOverdue(l, localDayKey(now)) ? 'is-overdue' : ''}`}
                  data-stage={l.status || 'new'}
                  aria-current={rowIndex === kbdIndex ? 'true' : undefined}
                  data-selected={isSelected || undefined}
                  onClick={(e) => {
                    // Row click opens the quick drawer (not the full-screen profile); controls keep their own behaviour
                    if (e.target.closest('button, a, input, select, label, summary, details')) return;
                    setKbdIndex(rowIndex);
                    setQuickDrawerLead(l);
                  }}
                >
                  {/* Checkbox */}
                  <td className="crm-td--check">
                    <input
                      type="checkbox"
                      className="crm-check-input"
                      checked={isSelected}
                      onChange={() => handleToggleSelectOne(l.id)}
                      aria-label={isAr ? `تحديد ${l.name || 'العميل'}` : `Select ${l.name || 'lead'}`}
                    />
                  </td>

                  {/* Client Info + 360 Trigger */}
                  <td data-label={isAr ? 'الاسم والملف' : 'Name & Profile'}>
                    <div className="crm-client-identity-wrap">
                      <Avatar name={l.name || ''} size="sm" />
                      <div className="crm-client-identity-meta">
                        <div className="crm-client-identity-row">
                          <button
                            type="button"
                            className="crm-client-name-link"
                            onClick={() => setQuickDrawerLead(l)}
                            title={isAr ? 'فتح المعاينة السريعة وتسجيل المكالمة' : 'Open Quick Drawer'}
                          >
                            {renderHighlighted(l.name?.trim(), searchQuery) || <span className="crm-empty-value">{isAr ? 'عميل بدون اسم' : 'Unnamed lead'}</span>}
                          </button>
                          {l.cityOrExpat && l.cityOrExpat !== 'سوهاج' && (
                            <Badge tone="info" icon={<Plane size={12} aria-hidden="true" />}>{l.cityOrExpat}</Badge>
                          )}
                        </div>

                        <div className="crm-client-identity-row">
                          <span className="crm-phone-mono-pill">
                            <PhoneText leadId={l.id} value={formatPhoneNumber(l.phone || l.whatsapp)} surface="leads" isAr={isAr} render={(t) => renderHighlighted(t, searchQuery)} />
                          </span>
                          {(l.phone || l.whatsapp) && (
                            <button
                              type="button"
                              className="crm-phone-copy-btn"
                              title={isAr ? 'نسخ رقم الهاتف' : 'Copy phone'}
                              onClick={async (e) => {
                                e.stopPropagation();
                                try {
                                  await navigator.clipboard.writeText(l.phone || l.whatsapp);
                                  auditPhoneCopy(l.id, 'leads');
                                  triggerToast?.(isAr ? 'تم نسخ الرقم بنجاح' : 'Phone copied', 'success');
                                } catch {
                                  triggerToast?.(isAr ? 'تعذّر نسخ الرقم' : 'Could not copy phone', 'error');
                                }
                              }}
                            >
                              <Copy size={14} />
                            </button>
                          )}
                          {/* The source badge sits on the phone line: one line for who and where from */}
                          <span className="crm-lead-source">{renderSource(l)}</span>
                        </div>

                        <div className="crm-lead-meta">
                          {(() => {
                            const c = leadCampaign(l);
                            const text = c ? [campaignLabel(c.campaign), c.ad].filter(Boolean).join(' · ') : '';
                            return text ? <span className="crm-lead-campaign" title={text}>{text}</span> : null;
                          })()}
                          {leadCreatedMs(l) > 0 && now - leadCreatedMs(l) > 60000 && (
                            <span className="crm-lead-age" title={isAr ? 'من إمتى العميل اتضاف' : 'When the client was added'}>{isAr ? `من ${fmtWait(now - leadCreatedMs(l))}` : `${fmtWait(now - leadCreatedMs(l))} ago`}</span>
                          )}
                          {waited > 0 && waited < FIVE_MIN && <FiveMinuteTimer since={leadCreatedMs(l)} now={now} isAr={isAr} />}
                          {waited >= FIVE_MIN && (
                            <span
                              className={`crm-lead-chip ${escalationLevel(l, now) === 2 ? 'is-late is-escalated' : waited > responseSlaMs(l) ? 'is-late' : 'is-waiting'}`}
                              title={(compact ? `${escalationLevel(l, now) === 2 ? (isAr ? 'متصعّد · ' : 'Escalated · ') : ''}${isAr ? 'بدون رد ' : 'No reply '}${fmtWait(waited)}. ` : '') + (isAr ? (responseSlaMs(l) < 3600000 ? 'وقت من غير أول رد. عميل إعلان: المطلوب خلال ١٥ دقيقة' : 'وقت من غير أول رد') : 'Time without a first reply')}
                            >
                              <Timer size={12} aria-hidden="true" /><span className="crm-lead-chip__long">{isAr ? `${escalationLevel(l, now) === 2 ? 'متصعّد · ' : ''}بدون رد ${fmtWait(waited)}` : `${escalationLevel(l, now) === 2 ? 'Escalated · ' : ''}No reply ${fmtWait(waited)}`}</span><span className="crm-lead-chip__short">{fmtWait(waited)}</span>
                            </span>
                          )}
                          {dupCount > 0 && (
                            <button type="button" className="crm-lead-chip is-dupe" onClick={(e) => { e.stopPropagation(); openMerge(l); }} title={isAr ? 'نفس الرقم له طلبات تانية. اضغط للدمج، أو افتح الملف لشوف كل طلباته' : 'Same phone has other requests. Click to merge, or open the file to see them all'}>
                              <CopyPlus size={12} aria-hidden="true" />{isAr ? `نفس العميل · ${dupCount + 1} طلبات` : `Same client · ${dupCount + 1} requests`}
                            </button>
                          )}
                          {Array.isArray(l.tags) && l.tags.slice(0, 2).map((tag) => (
                            <span key={tag} className="crm-lead-chip is-tag" title={l.tags.join(' · ')}>{tag}</span>
                          ))}
                          {Array.isArray(l.tags) && l.tags.length > 2 && (
                            <span className="crm-lead-chip" title={l.tags.join(' · ')}>+{l.tags.length - 2}</span>
                          )}
                          {l.status === 'lost' && l.lostReason && (
                            <span className="crm-lead-chip is-lost" title={l.lostNote || ''}>
                              <Ban size={12} aria-hidden="true" />{(() => { const r = LOST_REASONS.find((x) => x.id === l.lostReason); return r ? (isAr ? r.ar : r.en) : l.lostReason; })()}
                            </span>
                          )}
                        </div>

                      </div>
                    </div>
                  </td>

                  {/* Requirements */}
                  {visibleColumns.requirements && (
                    <td data-label={isAr ? 'المواصفات' : 'Requirements'}>
                      <div className="crm-lead-req-cell">
                        {(l.details?.budget || l.details?.expectedPrice || l.budget) ? (
                          <strong className="crm-lead-budget-val">
                            <bdi>{formatBudget(l.details?.budget || l.details?.expectedPrice || l.budget, isAr)}</bdi>
                          </strong>
                        ) : null}
                        <span className="crm-lead-spec-sub">
                          {getLocalizedPropertyType(l.details?.propertyType || l.propertyType || l.type)} • {getLocalizedArea(l.details?.area || l.area || l.details?.district || '')}
                        </span>
                        {(() => {
                          const rawSize = l.details?.minSize || l.details?.size || l.size;
                          const rawFin = l.details?.financing || l.financing;
                          const finLabel = rawFin === 'cash' || rawFin === 'كاش'
                            ? (isAr ? 'كاش' : 'Cash')
                            : (rawFin === 'installments' || rawFin === 'تقسيط' ? (isAr ? 'تقسيط' : 'Installments') : (rawFin || ''));
                          if (!rawSize && !finLabel) return null;
                          return (
                            <div className="crm-lead-req__specs">
                              {rawSize && <span className="crm-lead-chip">{rawSize} {isAr ? 'م²' : 'm²'}</span>}
                              {finLabel && <span className="crm-lead-chip is-financing">{finLabel}</span>}
                            </div>
                          );
                        })()}
                        {l.notes && String(l.notes).trim() && (
                          <div className="crm-lead-req__note" title={String(l.notes).trim()}>
                            {String(l.notes).trim()}
                          </div>
                        )}
                        {leadFilter !== 'viewing_request' && isViewingLead(l) && (
                          <div className="crm-lead-visit-wrap">
                            {renderVisitBadge(l)}
                          </div>
                        )}
                      </div>
                    </td>
                  )}

                  {/* Requested Schedule Column (for viewing_request) */}
                  {leadFilter === 'viewing_request' && (
                    <td data-label={isAr ? 'الميعاد المطلوب' : 'Schedule'}>
                      {renderVisitBadge(l)}
                    </td>
                  )}

                  {/* Score & Temperature */}
                  {visibleColumns.score && (
                    <td data-label={isAr ? 'الجدية والحرارة' : 'Score & Temp'}>
                      <div className="crm-leads__score">
                        {(() => { const sc = leadScore(l); return (
                          <Badge tone={sc.score >= LEAD_SCORE_HIGH ? 'success' : 'neutral'} title={sc.reasons.join(' • ')}><span className="crm-leads__score-label">{isAr ? 'جدية ' : 'Score '}</span>{sc.score}%</Badge>
                        ); })()}
                        <span className={`crm-leads__temp is-${temp || 'unset'}`}>
                          <span className="crm-leads__temp-dot" aria-hidden="true" />
                          <select
                            className="ui-select crm-leads__temp-select"
                            value={temp}
                            disabled={!canEdit}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => setTemperature(l, e.target.value)}
                            aria-label={isAr ? `درجة اهتمام ${l.name || 'العميل'}` : `Temperature of ${l.name || 'lead'}`}
                          >
                            <option value="">{isAr ? 'مش محددة' : 'Not set'}</option>
                            <option value="hot">{isAr ? TEMPERATURES.hot.ar : TEMPERATURES.hot.en}</option>
                            <option value="warm">{isAr ? TEMPERATURES.warm.ar : TEMPERATURES.warm.en}</option>
                            <option value="cold">{isAr ? TEMPERATURES.cold.ar : TEMPERATURES.cold.en}</option>
                          </select>
                        </span>
                      </div>
                    </td>
                  )}

                  {/* Status */}
                  {visibleColumns.status && (
                    <td data-label={isAr ? 'الحالة' : 'Status'}>
                      <div className={`crm-status-select-wrap status-pill-${l.status || 'new'}`}>
                        <span className="crm-status-dot" />
                        <select 
                          disabled={!canEdit}
                          value={l.status || 'new'} 
                          aria-label={isAr ? `حالة ${l.name || 'العميل'}` : `Status of ${l.name || 'lead'}`}
                          data-status={l.status || 'new'}
                          onChange={(e) => {
                            const prevStatus = l.status || 'new';
                            const nextStatus = e.target.value;
                            if (!guardStage(l, { status: nextStatus, ...(nextStatus === 'lost' ? { lostReason: 'pending' } : {}) }, { role: activeRole, toast: triggerToast })) return;
                            if (nextStatus !== 'lost') {
                              const check = validateStageTransition(l, nextStatus, { userRole: activeRole, isFounderApproved: l.isFounderApproved || activeRole === 'super_admin' });
                              if (!check.allowed) {
                                setBlockerModal({ isOpen: true, blockerInfo: check, lead: l });
                                triggerToast?.(check.missingDeliverable, 'error');
                                return;
                              }
                            }
                            if (nextStatus === 'lost') { setLostFor(l); return; }
                            if (onUpdateLead) {
                              const check = validateStageTransition(l, nextStatus, { userRole: activeRole, isFounderApproved: l.isFounderApproved || activeRole === 'super_admin' });
                              const nowIso = new Date().toISOString();
                              const updates = {
                                status: nextStatus,
                                ...(l.status === 'lost' ? { lostReason: null, lostNote: null, lostAt: null } : {}),
                                statusUpdatedAt: nowIso,
                                lastActivityAt: nowIso
                              };
                              if (check.nextTask) {
                                updates.latestHandoffTask = check.nextTask;
                                const crmTask = handoffToCrmTask(check.nextTask, l, null);
                                if (crmTask) addTask(crmTask).catch(() => {});
                              }
                              const playbookTasks = generatePlaybookTasksForStage(l, nextStatus, null);
                              if (playbookTasks.length > 0) playbookTasks.forEach((pt) => addTask(pt).catch(() => {}));
                              onUpdateLead(l.id, updates, l.version);
                              const stageNames = Object.fromEntries(STAGE_OPTIONS.map((st) => [st.value, isAr ? st.ar : st.en]));
                              triggerToast?.(
                                isAr ? `تم تغيير مرحلة (${l.name || 'العميل'}) إلى: ${stageNames[nextStatus] || nextStatus}` : `Status changed to ${stageNames[nextStatus] || nextStatus}`,
                                'info',
                                {
                                  onUndo: () => {
                                    onUpdateLead(l.id, { status: prevStatus, _undo: true, statusUpdatedAt: new Date().toISOString(), lastActivityAt: new Date().toISOString() }, (l.version || 0) + 1);
                                  },
                                  undoLabel: isAr ? 'تراجع' : 'Undo',
                                  duration: 6000
                                }
                              );
                            }
                          }}
                          className="ui-select crm-status-select"
                          title={isAr ? 'تغيير مرحلة العميل' : 'Change Status'}
                        >
                          {STAGE_OPTIONS.map((st) => (
                            <option
                              key={st.value}
                              value={st.value}
                              disabled={(st.value === 'closing' || st.value === 'closed') && !canCloseDeals && l.status !== st.value}
                            >
                              {isAr ? st.ar : st.en}
                            </option>
                          ))}
                        </select>
                      </div>
                      {(() => {
                        const sit = leadSituation(l, listingByLead.get(String(l.id)) || null);
                        return sit
                          ? <span className={`crm-situation is-${sit.tone}`} title={sit.at ? new Date(sit.at).toLocaleString(isAr ? 'ar-EG-u-nu-latn' : 'en-GB') : undefined}>{sit.label}{sit.at ? ` · ${fmtWait(now - sit.at)}` : ''}</span>
                          : <span className="crm-situation is-none">{isAr ? 'لسه متواصلناش' : 'No contact yet'}</span>;
                      })()}
                    </td>
                  )}

                  {/* Last activity outcome and the tries */}
                  {visibleColumns.lastOutcome && (
                    <td data-label={isAr ? 'آخر نتيجة' : 'Last outcome'}>
                      {(() => {
                        const label = lastOutcomeLabel(l);
                        const last = outcomesOf(l).at(-1);
                        return label
                          ? <div className="crm-outcome" title={last ? new Date(last.at).toLocaleString(isAr ? 'ar-EG-u-nu-latn' : 'en-GB') : undefined}><strong>{label}</strong>{last && <small>{fmtWait(now - last.at)}</small>}</div>
                          : <span className="crm-empty-value">—</span>;
                      })()}
                    </td>
                  )}

                  {/* Next follow-up: the client's next task (red when late), else its follow-up date */}
                  {visibleColumns.nextAction && (
                    <td data-label={isAr ? 'المتابعة التالية' : 'Next follow-up'}>
                      {(() => {
                        const task = nextTaskByLead.get(String(l.id)) || null;
                        const note = formatFollowUp(l.nextActionNote || l.followUp, isAr);
                        const day = localDayKey(now);
                        const taskLate = task ? bucketOf(task, now) === 'overdue' : false;
                        const overdue = task ? taskLate : isOverdue(l, day);
                        const today = !overdue && (task ? bucketOf(task, now) === 'today' : isDueToday(l, day));
                        const when = l.nextFollowUpAt ? new Date(l.nextFollowUpAt) : null;
                        const whenLabel = task
                          ? dueLabel(task, isAr, now)
                          : overdue
                            ? (isAr ? 'متأخرة' : 'Overdue')
                            : today
                              ? (isAr ? 'النهارده' : 'Today')
                              : (when && !Number.isNaN(when.getTime()) ? new Intl.DateTimeFormat(isAr ? 'ar-EG-u-nu-latn' : 'en', { day: 'numeric', month: 'short' }).format(when) : '');
                        const text = task ? task.title : note;
                        return (
                          <div
                            className={`crm-next ${overdue ? 'is-overdue' : today ? 'is-today' : ''}`}
                            onClick={() => setQuickDrawerLead(l)}
                            title={isAr ? 'انقر لتحديث المتابعة والمعاينة السريعة' : 'Click to update next action'}
                          >
                            {text || whenLabel ? (
                              <>
                                {whenLabel && <span className="crm-next__when"><Clock size={13} aria-hidden="true" />{whenLabel}</span>}
                                {text && <span className="crm-next__note" title={text}>{text}</span>}
                              </>
                            ) : (
                              <span className="crm-next-action-empty">
                                <Plus size={14} aria-hidden="true" />{isAr ? 'حدد متابعة' : 'Add action'}
                              </span>
                            )}
                          </div>
                        );
                      })()}
                    </td>
                  )}

                  {/* Agent */}
                  {visibleColumns.agent && (
                    <td data-label={isAr ? 'المسؤول' : 'Agent'}>
                      <div className="crm-agent-select-wrap">
                        <div className="crm-agent-avatar-sm">
                          {(l.ownerName || l.claimedBy || (l.assignedTo && l.assignedTo !== 'Unassigned' ? l.assignedTo : '—')).charAt(0)}
                        </div>
                        <select 
                          disabled={!canEdit}
                          value={assigneeValue(l)}
                          aria-label={isAr ? `المسؤول عن ${l.name || 'العميل'}` : `Owner of ${l.name || 'lead'}`}
                          onChange={(e) => {
                            const prevValue = assigneeValue(l);
                            const choice = e.target.value;
                            const shown = personFor(choice, teamMembers)?.name || choice;
                            if (onUpdateLead) {
                              onUpdateLead(l.id, {
                                ...assignmentUpdates(l, choice, teamMembers),
                                lastActivityAt: new Date().toISOString()
                              }, l.version);
                              triggerToast?.(
                                isAr ? `تم تعيين (${l.name || 'العميل'}) للمسؤول: ${shown}` : `Assigned ${l.name || 'lead'} to ${shown}`,
                                'success',
                                {
                                  onUndo: () => {
                                    onUpdateLead(l.id, { ...assignmentUpdates(l, prevValue, teamMembers), lastActivityAt: new Date().toISOString() }, (l.version || 0) + 1);
                                  },
                                  undoLabel: isAr ? 'تراجع' : 'Undo',
                                  duration: 6000
                                }
                              );
                            }
                          }}
                          className="ui-select crm-agent-select"
                          title={isAr ? 'تعيين مسؤول المبيعات' : 'Assign Agent'}
                        >
                          <DeskOptions role={activeRole} current={assigneeValue(l)} lang={lang} people={teamMembers} />
                        </select>
                      </div>
                    </td>
                  )}

                  {/* Actions */}
                  <td data-label={isAr ? 'الإجراءات' : 'Actions'}>
                    <LeadTableRowActions
                      lead={l}
                      isAr={isAr}
                      canEdit={canEdit}
                      isSuperAdmin={canDeleteLeads ?? isSuperAdmin}
                      onQuickDrawer={setQuickDrawerLead}
                      onWhatsAppClick={onWhatsAppClick}
                      onViewingProfileLead={setViewingProfileLead}
                      onOpenEditLead={handleOpenEditLead}
                      onDispatchLeadClick={onDispatchLeadClick}
                      onConvertToProperty={onConvertToProperty}
                      canClaimLead={canClaimLead}
                      handleClaimLead={handleClaimLead}
                      onUpdateLead={onUpdateLead}
                      triggerToast={triggerToast}
                      handleDeleteLeadClick={handleDeleteLeadClick}
                    />
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
      {(filteredLeads.length > 0 || leadsHasMore) && (
        <div className="crm-leads__more-rows">
          <span>
            {isAr
              ? `ظاهر ${visibleLeads.length} من أصل ${filteredLeads.length} عميل`
              : `Showing ${visibleLeads.length} of ${filteredLeads.length} clients`}
          </span>
          <div className="crm-leads__head-actions">
            {filteredLeads.length > visibleLeads.length && (
              <Button variant="secondary" size="sm" onClick={() => setPageLimit((p) => p + PAGE_SIZE)}>
                {isAr
                  ? `عرض ${Math.min(PAGE_SIZE, filteredLeads.length - visibleLeads.length)} عميل إضافي`
                  : `Show ${Math.min(PAGE_SIZE, filteredLeads.length - visibleLeads.length)} more`}
              </Button>
            )}
            {filteredLeads.length > visibleLeads.length && filteredLeads.length - visibleLeads.length <= 250 && (
              <Button variant="ghost" size="sm" onClick={() => setPageLimit(filteredLeads.length)}>
                {isAr ? 'عرض الكل' : 'Show all'}
              </Button>
            )}
            {leadsHasMore && (
              <Button variant="secondary" size="sm" icon={<RotateCcw size={16} aria-hidden="true" />} onClick={loadMoreLeads}>
                {isAr ? `تحميل عملاء أقدم (محمّل ${leads.length})` : `Load older clients (${leads.length} loaded)`}
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
    </div>

  );
}
