import { useLeadCounts } from '../../hooks/useLeadCounts';
import { ALL_STATUSES, STAGE_NAMES } from '../../utils/stages';
import { Trash2, UserPlus, SlidersHorizontal, Search, X, RotateCcw, ChevronDown, Upload, Columns3, Rows3, CalendarClock } from 'lucide-react';
import BulkTaskModal from './BulkTaskModal';
import FollowUpModal from './FollowUpModal';
import QuickFilters from './QuickFilters';
import { NO_QUICK } from '../../utils/leadQuickFilters';
import { userDisplayName } from '../../utils/assignees';
import DeskOptions from './DeskOptions';
import useTeamMembers from '../../hooks/useTeamMembers';
import OwnerPerformance from './OwnerPerformance';
import { ownersTable } from '../../utils/ownerPerformance';
import ExportMenu from './ExportMenu';
import DataImportModal from './DataImportModal';
import { getAreas } from '../../utils/areasData';
import { useState, useMemo, useEffect, useRef, lazy, Suspense } from 'react';
import LostReasonModal from './LostReasonModal';
import MergeLeadsModal from './MergeLeadsModal';
import MergeAllModal from './MergeAllModal';
import { planDuplicateMerges } from '../../utils/dedupePlan';
import { guardStage, outcomesOf } from '../../utils/stageGate';
import StageDeliverableModal from './StageDeliverableModal';
import { validateStageTransition, handoffToCrmTask } from '../../services/stateMachineEngine';
import { addTask } from '../../firebaseLazy';
import { useTasks } from '../../hooks/useTasks';
import { nextTaskFor, generatePlaybookTasksForStage } from '../../utils/tasks';
import { isSignupOnly, needsDetails, LEAD_SOURCES, LEAD_SORTS, awaitingReplyMs, waitingMs, isReplyLate, isOverdue, isDueToday, isUnassigned, isStale, localDayKey, isViewingLead, isSellerLead, isAccountLead, leadShowsAccount, isBuyingClient } from '../../utils/crmLeadViews';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useAuth } from '../../context/AuthContext';
import { useProperties } from '../../context/PropertiesContext';
import { PageHeader, Button, Chip, Select, EmptyState, SegmentedControl, Skeleton } from '../ui';
import { cx } from '../ui/cx';
import './leads-tab.css';
import './client-card.css';
import LeadsKpiStrip from './LeadsKpiStrip';
import LeadsTable from './LeadsTable';
import usePlatformAccounts from '../../hooks/usePlatformAccounts';
import { accountStatus, indexAccounts } from '../../utils/platformAccounts';
const PlatformAccountsPanel = lazy(() => import('./PlatformAccountsPanel'));
const MORE_FILTER_KEYS = ['incomplete', 'converted', 'not_fit', 'qualified', 'account', 'stale', 'dupes', 'archived', 'won', 'inactive', 'lost'];
const DESK_PAGE = 50;
const CARD_PAGE = 20;

const COLUMN_OPTIONS = [
  { key: 'requirements', ar: 'المواصفات والميزانية', en: 'Requirements & budget' },
  { key: 'score', ar: 'الجدية والحرارة', en: 'Score & temperature' },
  { key: 'status', ar: 'المرحلة', en: 'Stage' },
  { key: 'lastOutcome', ar: 'آخر نتيجة', en: 'Last outcome' },
  { key: 'nextAction', ar: 'المتابعة التالية', en: 'Next follow-up' },
  { key: 'agent', ar: 'المسؤول', en: 'Owner' }
];

const STAGE_OPTIONS = ALL_STATUSES.map((value) => ({ value, ...STAGE_NAMES[value] }));

const FIVE_MIN = 5 * 60 * 1000;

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
  canArchive = false,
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
  mayAssignTasks = false,
  quick = NO_QUICK,
  setQuick = null,
  loadingAll = false,
  canExport = false,
  canClaimLead = () => false,
  canCloseDeals = true,
  demands = [],
  intake = [],
  seesAccounts = false
}) {
  // «العملاء» or «حسابات المنصة». The accounts list is read only once it is opened
  const [section, setSection] = useState('clients');
  const showAccounts = seesAccounts && section === 'accounts';
  const platform = usePlatformAccounts(showAccounts);
  // Known from the clients themselves (no extra read): every request of a number that signed up carries the badge
  const signedUp = useMemo(() => indexAccounts(leads.filter(leadShowsAccount)), [leads]);
  const accountOf = (l) => (accountStatus(l, platform.index) === 'yes' ? 'yes' : accountStatus(l, signedUp));
  const [lostFor, setLostFor] = useState(null);
  const [blockerModal, setBlockerModal] = useState(null);
  const [mergeGroup, setMergeGroup] = useState(null);
  const [mergeAllOpen, setMergeAllOpen] = useState(false);
  // Cards are tall: fewer at first, and the next ones come by themselves near the end of the page
  const cards = useMediaQuery('(max-width: 1023px)');
  const PAGE_SIZE = cards ? CARD_PAGE : DESK_PAGE;
  const [pageLimit, setPageLimit] = useState(PAGE_SIZE);
  const mergePlans = useMemo(() => (mergeAllOpen ? planDuplicateMerges(leads) : []), [mergeAllOpen, leads]);

  // A new filter, search or order starts from the first page again
  const listKey = [leadFilter, temperatureFilter, sourceFilter, dateFilter, areaFilter, ownerFilter, searchQuery, leadSort, ...Object.values(quick)].join('|');
  const [pagedKey, setPagedKey] = useState(listKey);
  if (pagedKey !== listKey) { setPagedKey(listKey); setPageLimit(PAGE_SIZE); }

  const visibleLeads = useMemo(() => filteredLeads.slice(0, pageLimit), [filteredLeads, pageLimit]);
  const moreRef = useRef(null);
  const hasHidden = filteredLeads.length > pageLimit;
  useEffect(() => {
    const el = moreRef.current;
    if (!cards || !hasHidden || !el || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver((entries) => { if (entries.some((x) => x.isIntersecting)) setPageLimit((p) => p + CARD_PAGE); }, { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [cards, hasHidden, pageLimit]);
  const visibleIdSet = useMemo(() => new Set(filteredLeads.map((x) => x.id)), [filteredLeads]);
  const visibleSelectedIds = useMemo(() => selectedLeadIds.filter((id) => visibleIdSet.has(id)), [selectedLeadIds, visibleIdSet]);

  // Column Visibility state & persistence
  const DEFAULT_VISIBLE_COLUMNS = {
    requirements: true,
    score: true,
    status: true,
    // The line under the stage already says what happened last
    lastOutcome: false,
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

  // The open tasks, for «المتابعة التالية» — indexed once by leadId to avoid O(N*T) scans per render
  const { tasks: allTasks } = useTasks();
  const nextTaskByLead = useMemo(() => {
    const map = new Map();
    for (const l of filteredLeads) {
      const t = nextTaskFor(allTasks, l.id);
      if (!t) continue;
      // An open task left over from an earlier stage («حدد موعد معاينة») is stale once a later outcome
      // already logged that it happened («تمت المعاينة»): showing it as the next step would contradict
      // the client's own history instead of asking for the real next move.
      const createdMs = Date.parse(t.createdAt || '');
      const superseded = Number.isFinite(createdMs) && outcomesOf(l).some((o) => o.at > createdMs);
      if (!superseded) map.set(String(l.id), t);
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
    const everyone = leads.filter((l) => !l.isArchived && l.status !== 'lost');
    const open = everyone.filter((l) => !isSignupOnly(l));
    const viewings = open.filter(isViewingLead);
    const sellers = open.filter(isSellerLead);
    const accounts = everyone.filter(isAccountLead);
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
      buyers: open.filter(isBuyingClient).length,
      hot: open.filter((l) => l.temperature === 'hot' && l.status !== 'closed').length,
      awaiting: open.filter((l) => waitingMs(l, now) > 0).length,
      replied: leads.filter((l) => awaitingReplyMs(l, now) > 0).length,
      late: open.filter((l) => isReplyLate(l, now)).length,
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

  const openMerge = (l) => {
    const ids = [l.id, ...(duplicateIds.get(l.id) || [])];
    setMergeGroup(leads.filter((x) => ids.includes(x.id)));
  };
  const [importOpen, setImportOpen] = useState(false);
  const { leadsHasMore, loadMoreLeads, searchAllLeads } = useProperties();
  const { currentUser } = useAuth();
  const [planFor, setPlanFor] = useState(null); // the client whose «المتابعة» was tapped
  const me = useMemo(() => ({ uid: currentUser?.uid, name: userDisplayName(currentUser) }), [currentUser]);
  const [bulkTaskOpen, setBulkTaskOpen] = useState(false);
  const selectedLeadsFull = useMemo(
    () => leads.filter((l) => visibleSelectedIds.includes(l.id)),
    [leads, visibleSelectedIds]
  );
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

  const hasActiveFilters = (ownerFilter && ownerFilter !== 'all') || leadFilter !== 'all' || temperatureFilter !== 'all' || (sourceFilter && sourceFilter !== 'all') || (dateFilter && dateFilter !== 'all') || (areaFilter && areaFilter !== 'all') || Boolean(searchQuery) || Object.values(quick).some(Boolean);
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
    setQuick?.(NO_QUICK);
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
    const decided = counts.won + counts.lost;
    return { won: counts.won, decided, winRate: decided > 0 ? Math.round((counts.won / decided) * 100) : 0 };
  }, [counts]);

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
      if (check.nextTask) updates.latestHandoffTask = check.nextTask;
      const ok = await onUpdateLead(id, updates, l.version);
      if (ok === false) continue;
      moved += 1;
      [handoffToCrmTask(check.nextTask, l, currentUser), ...generatePlaybookTasksForStage(l, newStatus, currentUser)].forEach((t) => { if (t) addTask(t).catch(() => {}); });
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

  // Only the newest clients are loaded: a count of them is «at least»
  const shown = (n) => (leadsHasMore !== false && n > 0 ? `${n}+` : n);
  // These five are counted by the server over every client, so they match the menu
  const totals = useLeadCounts();
  const real = (server, loaded) => (leadsHasMore !== false && totals ? totals[server] : shown(loaded));

  const sectionSwitch = seesAccounts ? (
    <SegmentedControl
      className="crm-leads__section"
      label={isAr ? 'القسم' : 'Section'}
      value={section}
      onChange={setSection}
      options={[{ value: 'clients', label: isAr ? 'العملاء' : 'Clients' }, { value: 'accounts', label: isAr ? 'حسابات المنصة' : 'Site accounts' }]}
    />
  ) : null;

  if (showAccounts) {
    return (
      <div className="crm-leads">
        <PageHeader
          title={isAr ? 'حسابات المنصة' : 'Site accounts'}
          description={isAr ? 'مين سجّل حساب على الموقع، وطلب إيه، وعمل إيه' : 'Who registered on the site, what they asked for and did'}
          actions={sectionSwitch}
        />
        <Suspense fallback={<Skeleton lines={7} height={34} />}>
          <PlatformAccountsPanel
            platform={platform}
            leads={leads}
            demands={demands}
            intake={intake}
            leadsHasMore={leadsHasMore}
            loadMoreLeads={loadMoreLeads}
            onOpenLead={setQuickDrawerLead}
            onWhatsApp={onWhatsAppClick}
            showEmail={isSuperAdmin}
          />
        </Suspense>
      </div>
    );
  }

  return (
    <div className={cx('crm-leads', compact && 'is-compact')}>
      {planFor && (
        <FollowUpModal
          lead={filteredLeads.find((l) => l.id === planFor.id) || planFor}
          isAr={isAr}
          onClose={() => setPlanFor(null)}
          onOpenFile={() => { setPlanFor(null); setQuickDrawerLead(planFor); }}
          members={teamMembers}
          canAssign={mayAssignTasks}
          triggerToast={triggerToast}
          onUpdateLead={onUpdateLead}
          activeRole={activeRole}
        />
      )}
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
      <BulkTaskModal
        open={bulkTaskOpen}
        onClose={() => setBulkTaskOpen(false)}
        isAr={isAr}
        leads={selectedLeadsFull}
        allTasks={allTasks}
        me={me}
        members={teamMembers}
        canAssign={canEdit}
        triggerToast={triggerToast}
        onDone={() => setSelectedLeadIds([])}
      />
      <PageHeader
        title={isAr ? 'العملاء' : 'Clients'}
        description={isAr ? `ظاهر ${filteredLeads.length} من ${real('open', counts.all)} عميل${leadsHasMore ? ` · محمّل أحدث ${leads.length}` : ''}` : `${filteredLeads.length} of ${real('open', counts.all)} clients${leadsHasMore ? ` · newest ${leads.length} loaded` : ''}`}
        actions={(
          <>
            {sectionSwitch}
            {canEdit && (
              <Button className="crm-leads__new" icon={<UserPlus size={16} aria-hidden="true" />} onClick={() => setShowAddLeadModal(true)} aria-label={isAr ? 'عميل جديد' : 'New client'}>
                <span className="crm-leads__lbl">{isAr ? 'عميل جديد' : 'New client'}</span>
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

      <LeadsKpiStrip
        isAr={isAr}
        counts={counts}
        kpiStats={kpiStats}
        shown={shown}
        leadFilter={leadFilter}
        setLeadFilter={setLeadFilter}
        temperatureFilter={temperatureFilter}
        setTemperatureFilter={setTemperatureFilter}
      />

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

      <div className="crm-leads__find">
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
        <span className="crm-leads__shown">{isAr ? `${shown(filteredLeads.length)} عميل` : `${shown(filteredLeads.length)} clients`}</span>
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
          aria-label={isAr ? 'فلاتر' : 'Filters'}
          aria-controls="crm-leads-filters"
          onClick={() => setShowFilters((v) => !v)}
        >
          <span className="crm-leads__lbl">{isAr ? 'فلاتر' : 'Filters'}</span>{activeFilterCount ? ` (${activeFilterCount})` : ''}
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
      {setQuick && <QuickFilters quick={quick} setQuick={setQuick} sort={leadSort} setSort={setLeadSort} loading={loadingAll} isAr={isAr} />}
      <div className="crm-leads__views" role="group" aria-label={isAr ? 'عرض العملاء' : 'Client views'}>
        <Chip pressed={leadFilter === 'all'} count={real('open', counts.all)} onClick={() => setLeadFilter('all')}>{isAr ? 'الكل' : 'All'}</Chip>
        {(counts.replied > 0 || leadFilter === 'replied') && <Chip pressed={leadFilter === 'replied'} count={shown(counts.replied)} onClick={() => setLeadFilter('replied')}>{isAr ? 'بعتوا ومستنيين رد' : 'Wrote, waiting'}</Chip>}
        {leadFilter === 'late' && <Chip pressed count={shown(filteredLeads.length)} onClick={() => setLeadFilter('all')}>{isAr ? 'عدّوا مهلة الرد' : 'Past the reply target'}</Chip>}
        <Chip pressed={leadFilter === 'buyer'} count={shown(counts.buyers)} onClick={() => setLeadFilter('buyer')}>{isAr ? 'شراء' : 'Buyers'}</Chip>
        <Chip pressed={leadFilter === 'viewing_request'} count={shown(counts.viewings)} onClick={() => { setLeadFilter('viewing_request'); setLeadSort?.('visit_date'); }}>
          {isAr ? 'طلبات معاينة' : 'Viewings'}
        </Chip>
        <Chip pressed={leadFilter === 'seller'} count={shown(counts.sellers)} onClick={() => setLeadFilter('seller')}>{isAr ? 'بيع' : 'Sellers'}</Chip>
        <Chip pressed={leadFilter === 'broker'} count={shown(counts.brokers)} onClick={() => setLeadFilter('broker')}>{isAr ? 'وسطاء' : 'Brokers'}</Chip>
        <Chip pressed={leadFilter === 'investor'} count={shown(counts.investors)} onClick={() => setLeadFilter('investor')}>{isAr ? 'مستثمرين' : 'Investors'}</Chip>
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
            { value: 'archived', label: isAr ? `مؤرشفين (${real('archived', counts.archived)})` : `Archived (${real('archived', counts.archived)})` },
            { value: 'won', label: isAr ? `صفقات ناجحة (${real('won', counts.won)})` : `Won (${real('won', counts.won)})` },
            { value: 'inactive', label: isAr ? `غير متفاعل (${real('inactive', counts.inactive)})` : `Unresponsive (${real('inactive', counts.inactive)})` },
            { value: 'lost', label: isAr ? `خسارة (${real('lost', counts.lost)})` : `Lost (${real('lost', counts.lost)})` }
          ]}
        />
      </div>
      </div>

      {leadFilter === 'dupes' && canMergeLeads && onMergeAllDuplicates && counts.dupes > 1 && (
        <div className="crm-leads__dupebar">
          <span>{isAr ? 'نفس العميل ملا أكتر من فورم؟ ادمجهم في ملف واحد، وكل طلب بيتسجل في سجل أحداثه.' : 'One client, several forms? Merge them into one file; each request goes into its history.'}</span>
          <Button size="sm" onClick={() => setMergeAllOpen(true)}>{isAr ? 'دمج كل المكرر' : 'Merge all duplicates'}</Button>
        </div>
      )}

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
              <span>{isAr ? `الاهتمام: ${{ hot: 'ساخن', warm: 'دافئ', cold: 'بارد', unknown: 'مش محددة' }[temperatureFilter] || temperatureFilter}` : `Temp: ${temperatureFilter}`}</span>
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
          {canEdit && (
            <Button variant="secondary" size="sm" icon={<CalendarClock size={16} aria-hidden="true" />} onClick={() => setBulkTaskOpen(true)}>
              {isAr ? 'مهمة جماعية' : 'Bulk task'}
            </Button>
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

      <LeadsTable
        rows={serverSearching ? [] : visibleLeads}
        searching={serverSearching}
        allSelected={filteredLeads.length > 0 && filteredLeads.every((x) => selectedLeadIds.includes(x.id))}
        onToggleAll={() => handleToggleSelectAll(filteredLeads)}
        selectedIds={selectedLeadIds}
        onToggleOne={handleToggleSelectOne}
        columns={visibleColumns}
        showSchedule={leadFilter === 'viewing_request'}
        compact={compact}
        now={now}
        isAr={isAr}
        lang={lang}
        searchQuery={searchQuery}
        activeRole={activeRole}
        canEdit={canEdit}
        canCloseDeals={canCloseDeals}
        kbdIndex={kbdIndex}
        setKbdIndex={setKbdIndex}
        nextTaskByLead={nextTaskByLead}
        duplicateIds={duplicateIds}
        listingByLead={listingByLead}
        accountOf={accountOf}
        teamMembers={teamMembers}
        getLocalizedArea={getLocalizedArea}
        getLocalizedPropertyType={getLocalizedPropertyType}
        onOpen={setQuickDrawerLead}
        onPlan={setPlanFor}
        onMerge={openMerge}
        onLost={setLostFor}
        onBlocked={setBlockerModal}
        onUpdateLead={onUpdateLead}
        triggerToast={triggerToast}
        rowActions={{
          canEdit,
          canArchive,
          isSuperAdmin: canDeleteLeads ?? isSuperAdmin,
          onWhatsAppClick,
          onViewingProfileLead: setViewingProfileLead,
          onOpenEditLead: handleOpenEditLead,
          onDispatchLeadClick,
          onConvertToProperty,
          canClaimLead,
          handleClaimLead,
          onUpdateLead,
          triggerToast,
          handleDeleteLeadClick
        }}
        empty={(
          <EmptyState
            title={hasActiveFilters ? (isAr ? 'مفيش عملاء بالفلتر ده' : 'No clients match') : (isAr ? 'لسه مفيش عملاء هنا' : 'No clients here yet')}
            description={hasActiveFilters ? (isAr ? 'غيّر البحث أو امسح الفلاتر.' : 'Change the search or clear the filters.') : (isAr ? 'ضيف أول عميل أو استورد ملف.' : 'Add your first client or import a file.')}
            action={hasActiveFilters
              ? <Button variant="secondary" size="sm" icon={<RotateCcw size={16} aria-hidden="true" />} onClick={resetFilters}>{isAr ? 'امسح الفلاتر' : 'Clear filters'}</Button>
              : (canEdit ? <Button size="sm" icon={<UserPlus size={16} aria-hidden="true" />} onClick={() => setShowAddLeadModal(true)}>{isAr ? 'عميل جديد' : 'New client'}</Button> : null)}
          />
        )}
      />
      {(filteredLeads.length > 0 || leadsHasMore) && (
        <div className="crm-leads__more-rows" ref={moreRef}>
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
  );
}
