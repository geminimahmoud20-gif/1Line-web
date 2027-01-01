import { formChanges } from '../utils/leadSave';
import { useState, useEffect, useRef, useMemo, useCallback, lazy, Suspense } from 'react';
import { SITE_URL } from '../config/siteConfig';
import { formatBudget } from '../utils/crmLabels';
import { situationKinds, listingByLead } from '../utils/leadSituation';
import { X, Clock } from 'lucide-react';
import { loginUser, logAuditEvent, migrateInlineLeadContacts } from '../firebaseService';
import { exportToCsv } from '../utils/exportCsv';
import { exportRows } from '../utils/transfer/exportTable';
import { leadToRow } from '../utils/transfer/leadSchema';

import { mergeLeads, mergeDuplicateGroups, fetchLeadById, fetchFullBackupSnapshot, restoreFullBackupSnapshot, logBackupEvent, fetchBackupHistory, updateTask } from '../firebaseLazy';
import { useTasks } from '../hooks/useTasks';
import { completion, dayKeyFrom } from '../utils/tasks';
import { encryptBackup, decryptBackup, isEncryptedBackup } from '../utils/backupCrypto';
import BackupPassphrasePrompt from './crm/BackupPassphrasePrompt';
import { auditLeadDeleted, auditContactUse, auditBackupRestored } from '../utils/contactAudit';
import { canExportCsv, canDeleteLead, canManagePayments, canEditLeadsRole, assignableDesks, scopeLeadsForAccess } from '../utils/rbacRules';
import { assignmentUpdates, personFor, assigneeValue } from '../utils/assignees';
import { memberDesk } from '../utils/inboxView';
import useTeamMembers from '../hooks/useTeamMembers';
import { permsOfRole, canEditFinance, canViewFinance, canCloseDeals as canCloseDealsPerm, canAssignTasks } from '../utils/accessModel';
import { isValidPhoneNumber } from '../utils/securityShield';

// Enterprise PropTech Modules
import KanbanPipeline from './crm/KanbanPipeline';
import SmartMatchingHub from './crm/SmartMatchingHub';
import AICopywriterModal from './crm/AICopywriterModal';
import AgentCommissionLeaderboard from './crm/AgentCommissionLeaderboard';
import CampaignReportPanel from './crm/CampaignReportPanel';
// The reports hub alone is ~250KB of the CRM bundle (10+ report panels) that most tabs never touch —
// lazy so it only loads when someone actually opens «مركز التقارير».
// The most clients the board loads by itself; past it, «حمّل عملاء أقدم» adds more
const BOARD_WINDOW = 600;
const ReportsHub = lazy(() => import('./crm/ReportsHub'));
import { getAreas } from '../utils/areasData';
import TeamChatPanel from './crm/TeamChatPanel';
import { takePendingLead } from '../utils/openLead';
import TasksPanel from './crm/TasksPanel';
import ViewingsPanel from './crm/ViewingsPanel';
import SellerReportPanel from './crm/SellerReportPanel';
import PaymentScheduleBuilder from './crm/PaymentScheduleBuilder';
import RetargetingHub from './crm/RetargetingHub';

import LeadsTab from './crm/LeadsTab';
import ConcurrencyConflictModal from './crm/ConcurrencyConflictModal';
import SystemBackupTab from './crm/SystemBackupTab';
import AutomationTab from './crm/AutomationTab';
import AddLeadModal from './crm/AddLeadModal';
import VisitorIntelligencePanel from './crm/VisitorIntelligencePanel';
import FounderCmsPanel from './crm/FounderCmsPanel';
import ContractStudioModal from './crm/ContractStudioModal';
import LeadQuickDrawer from './crm/LeadQuickDrawer';
import CrmExecutiveDashboard from './crm/CrmExecutiveDashboard';
import CrmInboxPanel from './crm/CrmInboxPanel';
import { CRM_ROLES, getMergedCrmRoles } from './crm/crmRoles';
import { getActiveAccessConfig } from '../services/accessConfig';
import EditLeadModal from './crm/EditLeadModal';
import useOpenRequest from '../hooks/useOpenRequest';
import { LEAD_EXPORT_HEADERS, makeLeadFormatters } from './crm/leadFormatters';
import CrmLoginGate from './crm/CrmLoginGate';
import useLeadKeyboardTriage from './crm/useLeadKeyboardTriage';
import { leadChangeBlocked, LIMIT_MESSAGES } from '../utils/leadLimits';
import { applyQuick, needsEveryLead, NO_QUICK } from '../utils/leadQuickFilters';
import { filterLeads, sortLeads, duplicatesById, buildMergedLead, firstContactPatch } from '../utils/crmLeadViews';
import { guardStage } from '../utils/stageGate';
import { validateStageTransition } from '../services/stateMachineEngine';
import { formatWhatsAppPhone } from '../utils/matchingEngine';
import useFullLeadStats from '../hooks/useFullLeadStats';
import { useProperties } from '../context/PropertiesContext';
import { areaFamily } from '../utils/areaLookup';
import { useConfirm, Skeleton } from './ui';
import { phoneProblem, nameProblem } from '../utils/contactValidation';
import { userDisplayName } from '../utils/assignees';
import { clientMessageFor } from '../utils/clientMessage';
import { ownerFilterFor } from '../utils/leadListLink';
import { deletePrompt } from '../utils/deleteConfirm';
import { defaultLeadFilter } from '../utils/crmLeadViews';
import { setPhonePolicy } from '../utils/phoneReveal';
import './CrmAdminPanel.app.css';

export const CrmAdminPanel = ({
  lang = 'ar',
  t = {},
  firebaseConnected = true,
  leads: allLeads = [],
  setLeads,
  properties = [],
  projects = [],
  openRequest = null,
  crmAuthenticated = true,
  setCrmAuthenticated,
  currentUser = null,
  userRole = 'super_admin',
  handleWhatsAppAction,
  triggerToast,
  onConvertToProperty,
  onUpdateLead: rawUpdateLead,
  onDeleteLead,
  onAddNewLead,
  leadList = null,
  onImportLeads,
  demands = [],
  intake = [],
  onSwitchToDemands,
  onSwitchToProperties,
  onSwitchToProjects,
  adminTab: propAdminTab,
  onSwitchTab,
  activeRole: propActiveRole,
  userPerms = null,
  userDesk = ''
}) => {
  // Local Authentication States
  const [crmPasswordInput, setCrmPasswordInput] = useState('');
  const [crmEmailInput, setCrmEmailInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [crmAuthError, setCrmAuthError] = useState('');
  const [loading, setLoading] = useState(false);

  // Multi-Tenant RBAC Identity State
  const activeRole = propActiveRole || userRole || 'super_admin';
  const confirm = useConfirm();
  const isAr = lang === 'ar';

  // ── What this account may see and do (mirrors firestore.rules) ─────────────
  // perms come from the token (CrmPage passes them, or the simulated role's set); desk is the
  // member's team. Firestore already limits desk agents' queries and hides phones without
  // ld.phone — this keeps the screens, exports and the super admin's role preview consistent.
  const perms = userPerms || permsOfRole(getActiveAccessConfig(), activeRole);
  const isSuperRole = activeRole === 'super_admin';
  // Everyone but the super admin sees client numbers masked until «إظهار» (which is logged)
  useEffect(() => { setPhonePolicy({ mask: !isSuperRole }); return () => setPhonePolicy({ mask: false }); }, [isSuperRole]);
  const seesAllLeads = isSuperRole || perms.includes('ld.all') || perms.includes('ld.manage');
  const managesLeads = isSuperRole || perms.includes('ld.manage');
  const seesPhones = isSuperRole || perms.includes('ld.phone');
  // The site's accounts carry every client's number: lead managers only (api/client-account.js checks it too)
  const seesAccounts = isSuperRole || perms.includes('ld.manage');
  const canEditLeads = isSuperRole || canEditLeadsRole(activeRole, perms);
  const canExport = isSuperRole || canExportCsv(activeRole, perms);
  const canRetarget = isSuperRole || (canEditLeads && seesPhones);
  const areaNames = useMemo(() => Object.fromEntries(getAreas().map((a) => [a.id, a.name_ar || a.id])), []);
  const myDesk = userDesk || '';
  const leads = useMemo(() => scopeLeadsForAccess(allLeads, { role: activeRole, perms, desk: myDesk }), [allLeads, activeRole, perms, myDesk]);
  const [conflictModalState, setConflictModalState] = useState({ isOpen: false, conflictData: null, pendingUpdate: null });

  // One gate for every lead write from this panel: read-only roles can't write, and a role that
  // only sees masked numbers never writes them back over the real ones. Also enforces versioning.
  const onUpdateLead = useMemo(() => {
    if (!rawUpdateLead) return undefined;
    return (id, fields = {}, expectedVersion = null) => {
      if (!canEditLeads) {
        triggerToast?.(isAr ? 'صلاحياتك لا تسمح بتعديل العملاء' : 'Your role cannot edit leads', 'error');
        return false;
      }
      const currentLead = leads.find((l) => l.id === id);
      const blocked = leadChangeBlocked(currentLead, fields, { uid: currentUser?.uid, name: currentUser?.displayName || currentUser?.name }, managesLeads);
      if (blocked) {
        triggerToast?.(LIMIT_MESSAGES[blocked][isAr ? 'ar' : 'en'], 'error');
        return false;
      }
      const currentVersion = currentLead?.version || 1;
      // A real conflict is someone else's save in between. The panel's own earlier save (a drawer still
      // holding the version it opened with) or a system update (routing, WhatsApp) is not: the write
      // below only touches the fields being changed.
      const editedByOther = Boolean(currentLead?.lastEditedUid) && currentLead.lastEditedUid !== currentUser?.uid;
      if (expectedVersion !== null && expectedVersion !== undefined && expectedVersion !== currentVersion && editedByOther) {
        setConflictModalState({
          isOpen: true,
          conflictData: {
            currentEntity: currentLead,
            currentVersion,
            heldBy: currentLead?.lastEditedBy || (isAr ? 'زميل آخر' : 'another user')
          },
          pendingUpdate: { id, fields }
        });
        return false;
      }

      const nextVersion = currentVersion + 1;
      const payload = {
        ...fields,
        version: nextVersion,
        lastEditedBy: userDisplayName(currentUser, 'مستخدم 1Line'),
        lastEditedUid: currentUser?.uid || null
      };

      if (seesPhones) return rawUpdateLead(id, payload);
      const { phone: _p, whatsapp: _w, altPhone: _a, email: _e, ...rest } = payload;
      return rawUpdateLead(id, rest);
    };
  }, [rawUpdateLead, canEditLeads, managesLeads, seesPhones, triggerToast, isAr, leads, currentUser]);

  // Enterprise Tab States
  const [localAdminTab, setLocalAdminTab] = useState('dashboard');
  const adminTab = propAdminTab || localAdminTab;
  // Dashboard and reports numbers cover every lead this account may read, not only the newest 150 loaded live
  const { leadsHasMore, leadsWindow, loadMoreLeads, keepLead } = useProperties();
  const [leadSort, setLeadSort] = useState('waiting');
  const [quick, setQuick] = useState(NO_QUICK); // the quick filters above the clients list
  const needsAll = adminTab === 'leads' && needsEveryLead(leadSort, quick);
  const fullStats = useFullLeadStats(allLeads, { enabled: needsAll || ['dashboard', 'performance', 'campaigns', 'agents', 'visitor_intelligence', 'analytics'].includes(adminTab), hasMore: leadsHasMore });
  const dashboardLeads = useMemo(() => (fullStats.leads === allLeads ? leads : scopeLeadsForAccess(fullStats.leads, { role: activeRole, perms, desk: myDesk })), [fullStats.leads, allLeads, leads, activeRole, perms, myDesk]);
  // The board adds up every client, so opening it loads the older ones too, with their numbers (once a visit)
  useEffect(() => {
    if (adminTab === 'kanban' && leadsHasMore && leadsWindow < BOARD_WINDOW) loadMoreLeads(BOARD_WINDOW);
  }, [adminTab, leadsHasMore, leadsWindow, loadMoreLeads]);
  const setAdminTab = useCallback((tab) => {
    setLocalAdminTab(tab);
    if (onSwitchTab) onSwitchTab(tab);
  }, [onSwitchTab]);
  const [leadFilter, setLeadFilter] = useState(() => defaultLeadFilter(activeRole));
  const [prevActiveRole, setPrevActiveRole] = useState(activeRole);
  if (activeRole !== prevActiveRole) {
    setPrevActiveRole(activeRole);
    setLeadFilter(defaultLeadFilter(activeRole));
  }
  const [temperatureFilter, setTemperatureFilter] = useState('all');
  const [areaFilter, setAreaFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('all');
  const [ownerFilter, setOwnerFilter] = useState('all');
  // The oldest client still waiting for a reply comes first; everyone already answered follows, newest first
  // A tapped notification asked for a list: only its own filters stay on. (The role arriving late resets the view, so again then)
  const [shownList, setShownList] = useState('');
  const listKey = leadList ? `${leadList.seq}|${activeRole}|${currentUser?.uid || ''}` : '';
  if (listKey !== shownList) {
    setShownList(listKey);
    if (leadList) {
      setLeadFilter(leadList.list);
      setOwnerFilter(ownerFilterFor(leadList.who, currentUser?.uid));
      setTemperatureFilter('all'); setAreaFilter('all'); setSourceFilter('all'); setDateFilter('all'); setSearchQuery('');
    }
  }

  // Customer 360 & Add Lead Modal States
  const [showAddLeadModal, setShowAddLeadModal] = useState(false);
  const [addLeadType, setAddLeadType] = useState('buyer'); // which pipeline the add button was pressed in
  // The client file (drawer) opens on «الملف»; the old «ملف العميل» window is gone: its data is the «التفاصيل» tab
  const [drawerTab, setDrawerTab] = useState('work');
  const [selectedLeadIds, setSelectedLeadIds] = useState([]);
  const [quickDrawerLead, setQuickDrawerLead] = useState(null);
  // The drawer shows the live record, so what a save adds (the activity log line, timestamps) appears at once;
  // a client opened from search (not in the list) keeps the copy it was opened with
  const liveDrawerLead = useMemo(() => {
    if (!quickDrawerLead) return null;
    const live = leads.find((l) => String(l.id) === String(quickDrawerLead.id));
    return live ? { ...quickDrawerLead, ...live } : quickDrawerLead;
  }, [quickDrawerLead, leads]);

  // AI Copywriter & Contract Studio Modal States
  const [showAICopywriter, setShowAICopywriter] = useState(false);
  const [showContractStudio, setShowContractStudio] = useState(false);
  // Top bar / command palette asked for one of this panel's modals
  useOpenRequest(openRequest, ['add_lead', 'contract_studio', 'ai_copywriter'], (type) => {
    if (type === 'add_lead') { if (canEditLeads) setShowAddLeadModal(true); }
    else if (type === 'contract_studio') setShowContractStudio(true);
    else setShowAICopywriter(true);
  });

  // Open lead drawer directly when clicking desktop notifications or topbar alerts
  useEffect(() => {
    const handleOpenFromEvent = async (e) => {
      if (typeof window !== 'undefined' && window.__oneline_is_editing_property) return;
      const id = e.detail?.leadId;
      let lead = leads.find((l) => l.id === (id || e.detail?.lead?.id)) || e.detail?.lead;
      // Not in the loaded window: fetch it. The answer opens the file even if the live list changed meanwhile
      if (!lead && id) lead = (await fetchLeadById(id).catch(() => null))?.lead;
      if (!lead) return;
      setQuickDrawerLead(lead);
      if (adminTab !== 'leads' && adminTab !== 'inbox') setAdminTab('leads');
    };
    window.addEventListener('oneline_open_lead', handleOpenFromEvent);
    return () => window.removeEventListener('oneline_open_lead', handleOpenFromEvent);
  }, [leads, adminTab, setAdminTab]);
  // Whoever opened it (a report, the accounts list, a task): an older client joins the list, so edits start from a real copy
  useEffect(() => { if (quickDrawerLead?.id) keepLead?.(quickDrawerLead); }, [quickDrawerLead, keepLead]);
  // …and it is no longer new in the bell (CrmTopbar)
  useEffect(() => { if (quickDrawerLead?.id) window.dispatchEvent(new CustomEvent('oneline_lead_opened', { detail: { leadId: quickDrawerLead.id } })); }, [quickDrawerLead?.id]);
  // A client asked for before this screen was open (a team mention): open it once the list is here
  useEffect(() => {
    const t = setTimeout(() => {
      const found = takePendingLead(leads);
      if (found) setQuickDrawerLead(found);
    }, 0);
    return () => clearTimeout(t);
  }, [leads]);

  // Edit Lead Modal State
  const [editingLead, setEditingLead] = useState(null);
  // People on the team, for «المستشار المسؤول» by name in the edit form
  const teamMembers = useTeamMembers(leads);
  const { tasks: allTasks } = useTasks();
  const [leadFormData, setLeadFormData] = useState({
    name: '',
    phone: '',
    whatsapp: '',
    type: 'buyer',
    status: 'new',
    followUp: '',
    assignedTo: 'Unassigned',
    notes: '',
    budget: '',
    area: '', // chosen in EditLeadModal (required there)
    propertyType: 'apartment'
  });

  // Activity Log Viewer State
  const [viewingLogsLead, setViewingLogsLead] = useState(null);
  const logsBackdropRef = useRef(false);

  useEffect(() => {
    if (!viewingLogsLead) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setViewingLogsLead(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [viewingLogsLead]);


  // Filtered Leads list with Multi-Dimensional Search & Workflow Stages (Memoized)
  const duplicateIds = useMemo(() => duplicatesById(leads), [leads]);
  // What happened last with each client (turned into a listing, «غير مناسب», no answer…): the status cell and two filters
  const situations = useMemo(() => situationKinds(leads, properties), [leads, properties]);
  const situationByListing = useMemo(() => listingByLead(properties, leads), [properties, leads]);
  const listed = needsAll ? dashboardLeads : leads; // by money: every client, not only the newest page
  const filteredLeads = useMemo(() => sortLeads(applyQuick(filterLeads(listed, {
    activeRole, leadFilter, temperatureFilter, areaFilter,
    areaIds: areaFamily(areaFilter, getAreas()), sourceFilter, dateFilter, ownerFilter, searchQuery, duplicateIds, situationById: situations
  }), quick, { tasks: allTasks }), leadSort), [listed, quick, allTasks, activeRole, leadFilter, temperatureFilter, areaFilter, sourceFilter, dateFilter, ownerFilter, searchQuery, duplicateIds, situations, leadSort]);

  // Active Role Permissions and Agent Claim Helper
  const allCurrentRoles = getMergedCrmRoles(getActiveAccessConfig());
  const currentRoleObj = allCurrentRoles.find(r => r.id === activeRole) || CRM_ROLES[0];
  const isSuperAdmin = activeRole === 'super_admin';
  // «يحذف العملاء»: the super admin, or a role that was given it
  const mayDeleteLeads = canDeleteLead(activeRole, perms);

  // Leads saved before desk scoping may lack assignedTo; desk agents' queue queries can't see
  // them. A manager's session files them into the shared pool once (only cloud-synced leads).
  const canAssignAll = userRole === 'super_admin' || userRole === 'sales_manager';
  useEffect(() => {
    if (!canAssignAll || !onUpdateLead || !firebaseConnected) return;
    // Cloud leads only — never push device-local or sample leads to Firestore
    const orphans = leads.filter((l) => l?._cloud && l.id && !l.assignedTo);
    if (orphans.length === 0) return;
    try {
      if (sessionStorage.getItem('oneline_lead_desk_backfill')) return;
      sessionStorage.setItem('oneline_lead_desk_backfill', '1');
    } catch { /* storage unavailable — still backfill */ }
    orphans.forEach((l) => onUpdateLead(l.id, { assignedTo: 'Unassigned' }));
  }, [canAssignAll, onUpdateLead, firebaseConnected, leads]);

  // A client handed to a salesperson before their desk was followed stayed on its old desk, out of
  // that person's queue. A manager's session moves each such client to its owner's desk once.
  const ownerDeskTried = useRef(new Set());
  useEffect(() => {
    if (!canAssignAll || !onUpdateLead || !firebaseConnected || !teamMembers.length) return;
    leads.forEach((l) => {
      if (!l?._cloud || !l.ownerUid || ownerDeskTried.current.has(l.id)) return;
      const member = teamMembers.find((m) => m.uid === l.ownerUid);
      const desk = member ? memberDesk(member) : '';
      if (!desk || l.assignedTo === desk) return;
      ownerDeskTried.current.add(l.id);
      onUpdateLead(l.id, { assignedTo: desk });
    });
  }, [canAssignAll, onUpdateLead, firebaseConnected, leads, teamMembers]);

  // Phones still stored on the lead doc (saved before lead_contacts, or by a browser on an old
  // build) are readable by every CRM role; a manager's session moves them into lead_contacts.
  const contactMigrationTried = useRef(new Set());
  useEffect(() => {
    if (!canAssignAll || !firebaseConnected) return;
    const pending = leads.filter((l) => l?._cloud && l._inlineContact && !contactMigrationTried.current.has(l.id));
    if (pending.length === 0) return;
    pending.forEach((l) => contactMigrationTried.current.add(l.id));
    migrateInlineLeadContacts(pending).catch(() => {});
  }, [canAssignAll, firebaseConnected, leads]);

  // Only a sales role with a team can claim, and only from the shared pool (same as the rules:
  // a desk agent may move a lead between the pool and their own desk, never off someone else's)
  const canClaimLead = (lead) => Boolean(lead) && canEditLeads && !!myDesk && !isSuperRole
    && (!lead.assignedTo || lead.assignedTo === 'Unassigned');
  const handleClaimLead = (leadId) => {
    const lead = leads.find((l) => l.id === leadId);
    if (!onUpdateLead || !canClaimLead(lead)) {
      triggerToast?.(isAr ? 'تقدر تستلم العملاء غير المسندين بس، ولازم يكون ليك فريق' : 'You can only claim unassigned leads, and need a team', 'error');
      return;
    }
    onUpdateLead(leadId, { 
      assignedTo: myDesk,
      assignedAt: new Date().toISOString(),
      lastActivityAt: new Date().toISOString()
    }, lead?.version);
    logAuditEvent({
      actionType: 'LEAD_CLAIMED',
      targetCollection: 'leads',
      targetId: leadId,
      details: { assignedTo: myDesk },
      actor: currentUser
    });
    triggerToast?.(isAr ? 'تم استلام العميل وتعيينه لفريقك' : 'Lead claimed for your team', 'success');
  };

  const { getLocalizedPropertyType, getLocalizedArea, toLeadExportRow } = makeLeadFormatters(isAr, t);

  // Bulk Selection Handlers
  const handleToggleSelectAll = (visibleLeads) => {
    const allSelected = visibleLeads.length > 0 && visibleLeads.every((l) => selectedLeadIds.includes(l.id));
    if (allSelected) {
      setSelectedLeadIds([]);
    } else {
      setSelectedLeadIds(visibleLeads.map(l => l.id));
    }
  };

  const handleToggleSelectOne = (leadId) => {
    if (selectedLeadIds.includes(leadId)) {
      setSelectedLeadIds(prev => prev.filter(id => id !== leadId));
    } else {
      setSelectedLeadIds(prev => [...prev, leadId]);
    }
  };

  const handleBulkAssign = (newAgent, people = []) => {
    const visibleIds = new Set(filteredLeads.map((x) => x.id));
    const picked = selectedLeadIds.filter((id) => visibleIds.has(id));
    if (picked.length === 0 || !newAgent) return;
    const person = personFor(newAgent, people);
    const desks = assignableDesks(activeRole, myDesk || null);
    const deskAllowed = (value) => desks.some((d) => d.value === value);
    const allowed = person ? (person.desk ? deskAllowed(person.desk) : desks.length > 2) : deskAllowed(newAgent);
    if (!canEditLeads || !allowed) {
      if (triggerToast) triggerToast(isAr ? 'صلاحياتك الحالية لا تسمح بتعيين العملاء' : 'Your role cannot assign leads', 'error');
      return;
    }
    // Clients of a colleague stay where they are, and the message counts only the ones that moved
    const me = { uid: currentUser?.uid, name: currentUser?.displayName || currentUser?.name };
    const targetIds = picked.filter((id) => {
      const l = leads.find((x) => x.id === id);
      return !leadChangeBlocked(l, assignmentUpdates(l, newAgent, people), me, managesLeads);
    });
    if (targetIds.length < picked.length) triggerToast?.(LIMIT_MESSAGES.owner[isAr ? 'ar' : 'en'], targetIds.length ? 'info' : 'error');
    if (targetIds.length === 0) return;
    const priorAssignments = targetIds.map(id => {
      const found = leads.find(l => l.id === id);
      return {
        id, assignedTo: found?.assignedTo || 'Unassigned', version: found?.version || 0,
        owner: { ownerName: found?.ownerName || null, claimedBy: found?.claimedBy || null, ownerUid: found?.ownerUid || null }
      };
    });

    targetIds.forEach(id => {
      const leadItem = leads.find(l => l.id === id);
      if (onUpdateLead) onUpdateLead(id, {
        ...assignmentUpdates(leadItem, newAgent, people),
        lastActivityAt: new Date().toISOString()
      }, leadItem?.version);
    });
    logAuditEvent({
      actionType: 'BULK_LEADS_ASSIGNED',
      targetCollection: 'leads',
      targetId: targetIds.join(','),
      details: { newAgent, count: targetIds.length },
      actor: currentUser
    });
    if (triggerToast) {
      triggerToast(
        isAr ? `تم تعيين ${targetIds.length} عميل إلى ${person?.name || newAgent}` : `Assigned ${targetIds.length} leads to ${person?.name || newAgent}`,
        'success',
        {
          onUndo: () => {
            priorAssignments.forEach(({ id, assignedTo, owner, version }) => {
              if (onUpdateLead) onUpdateLead(id, { assignedTo, ...owner, lastActivityAt: new Date().toISOString() }, version + 1);
            });
          },
          undoLabel: isAr ? 'تراجع' : 'Undo',
          duration: 7000
        }
      );
    }
    setSelectedLeadIds([]);
  };

  const handleBulkDelete = async () => {
    const visibleIds = new Set(filteredLeads.map((x) => x.id));
    const idsToDelete = selectedLeadIds.filter((id) => visibleIds.has(id));
    if (idsToDelete.length === 0) return;
    if (!mayDeleteLeads) {
      if (triggerToast) {
        triggerToast(isAr ? 'غير مصرح لك بحذف العملاء (تتطلب صلاحية Super Admin)' : 'Unauthorized: requires Super Admin', 'error');
      }
      return;
    }
    if (await confirm(deletePrompt({ names: leads.filter((l) => idsToDelete.includes(l.id)).map((l) => l.name), isAr }))) {
      setSelectedLeadIds([]);
      if (onDeleteLead) {
        onDeleteLead(idsToDelete);
      }
      logAuditEvent({
        actionType: 'BULK_LEADS_DELETED',
        targetCollection: 'leads',
        targetId: idsToDelete.join(','),
        details: { count: idsToDelete.length },
        actor: currentUser
      });
      if (triggerToast) {
        triggerToast(isAr ? `تم حذف ${idsToDelete.length} عميل بنجاح` : `Deleted ${idsToDelete.length} leads`, 'info');
      }
    }
  };

  const exportLeadRows = (rows, fileName, scope, format = 'csv') => {
    if (!canExport) {
      if (triggerToast) {
        triggerToast(isAr ? 'غير مصرح لك بتصدير بيانات العملاء (تتطلب صلاحية مدير أو مالية)' : 'Unauthorized: requires Manager or Finance role', 'error');
      }
      return;
    }
    if (!rows.length) {
      if (triggerToast) triggerToast(isAr ? 'لا يوجد عملاء لتصديرهم في العرض الحالي' : 'Nothing to export', 'error');
      return;
    }
    if (format === 'legacy-csv') {
      exportToCsv(fileName, rows.map(toLeadExportRow), LEAD_EXPORT_HEADERS);
    } else {
      // Same columns the importer reads, with readable type / area names
      const sheetRows = rows.map((l) => {
        const row = leadToRow(l);
        const typeKey = l.propertyType || l.details?.propertyType;
        const areaKey = l.area || l.details?.area;
        if (typeKey) row['نوع العقار المطلوب'] = getLocalizedPropertyType(typeKey) || typeKey;
        if (areaKey) row['المنطقة'] = getLocalizedArea(areaKey) || areaKey;
        return row;
      });
      exportRows(sheetRows, {
        format,
        baseName: fileName,
        sheetName: 'العملاء',
        jsonPayload: { platform: '1Line Real Estate CRM Leads', timestamp: new Date().toISOString(), leadsCount: rows.length, leads: rows.map(({ _cloud, ...l }) => l) }
      }).catch(() => triggerToast?.(isAr ? 'تعذّر تجهيز الملف' : 'Export failed', 'error'));
    }
    logAuditEvent({
      actionType: format === 'excel' ? 'LEADS_EXPORTED_XLSX' : format === 'json' ? 'LEADS_EXPORTED_JSON' : 'LEADS_EXPORTED_CSV',
      targetCollection: 'leads',
      targetId: scope,
      details: { count: rows.length },
      actor: currentUser
    });
    if (triggerToast) {
      triggerToast(isAr ? `تم تصدير ${rows.length} عميل (${format === 'excel' ? 'Excel' : format === 'json' ? 'JSON' : 'CSV'})` : `Exported ${rows.length} leads`, 'success');
    }
  };

  const handleBulkExportSelected = (format = 'csv') => {
    const visibleIds = new Set(filteredLeads.map((x) => x.id));
    const rows = filteredLeads.filter((l) => selectedLeadIds.includes(l.id) && visibleIds.has(l.id));
    if (rows.length === 0) return;
    exportLeadRows(rows, 'Selected_Leads_Export', 'bulk_selection', format);
  };

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setCrmAuthError('');

    try {
      if (!crmEmailInput || !crmPasswordInput) {
        throw new Error(isAr ? 'الرجاء إدخال البريد الإلكتروني وكلمة المرور' : 'Please enter email and password');
      }
      await loginUser(crmEmailInput, crmPasswordInput);
      setCrmAuthenticated(true);
      triggerToast(isAr ? 'تم تسجيل الدخول بنجاح عبر السحابة!' : 'Logged in successfully via Cloud Auth!');
    } catch (err) {
      console.error(err);
      setCrmAuthError(err.message || (isAr ? 'فشل تسجيل الدخول' : 'Login failed'));
    } finally {
      setLoading(false);
    }
  };

  const handleExportCSV = (rows = leads || [], format = 'csv') => {
    // Always the rows this account can see (scoped, phones masked if needed) — never the
    // app-wide unmasked list
    exportLeadRows(rows, '1Line_Clients', rows === leads ? 'all_leads' : 'filtered_view', format);
  };

  // Full CRM Database JSON Backup (leads + properties + projects + demands + settings), encrypted
  const [exportingBackup, setExportingBackup] = useState(false);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [backupHistory, setBackupHistory] = useState([]);
  const [backupHistoryLoading, setBackupHistoryLoading] = useState(false);

  const refreshBackupHistory = useCallback(async () => {
    setBackupHistoryLoading(true);
    try {
      setBackupHistory(await fetchBackupHistory(20));
    } finally {
      setBackupHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-tab-open, not a render loop
    if (adminTab === 'system_backup' && isSuperRole) refreshBackupHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminTab, isSuperRole]);

  const handleExportBackup = async () => {
    if (!canExport) {
      triggerToast?.(isAr ? 'غير مصرح لك بتصدير النسخ الاحتياطية (تتطلب صلاحية Super Admin أو المالية)' : 'Unauthorized: requires Admin or Finance', 'error');
      return;
    }
    const passRef = { current: '' };
    const ok = await confirm({
      title: isAr ? 'نسخة احتياطية مشفّرة' : 'Encrypted backup',
      message: isAr ? 'هتتصدّر العملاء والعقارات والمشاريع والطلبات والإعدادات في ملف واحد، مشفّر بكلمة السر دي. لو نسيتها، محدش هيقدر يفتح الملف تاني — احتفظ بيها في مكان آمن.' : 'Exports leads, properties, projects, demands and settings into one file, encrypted with this passphrase. Lose it and nobody can open the file again — keep it somewhere safe.',
      confirmLabel: isAr ? 'تشفير وتنزيل' : 'Encrypt & download',
      tone: 'primary',
      body: <BackupPassphrasePrompt isAr={isAr} onChange={(v) => { passRef.current = v; }} />
    });
    if (!ok) return;
    if (!passRef.current || passRef.current.trim().length < 8) {
      triggerToast?.(isAr ? 'كلمة السر لازم تكون 8 حروف على الأقل' : 'Passphrase must be at least 8 characters', 'error');
      return;
    }

    setExportingBackup(true);
    try {
      const snapshot = await fetchFullBackupSnapshot();
      if (!snapshot) throw new Error('fetch-failed');
      const envelope = await encryptBackup({
        platform: '1Line Real Estate CRM Backup',
        timestamp: new Date().toISOString(),
        ...snapshot
      }, passRef.current);
      const counts = Object.fromEntries(Object.entries(snapshot).map(([k, v]) => [k, Array.isArray(v) ? v.length : 0]));
      const totalDocuments = Object.values(counts).reduce((a, b) => a + b, 0);

      const blob = new Blob([JSON.stringify(envelope)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `OneLine_Backup_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      setTimeout(() => { document.body.removeChild(link); URL.revokeObjectURL(url); }, 2000);

      logBackupEvent({ status: 'success', totalDocuments, collectionsCount: Object.keys(counts).length, counts, encrypted: true })
        .then(refreshBackupHistory);
      triggerToast?.(isAr ? `تم تنزيل نسخة مشفّرة (${totalDocuments} سجل) بنجاح!` : `Encrypted backup downloaded (${totalDocuments} records)!`, 'success');
    } catch (err) {
      console.error(err);
      logBackupEvent({ status: 'failed', error: err?.message || 'export-failed' }).then(refreshBackupHistory);
      triggerToast?.(isAr ? 'فشل تجهيز النسخة الاحتياطية' : 'Failed to prepare the backup', 'error');
    } finally {
      setExportingBackup(false);
    }
  };

  // Full CRM Database JSON Restore — accepts an encrypted file from handleExportBackup, or an
  // older plain-JSON leads-only backup (back-compat with files exported before this).
  const handleImportBackup = (e) => {
    if (!isSuperRole && !canExport) {
      triggerToast?.(isAr ? 'غير مصرح لك باستعادة النسخ الاحتياطية (تتطلب صلاحية Super Admin)' : 'Unauthorized: requires Super Admin', 'error');
      return;
    }
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = '';

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const parsed = JSON.parse(event.target.result);
        let snapshot;
        if (isEncryptedBackup(parsed)) {
          const passRef = { current: '' };
          const ok = await confirm({
            title: isAr ? 'كلمة سر الملف المشفّر' : 'Encrypted file passphrase',
            message: isAr ? 'أدخل كلمة السر اللي اتعملت بيها النسخة دي.' : 'Enter the passphrase this backup was encrypted with.',
            confirmLabel: isAr ? 'فك التشفير' : 'Decrypt',
            tone: 'primary',
            body: <BackupPassphrasePrompt isAr={isAr} onChange={(v) => { passRef.current = v; }} />
          });
          if (!ok) return;
          snapshot = await decryptBackup(parsed, passRef.current);
        } else {
          // Legacy plain file: either { leads: [...] } or a bare leads array
          snapshot = { leads: parsed.leads || (Array.isArray(parsed) ? parsed : []) };
        }

        const counts = { leads: snapshot.leads?.length || 0, properties: snapshot.properties?.length || 0, projects: snapshot.projects?.length || 0, demands: snapshot.demands?.length || 0, settings: snapshot.settings?.length || 0 };
        const total = Object.values(counts).reduce((a, b) => a + b, 0);
        if (!total) throw new Error('empty-backup');

        const summary = Object.entries(counts).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`).join(' • ');
        if (!await confirm({
          message: isAr ? `استعادة (${summary}) إلى قاعدة البيانات؟ السجلات الموجودة حالياً مش هتتغير، بيتضاف بس اللي ناقص.` : `Restore (${summary}) into the database? Existing records are left unchanged; only what's missing is added.`,
          tone: 'danger'
        })) return;

        setRestoringBackup(true);
        // Written to Firestore (not this browser): the live data then shows them on every device
        const res = await restoreFullBackupSnapshot(snapshot);
        setRestoringBackup(false);
        if (!res.ok) {
          triggerToast?.(isAr ? `فشلت الاستعادة (${res.reason})` : `Restore failed (${res.reason})`, 'error');
          logBackupEvent({ status: 'failed', error: res.reason || 'restore-failed' }).then(refreshBackupHistory);
          return;
        }
        const restoredTotal = (res.leads?.restored || 0) + ['properties', 'projects', 'demands', 'settings'].reduce((a, k) => a + (res[k]?.restored || 0), 0);
        auditBackupRestored('full_backup', { restored: restoredTotal, fileName: file.name, encrypted: isEncryptedBackup(parsed) });
        logBackupEvent({ status: 'success', restoreOf: counts }).then(refreshBackupHistory);
        triggerToast?.(isAr ? `اتستعاد ${restoredTotal} سجل من ${total}` : `Restored ${restoredTotal} of ${total} records`, restoredTotal ? 'success' : 'info');
      } catch (err) {
        console.error(err);
        triggerToast?.(err?.message === 'Wrong passphrase, or the file is damaged.'
          ? (isAr ? 'كلمة السر غلط، أو الملف تالف' : 'Wrong passphrase, or the file is damaged')
          : (isAr ? 'ملف النسخة الاحتياطية غير صالح!' : 'Invalid backup file'), 'error');
        setRestoringBackup(false);
      }
    };
    reader.readAsText(file);
  };

  // Open Edit Modal for Lead
  const handleOpenEditLead = (lead) => {
    setEditingLead(lead);
    const details = lead.details || {};
    setLeadFormData({
      name: lead.name || '',
      phone: lead.phone || '',
      whatsapp: lead.whatsapp || '',
      email: lead.email || '',
      source: lead.source || 'Direct Entry',
      type: lead.type || 'buyer',
      budget: lead.budget || details.budget || details.expectedPrice || '',
      area: lead.area || details.area || '',
      propertyType: lead.propertyType || details.propertyType || 'apartment',
      notes: lead.notes || '',
      status: lead.status || 'new',
      temperature: lead.temperature || '',
      assignedTo: assigneeValue(lead),
      // datetime-local reads local time: format the stored UTC instant locally, or every save shifts it by the UTC offset
      nextFollowUpAt: (() => {
        const d = lead.nextFollowUpAt ? new Date(lead.nextFollowUpAt) : null;
        if (!d || Number.isNaN(d.getTime())) return '';
        const p = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
      })(),
      followUp: lead.followUp || 'Pending Contact'
    });
  };

  // Save Lead Edits
  const handleSaveLeadEdits = async (e) => {
    e.preventDefault();
    if (!editingLead) return;

    if (!leadFormData.name || !leadFormData.name.trim()) {
      triggerToast(isAr ? 'الاسم بالكامل إلزامي!' : 'Full Name is required!', 'error');
      return;
    }

    // The same name rule as the add form, but only when the name was changed (old clients keep their names)
    if (leadFormData.name.trim() !== String(editingLead.name || '').trim()) {
      const nameErr = nameProblem(leadFormData.name, isAr);
      if (nameErr) { triggerToast(nameErr, 'error'); return; }
    }

    // A role that may edit but not see phones gets them masked («010****78»): keep the stored numbers, validate nothing
    const maskedPhones = /\*/.test(`${leadFormData.phone}${leadFormData.whatsapp}`);
    const cleanWhatsapp = maskedPhones
      ? String(editingLead.whatsapp || editingLead.phone || '')
      : (leadFormData.whatsapp || leadFormData.phone || '').trim().replace(/[\s\-()]/g, '');
    if (!cleanWhatsapp) {
      triggerToast(isAr ? 'رقم الواتساب إلزامي للتواصل!' : 'WhatsApp number is required!', 'error');
      return;
    }

    if (!maskedPhones && leadFormData.phone && !isValidPhoneNumber(leadFormData.phone)) {
      triggerToast(`${isAr ? 'الرقم الأساسي' : 'Primary phone'}: ${phoneProblem(leadFormData.phone, null, isAr)}`, 'error');
      return;
    }

    if (!maskedPhones && cleanWhatsapp && !isValidPhoneNumber(cleanWhatsapp)) {
      triggerToast(`${isAr ? 'الواتساب' : 'WhatsApp'}: ${phoneProblem(cleanWhatsapp, null, isAr)}`, 'error');
      return;
    }

    if (!leadFormData.area) {
      triggerToast(isAr ? 'الموقع / المنطقة بسوهاج إلزامي!' : 'Target Area is required!', 'error');
      return;
    }

    if (!leadFormData.propertyType) {
      triggerToast(isAr ? 'نوع العقار المهتم به إلزامي!' : 'Property Type is required!', 'error');
      return;
    }

    const nowIso = new Date().toISOString();
    const statusChanged = leadFormData.status !== (editingLead.status || 'new');
    if (statusChanged) {
      if (!guardStage(editingLead, { status: leadFormData.status, ...(leadFormData.status === 'lost' ? { lostReason: editingLead.lostReason || 'pending' } : {}) }, { role: activeRole, toast: triggerToast })) return;
      if (leadFormData.status !== 'lost') {
        const check = validateStageTransition(editingLead, leadFormData.status, { userRole: activeRole, isFounderApproved: editingLead.isFounderApproved || activeRole === 'super_admin' });
        if (!check.allowed) {
          triggerToast(check.missingDeliverable, 'error');
          return;
        }
      }
    }
    const updatedLeadData = {
      name: leadFormData.name.trim(),
      // masked numbers are not sent back (the update wrapper also strips phones for these roles)
      ...(maskedPhones ? {} : { phone: leadFormData.phone.trim() || cleanWhatsapp, whatsapp: cleanWhatsapp }),
      email: (leadFormData.email || '').trim(),
      source: leadFormData.source || editingLead.source || 'Direct Entry',
      type: leadFormData.type,
      budget: leadFormData.budget || '',
      area: leadFormData.area,
      propertyType: leadFormData.propertyType,
      notes: leadFormData.notes,
      status: leadFormData.status,
      ...(statusChanged ? { statusUpdatedAt: nowIso } : {}),
      ...(statusChanged && editingLead.status === 'lost' && leadFormData.status !== 'lost' ? { lostReason: null, lostNote: null, lostAt: null } : {}),
      temperature: leadFormData.temperature || '',
      // A changed owner only; a person keeps their name on the lead (utils/assignees)
      ...(leadFormData.assignedTo !== assigneeValue(editingLead) ? assignmentUpdates(editingLead, leadFormData.assignedTo, teamMembers) : { assignedTo: editingLead.assignedTo || 'Unassigned' }),
      nextFollowUpAt: leadFormData.nextFollowUpAt ? new Date(leadFormData.nextFollowUpAt).toISOString() : null,
      followUp: leadFormData.followUp,
      updatedAt: nowIso,
      lastActivityAt: nowIso,
      createdAt: editingLead.createdAt || editingLead.timestamp || nowIso,
      createdBy: editingLead.createdBy || 'system',
      details: {
        ...(editingLead.details || {}),
        budget: leadFormData.budget,
        expectedPrice: leadFormData.budget,
        area: leadFormData.area,
        propertyType: leadFormData.propertyType
      }
    };

    if (onUpdateLead) {
      // Only the boxes that were changed: the rest may have been corrected by a colleague while this form was open
      const saved = await onUpdateLead(editingLead.id, formChanges(updatedLeadData, editingLead, leads.find((l) => l.id === editingLead.id) || editingLead), editingLead.version);
      if (saved === false) return;
    } else {
      setLeads(prev => prev.map(l => l.id === editingLead.id ? { ...l, ...updatedLeadData } : l));
    }

    triggerToast(isAr ? 'تم حفظ وتحديث بيانات العميل بنجاح!' : 'Lead details updated successfully!', 'success');
    setEditingLead(null);
  };

  // Delete Lead
  const handleDeleteLeadClick = async (leadId, leadName) => {
    if (!mayDeleteLeads) {
      if (triggerToast) triggerToast(isAr ? 'حذف العملاء متاح للمدير العام فقط — يمكنك أرشفة العميل بدلاً من ذلك' : 'Only Super Admin can delete leads', 'error');
      return;
    }
    if (await confirm(deletePrompt({ names: [leadName], isAr }))) {
      auditLeadDeleted(leadId);
      if (onDeleteLead) {
        onDeleteLead(leadId);
      } else {
        setLeads(prev => prev.filter(l => l.id !== leadId));
      }
      triggerToast(isAr ? 'تم حذف العميل بنجاح' : 'Lead deleted', 'info');
    }
  };

  // Quick Action Handler (WhatsApp Direct Contact)

  const onWhatsAppClick = (lead) => {
    // Counts as contacting the client (first reply time, last contact), and every tap logs — not just the first.
    // All we actually know is that the app opened WhatsApp for this client, not what got typed or sent, so an
    // open «واتساب» task due today or earlier is closed on that honest wording, never with a made-up outcome.
    if (onUpdateLead && lead?.id) {
      const at = new Date().toISOString();
      const today = dayKeyFrom();
      const dueTask = allTasks.find((t) => t.status === 'open' && String(t.leadId) === String(lead.id) && t.kind === 'whatsapp' && String(t.dueAt || '').slice(0, 10) <= today);
      onUpdateLead(lead.id, {
        ...(firstContactPatch(lead, at) || { lastActivityAt: at }),
        lastContactedAt: at,
        _logAction: dueTask ? `تواصل بالواتساب — اتقفلت مهمة: ${dueTask.title}` : 'تواصل بالواتساب'
      }, lead.version);
      if (dueTask) updateTask(dueTask.id, completion({ uid: currentUser?.uid, name: userDisplayName(currentUser) }));
    }
    auditContactUse(lead, 'whatsapp');
    if (handleWhatsAppAction) {
      handleWhatsAppAction(lead);
    } else {
      let cleanPhone = (lead.whatsapp || lead.phone || '').replace(/[^0-9]/g, '');
      if (cleanPhone.startsWith('0') && cleanPhone.length === 11) {
        cleanPhone = '2' + cleanPhone;
      }
      // The message that fits this client now (utils/clientMessage)
      const text = isAr
        ? clientMessageFor(lead, { agentName: userDisplayName(currentUser) }).msg
        : `Hello ${lead.name || ''}, this is 1Line Real Estate following up on your property request in Sohag.`;
      window.open(`https://wa.me/${formatWhatsAppPhone(cleanPhone)}?text=${encodeURIComponent(text)}`, '_blank');
    }
  };

  // Quick Action Handler (Dispatch Lead to Team / Agent via WhatsApp)
  const onDispatchLeadClick = (lead) => {
    // The link, not the number: it opens for whoever may see this client, and the phone stays out of WhatsApp groups
    const kind = { buyer: ['مشتري', 'Buyer'], seller: ['بائع', 'Seller'], investor: ['مستثمر', 'Investor'], broker: ['وسيط', 'Broker'] }[lead.type]?.[isAr ? 0 : 1];
    const area = lead.details?.area || lead.area;
    const budget = formatBudget(lead.budget || lead.details?.budget || lead.details?.expectedPrice, isAr);
    const facts = [kind, area && (areaNames[area] || area), budget].filter(Boolean).join(' · ');
    const link = `${SITE_URL}/crm?lead=${encodeURIComponent(lead.id)}`;
    const dispatchText = [
      isAr ? `عميل محتاج متابعة: ${lead.name || 'عميل جديد'}` : `Client to follow up: ${lead.name || 'New lead'}`,
      facts,
      isAr ? `الملف والرقم: ${link}` : `File and number: ${link}`
    ].filter(Boolean).join('\n');

    window.open(`https://wa.me/?text=${encodeURIComponent(dispatchText)}`, '_blank');
  };


  // A selection belongs to the list it was made in: changing the view, search or any filter drops it,
  // so a bulk action never reaches clients that are no longer on screen
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelectedLeadIds((prev) => (prev.length ? [] : prev));
  }, [leadFilter, temperatureFilter, areaFilter, searchQuery, sourceFilter, dateFilter, ownerFilter, quick]);

  // Fold duplicate leads into the kept one, then delete the others (delete is admin-only in the rules)
  const handleMergeLeads = async (keepId, otherIds) => {
    const keep = leads.find((l) => l.id === keepId);
    const others = leads.filter((l) => otherIds.includes(l.id));
    if (!keep || others.length === 0 || !onUpdateLead) return false;
    const merged = buildMergedLead(keep, others);
    const otherIds2 = others.map((o) => o.id);
    if (firebaseConnected) {
      // One batch: either the kept lead is updated AND the duplicates are gone, or nothing changes
      const ok = await mergeLeads(keepId, merged, otherIds2);
      if (!ok) {
        triggerToast(isAr ? 'تعذّر الدمج، لم يتغير أي سجل. حاول تاني.' : 'Merge failed; nothing was changed. Try again.', 'error');
        return false;
      }
      setLeads((prev) => prev.filter((l) => !otherIds2.includes(l.id)).map((l) => (l.id === keepId ? { ...l, ...merged } : l)));
    } else {
      await onUpdateLead(keepId, merged);
      for (const o of others) {
        if (onDeleteLead) await onDeleteLead(o.id);
        else setLeads((prev) => prev.filter((l) => l.id !== o.id));
      }
    }
    triggerToast(isAr ? `تم دمج ${others.length} سجل مكرر في عميل واحد` : `Merged ${others.length} duplicate(s)`, 'success');
    return true;
  };

  // Staff looked at a "same phone" group (usually two sell requests) and said they're really two
  // different deals, not a resubmission: stop flagging this exact group, without touching either record
  const handleDismissDuplicates = async (ids = []) => {
    if (!onUpdateLead || ids.length < 2) return;
    for (const id of ids) {
      const lead = leads.find((l) => l.id === id);
      if (!lead) continue;
      const next = [...new Set([...(lead.dupReviewed || []), ...ids.filter((o) => o !== id)])];
      await onUpdateLead(id, { dupReviewed: next }, lead.version);
    }
    triggerToast(isAr ? 'اتسجلوا كعملاء/عروض مختلفة، مش هيتعرضوا كمكررين تاني' : 'Marked as different deals', 'success');
  };

  // «دمج كل المكرر»: each plan (utils/dedupePlan) keeps one request and archives the others (nothing deleted)
  const handleMergeAllDuplicates = async (plans) => {
    if (!plans.length || !onUpdateLead) return false;
    const applyLocal = (list) => setLeads((prev) => prev.map((l) => {
      const plan = list.find((p) => p.keep.id === l.id);
      if (plan) return { ...l, ...plan.merged };
      return list.some((p) => p.others.some((o) => o.id === l.id)) ? { ...l, isArchived: true, mergedInto: String(list.find((p) => p.others.some((o) => o.id === l.id)).keep.id) } : l;
    }));
    if (firebaseConnected) {
      const res = await mergeDuplicateGroups(plans);
      if (res.done && !res.failed) applyLocal(plans);
      if (res.failed) {
        triggerToast(isAr ? `اتدمج ${res.done} عميل، و${res.failed} فشلوا ومتغيرش فيهم حاجة. جرّب تاني.` : `Merged ${res.done}; ${res.failed} failed and were left unchanged.`, 'error');
        return res.done > 0;
      }
    } else {
      for (const p of plans) {
        await onUpdateLead(p.keep.id, p.merged);
        for (const o of p.others) await onUpdateLead(o.id, p.archive);
      }
    }
    triggerToast(isAr ? `اتدمج ${plans.length} عميل مكرر في ملفات موحّدة` : `Merged ${plans.length} duplicate clients`, 'success');
    return true;
  };

  // Login Gate
  // Hooks stay above the early return below (keyboard triage reads the visible rows)
  const [kbdIndex, setKbdIndex] = useLeadKeyboardTriage({ list: filteredLeads, onOpen: setQuickDrawerLead, onWhatsApp: onWhatsAppClick });

  if (!crmAuthenticated) {
    return (
      <CrmLoginGate
        crmAuthError={crmAuthError}
        crmEmailInput={crmEmailInput}
        crmPasswordInput={crmPasswordInput}
        firebaseConnected={firebaseConnected}
        handleLoginSubmit={handleLoginSubmit}
        isAr={isAr}
        loading={loading}
        setCrmEmailInput={setCrmEmailInput}
        setCrmPasswordInput={setCrmPasswordInput}
        setShowPassword={setShowPassword}
        showPassword={showPassword}
      />
    );
  }

  // Enterprise Dashboard Navigation Tabs
  return (
    <div className="enterprise-crm-hub">
      {/* 📊 TAB 1: EXECUTIVE DECISION-BASED DASHBOARD (CEO / SALES REP DUAL-MODE) */}
      {adminTab === 'dashboard' && (
        <CrmExecutiveDashboard
          leads={dashboardLeads}
          coverage={fullStats.coverage}
          properties={properties}
          demands={demands}
          projects={projects}
          activeRole={activeRole}
          currentRoleObj={currentRoleObj}
          isAr={isAr}
          onSwitchTab={(tab) => {
            if (tab === 'properties') onSwitchToProperties?.();
            else if (tab === 'demands') onSwitchToDemands?.();
            else if (tab === 'projects') onSwitchToProjects?.();
            else setAdminTab(tab);
          }}
          onOpenLead={(lead) => setQuickDrawerLead(lead)}
          onOpenDemand={() => onSwitchToDemands?.()}
          onFilterLeads={(filterKey) => {
            setLeadFilter(filterKey);
            setAdminTab('leads');
          }}
          onOpenContractStudio={() => setShowContractStudio(true)}
          deskView={!seesAllLeads}
          scopeDesk={myDesk || null}
          showMoney={isSuperRole || canViewFinance(perms) || perms.includes('ld.manage')}
          onOpenCopywriter={() => setShowAICopywriter(true)}
        />
      )}

      {/* 📥 TAB 1.5: SMART TRIAGE INBOX */}
      {adminTab === 'inbox' && (
        <CrmInboxPanel
          leads={leads}
          properties={properties}
          currentUser={currentUser}
          userRole={activeRole}
          userDesk={myDesk}
          canArchive={managesLeads}
          lang={lang}
          onUpdateLead={onUpdateLead}
          onOpenLead={(lead) => setQuickDrawerLead(lead)}
          onConvertToProperty={onConvertToProperty}
          triggerToast={triggerToast}
          onAddNewLead={onAddNewLead}
          canEditLeads={canEditLeads}
        />
      )}

      {/* 🎯 TAB 2: KANBAN DEALS PIPELINE */}
      {adminTab === 'kanban' && (
        <KanbanPipeline
          leads={leads}
          properties={properties}
          onUpdateLead={onUpdateLead}
          onDeleteLead={mayDeleteLeads ? onDeleteLead : undefined}
          onOpenEditLead={handleOpenEditLead}
          onOpenLead={(lead) => setQuickDrawerLead(lead)}
          onAddLeadClick={canEditLeads ? (type) => { setAddLeadType(type || 'buyer'); setShowAddLeadModal(true); } : undefined}
          lang={lang}
          triggerToast={triggerToast}
          activeRole={activeRole}
          currentUser={currentUser}
          canArchive={managesLeads}
        />
      )}

      {/* ✨ TAB 3: SMART MATCHING ENGINE */}
      {adminTab === 'matching' && (
        <SmartMatchingHub
          leads={leads}
          properties={properties}
          demands={demands}
          onUpdateLead={onUpdateLead}
          onOpenLead={(lead) => setQuickDrawerLead(lead)}
          lang={lang}
          triggerToast={triggerToast}
        />
      )}

      {/* 👥 TAB 4: LEADS HUB (ENTERPRISE CUSTOMER 360° DATABASE) */}
      {adminTab === 'leads' && (
        <LeadsTab
          mayAssignTasks={isSuperRole || canAssignTasks(perms)}
          activeRole={activeRole}
          areaFilter={areaFilter}
          currentRoleObj={currentRoleObj}
          filteredLeads={filteredLeads}
          getLocalizedArea={getLocalizedArea}
          getLocalizedPropertyType={getLocalizedPropertyType}
          handleBulkAssign={handleBulkAssign}
          handleBulkDelete={handleBulkDelete}
          handleBulkExportSelected={handleBulkExportSelected}
          handleClaimLead={handleClaimLead}
          handleDeleteLeadClick={handleDeleteLeadClick}
          handleExportCSV={handleExportCSV}
          onImportLeads={onImportLeads}
          handleOpenEditLead={handleOpenEditLead}
          handleToggleSelectAll={handleToggleSelectAll}
          handleToggleSelectOne={handleToggleSelectOne}
          isAr={isAr}
          isSuperAdmin={isSuperAdmin}
          canDeleteLeads={mayDeleteLeads}
          canArchive={managesLeads}
          kbdIndex={kbdIndex}
          lang={lang}
          leadFilter={leadFilter}
          leads={leads}
          onConvertToProperty={onConvertToProperty}
          onDispatchLeadClick={onDispatchLeadClick}
          onUpdateLead={onUpdateLead}
          onWhatsAppClick={onWhatsAppClick}
          duplicateIds={duplicateIds}
          onMergeLeads={handleMergeLeads}
          onDismissDuplicates={handleDismissDuplicates}
          onMergeAllDuplicates={handleMergeAllDuplicates}
          canMergeLeads={mayDeleteLeads}
          canEdit={canEditLeads}
          canExport={canExport}
          canClaimLead={canClaimLead}
          canCloseDeals={isSuperRole || canCloseDealsPerm(perms)}
          demands={demands}
          intake={intake}
          seesAccounts={seesAccounts}
          sourceFilter={sourceFilter}
          setSourceFilter={setSourceFilter}
          dateFilter={dateFilter}
          ownerFilter={ownerFilter}
          situations={situations}
          listingByLead={situationByListing}
          setOwnerFilter={setOwnerFilter}
          setDateFilter={setDateFilter}
          leadSort={leadSort}
          quick={quick}
          setQuick={setQuick}
          loadingAll={needsAll && fullStats.loading}
          setLeadSort={setLeadSort}
          searchQuery={searchQuery}
          selectedLeadIds={selectedLeadIds}
          setAreaFilter={setAreaFilter}
          setKbdIndex={setKbdIndex}
          setLeadFilter={setLeadFilter}
          setQuickDrawerLead={setQuickDrawerLead}
          setSearchQuery={setSearchQuery}
          setSelectedLeadIds={setSelectedLeadIds}
          setShowAddLeadModal={setShowAddLeadModal}
          setTemperatureFilter={setTemperatureFilter}
          setViewingProfileLead={(l) => { setDrawerTab('client'); setQuickDrawerLead(l); }}
          temperatureFilter={temperatureFilter}
          triggerToast={triggerToast}
        />
      )}

      {/* 🏆 TAB 5: TEAM COMMISSIONS & LEADERBOARD */}
      {adminTab === 'agents' && (
        <>
          <AgentCommissionLeaderboard
            leads={dashboardLeads}
            canSeeMoney={isSuperRole || canViewFinance(perms)}
            lang={lang}
          />
          {(isSuperRole || perms.includes('ld.manage')) && <SellerReportPanel leads={dashboardLeads} lang={lang} />}
        </>
      )}

      {/* 📣 Campaign report: leads, visits and cost per ad campaign (managers) */}
      {adminTab === 'campaigns' && (
        (isSuperRole || perms.includes('ld.manage')) ? (
          <CampaignReportPanel onOpenLead={(l) => setQuickDrawerLead(l)} leads={dashboardLeads} properties={properties} lang={lang} seesPhones={seesPhones} triggerToast={triggerToast} />
        ) : (
          <div className="crm-table-container">{isAr ? 'تقرير الحملات للمدير العام ومديري المبيعات.' : 'The campaign report is for admins and sales managers.'}</div>
        )
      )}

      {/* 📊 Reports hub: sales, portfolio, demands and services over any dates, plus links to the other reports (managers) */}
      {adminTab === 'performance' && (
        (isSuperRole || perms.includes('ld.manage')) ? (
          <Suspense fallback={<div className="crm-table-container"><Skeleton lines={6} height={22} /></div>}>
            <ReportsHub
              leads={dashboardLeads}
              coverage={fullStats.coverage}
              onRefresh={fullStats.refresh}
              properties={properties}
              demands={demands}
              intake={intake}
              members={teamMembers}
              me={{ uid: currentUser?.uid, name: userDisplayName(currentUser) }}
              canManage
              canExport={canExport}
              seesPhones={seesPhones}
              isFounder={isSuperRole}
              canSeeMoney={isSuperRole || canViewFinance(perms)}
              triggerToast={triggerToast}
              areaNames={areaNames}
              lang={lang}
              onOpenTab={onSwitchTab}
              onOpenLead={(l) => setQuickDrawerLead(l)}
              onConvertToProperty={onConvertToProperty}
            />
          </Suspense>
        ) : (
          <div className="crm-table-container">{isAr ? 'مركز التقارير للمدير العام ومديري المبيعات.' : 'Reports are for admins and sales managers.'}</div>
        )
      )}

      {/* Team chat: one thread for the whole team */}
      {adminTab === 'chat' && <TeamChatPanel lang={lang} />}

      {/* ✅ Tasks: today's work across all clients (a manager can switch to the whole team's) */}
      {adminTab === 'tasks' && (
        <TasksPanel
          leadsHasMore={leadsHasMore}
          leads={leads}
          properties={properties}
          members={teamMembers}
          me={{ uid: currentUser?.uid, name: userDisplayName(currentUser) }}
          canManage={isSuperRole || canAssignTasks(perms)}
          lang={lang}
          triggerToast={triggerToast}
          onOpenLead={(l) => setQuickDrawerLead(l)}
          onUpdateLead={onUpdateLead}
          onWhatsApp={onWhatsAppClick}
        />
      )}

      {/* The viewings calendar */}
      {adminTab === 'viewings' && (
        <ViewingsPanel
          leads={leads}
          properties={properties}
          lang={lang}
          activeRole={activeRole}
          canEdit={canEditLeads}
          onUpdateLead={onUpdateLead}
          onOpenLead={(l) => setQuickDrawerLead(l)}
          triggerToast={triggerToast}
        />
      )}

      {/* 📑 TAB 6: FINANCIALS & INSTALLMENT BUILDER */}
      {adminTab === 'financials' && (
        <PaymentScheduleBuilder
          properties={properties}
          leads={leads}
          lang={lang}
          canIssueReceipts={isSuperRole || canManagePayments(activeRole, perms)}
          triggerToast={triggerToast}
        />
      )}

      {/* 📢 TAB 7: RETARGETING CAMPAIGNS HUB */}
      {adminTab === 'retargeting' && !canRetarget && (
        <div className="crm-table-container" style={{ padding: '32px', textAlign: 'center', color: 'var(--crm-muted)' }}>
          {isAr ? 'حملات إعادة الاستهداف متاحة لفريق المبيعات والإدارة فقط.' : 'Retargeting campaigns are for the sales team and managers only.'}
        </div>
      )}
      {adminTab === 'retargeting' && canRetarget && (
        <RetargetingHub
          leads={leads}
          properties={properties}
          onUpdateLead={onUpdateLead}
          lang={lang}
          triggerToast={triggerToast}
        />
      )}

      {/* 📊 TAB 8: VISITOR INTELLIGENCE & CLICKSTREAM */}
      {(adminTab === 'visitor_intelligence' || adminTab === 'analytics') && (
        (isSuperRole || perms.includes('ld.manage')) ? (
          <VisitorIntelligencePanel
            properties={properties}
            leads={dashboardLeads}
            onOpenLead={(lead) => setQuickDrawerLead(lead)}
            lang={lang}
          />
        ) : (
          <div className="crm-table-container">{isAr ? 'تحليلات الزوار متاحة للمدير العام ومديري المبيعات.' : 'Visitor analytics are available to admins and sales managers.'}</div>
        )
      )}

      {/* 🏛️ TAB 9: CORPORATE & FOUNDER CMS */}
      {/* Company identity, backups and automation: super admin only. (Note: Firestore rules allow public lead creation for web forms, so backup restoration must enforce super admin client-side and via staff role check) */}
      {['founder_cms', 'system_backup', 'automation'].includes(adminTab) && !isSuperRole && (
        <div className="crm-table-container" style={{ padding: '32px', textAlign: 'center', color: 'var(--crm-muted)' }}>
          {isAr ? 'القسم ده للمدير العام بس.' : 'This section is for the super admin only.'}
        </div>
      )}
      {adminTab === 'founder_cms' && isSuperRole && (
        <FounderCmsPanel
          lang={lang}
          triggerToast={triggerToast}
        />
      )}

      {/* 🛡️ TAB 9.5: SYSTEM BACKUP & RESTORE (ADMIN ONLY) */}
      {adminTab === 'system_backup' && isSuperRole && (
        <SystemBackupTab
          handleExportBackup={handleExportBackup}
          handleImportBackup={handleImportBackup}
          isAr={isAr}
          exporting={exportingBackup}
          restoring={restoringBackup}
          history={backupHistory}
          historyLoading={backupHistoryLoading}
          onRefreshHistory={refreshBackupHistory}
        />
      )}

      {/* ⚙️ TAB 10: AUTOMATION & WEBHOOKS */}
      {adminTab === 'automation' && isSuperRole && (
        <AutomationTab
          isAr={isAr}
          leads={leads}
          onUpdateLead={onUpdateLead}
          triggerToast={triggerToast}
        />
      )}

      {/* 🤖 AI COPYWRITER MODAL */}
      {showAICopywriter && (
        <AICopywriterModal
          isOpen={showAICopywriter}
          onClose={() => setShowAICopywriter(false)}
          properties={properties}
          lang={lang}
          triggerToast={triggerToast}
        />
      )}

      {/* ✏️ EDIT LEAD DETAILS MODAL */}
      {editingLead && (
        <EditLeadModal
          handleSaveLeadEdits={handleSaveLeadEdits}
          isAr={isAr}
          leadFormData={leadFormData}
          setEditingLead={setEditingLead}
          setLeadFormData={setLeadFormData}
          userRole={activeRole}
          people={teamMembers}
          t={t}
        />
      )}

      {/* 🕒 ACTIVITY LOG VIEWER MODAL */}
      {viewingLogsLead && (
        <div
          className="track-modal-backdrop"
          onMouseDown={(e) => { logsBackdropRef.current = e.target === e.currentTarget; }}
          onClick={(e) => {
            if (e.target === e.currentTarget && logsBackdropRef.current) setViewingLogsLead(null);
          }}
        >
          <div className="property-form-modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '540px' }}>
            <div className="modal-form-header">
              <h3>
                <Clock size={18} style={{ marginInlineEnd: '6px', color: 'var(--crm-accent-text)' }} />
                {isAr ? `سجل تدقيق العمليات: ${viewingLogsLead.name}` : `Activity Audit Log: ${viewingLogsLead.name}`}
              </h3>
              <button type="button" className="drawer-close-btn" onClick={() => setViewingLogsLead(null)} aria-label="Close">
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: '16px 0', display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '350px', overflowY: 'auto' }}>
              {(!viewingLogsLead.activityLogs || viewingLogsLead.activityLogs.length === 0) ? (
                <p style={{ textAlign: 'center', color: 'var(--crm-muted)', padding: '20px' }}>
                  {isAr ? 'لا توجد سجلات تدقيق سابقة لهذا العميل' : 'No recorded activity logs'}
                </p>
              ) : (
                viewingLogsLead.activityLogs.map((log, idx) => (
                  <div key={idx} style={{
                    padding: '10px 14px',
                    background: 'rgba(255,255,255,0.03)',
                    border: '1px solid var(--border-light)',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: 'var(--crm-text-base)'
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <strong style={{ color: 'var(--crm-positive)' }}>{log.action}</strong>
                      <span style={{ fontSize: 'var(--crm-text-xs)', color: 'var(--crm-muted)' }}>
                        {new Date(log.timestamp).toLocaleTimeString(isAr ? 'ar-EG-u-nu-latn' : 'en-US')} - {new Date(log.timestamp).toLocaleDateString(isAr ? 'ar-EG-u-nu-latn' : 'en-US')}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="cms-modal-actions" style={{ marginTop: '10px' }}>
              <button type="button" className="btn btn-outline btn-full" onClick={() => setViewingLogsLead(null)}>
                {isAr ? 'إغلاق' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ➕ MODAL: ADD NEW LEAD DIRECTLY */}
      {showAddLeadModal && (
        <AddLeadModal
          isOpen={showAddLeadModal}
          initialType={addLeadType}
          onClose={() => { setShowAddLeadModal(false); setAddLeadType('buyer'); }}
          leads={allLeads}
          onAddLead={(newLeadPayload) => {
            if (onAddNewLead) {
              // Who added them, so the phone alert «عميل جديد ليك» does not tell a person about their own entry
              onAddNewLead({ ...newLeadPayload, lastEditedBy: userDisplayName(currentUser, 'مستخدم 1Line'), lastEditedUid: currentUser?.uid || null });
            } else {
              // Local-only fallback: give the lead an id so it can be opened, edited and moved
              setLeads(prev => [{ id: newLeadPayload.id || `lead-${Date.now()}`, ...newLeadPayload }, ...prev]);
            }
          }}
          lang={lang}
          triggerToast={triggerToast}
          userRole={activeRole}
        />
      )}

      {/* 📄 MODAL: OFFICIAL CONTRACT STUDIO */}
      {showContractStudio && (
        <ContractStudioModal
          isOpen={showContractStudio}
          onClose={() => setShowContractStudio(false)}
          leads={leads}
          properties={properties}
          lang={lang}
          triggerToast={triggerToast}
        />
      )}

      {/* ⚡ DRAWER: HIGH-VELOCITY LEAD QUICK DRAWER */}
      <LeadQuickDrawer
        lead={liveDrawerLead}
        tab={drawerTab}
        onTabChange={setDrawerTab}
        onClose={() => { setQuickDrawerLead(null); setDrawerTab('work'); }}
        onUpdateLead={(leadId, updatedData, expectedVer) => {
          const result = onUpdateLead ? onUpdateLead(leadId, updatedData, expectedVer) : undefined;
          if (result !== false) {
            setQuickDrawerLead(prev => prev && prev.id === leadId ? { ...prev, ...updatedData } : prev);
          }
          return result;
        }}
        onDeleteLead={mayDeleteLeads ? onDeleteLead : undefined}
        canDeleteLeads={mayDeleteLeads}
        canEditClient={canEditLeads}
        canSeeMoney={isSuperRole || canViewFinance(perms)}
        canRecordMoney={isSuperRole || canEditFinance(perms)}
        onConvertToProperty={onConvertToProperty}
        onNavigate={(l) => setQuickDrawerLead(l)}
        properties={properties}
        demands={demands}
        filteredLeads={filteredLeads}
        allLeads={leads}
        isAr={isAr}
        triggerToast={triggerToast}
        activeRole={activeRole}
        mayAssignTasks={isSuperRole || canAssignTasks(perms)}
        seesAccounts={seesAccounts}
        intake={intake}
      />

      {/* ⚠️ MODAL: CONCURRENCY CONFLICT RESOLUTION */}
      {conflictModalState.isOpen && (
        <ConcurrencyConflictModal
          isOpen={conflictModalState.isOpen}
          conflictData={conflictModalState.conflictData}
          isAr={isAr}
          onClose={() => setConflictModalState({ isOpen: false, conflictData: null, pendingUpdate: null })}
          onReload={() => {
            setConflictModalState({ isOpen: false, conflictData: null, pendingUpdate: null });
            triggerToast?.(isAr ? 'اتساب تعديل زميلك، وتعديلك ماتسجّلش' : 'Kept their change; yours was not saved', 'info');
          }}
          onOverwrite={() => {
            if (conflictModalState.pendingUpdate && rawUpdateLead) {
              const { id, fields } = conflictModalState.pendingUpdate;
              const currentLead = leads.find((l) => l.id === id);
              const nextVersion = (currentLead?.version || 1) + 1;
              rawUpdateLead(id, {
                ...fields,
                version: nextVersion,
                lastEditedBy: currentUser?.name || 'مستشار 1Line',
                lastEditedUid: currentUser?.uid || null
              });
              setConflictModalState({ isOpen: false, conflictData: null, pendingUpdate: null });
              triggerToast?.(isAr ? 'تم حفظ التعديل وتجاوز النسخة السابقة' : 'Changes saved with overwrite', 'warn');
            }
          }}
        />
      )}
    </div>
  );
};

export default CrmAdminPanel;
