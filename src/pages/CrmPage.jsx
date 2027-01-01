import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Lock, ShieldCheck, Sparkles, KeyRound, Eye, EyeOff, AlertTriangle } from 'lucide-react';

import CrmAdminPanel from '../components/CrmAdminPanel';
import { CRM_ROLES, getMergedCrmRoles } from '../components/crm/crmRoles';
import { subscribeToAccessConfig, getActiveAccessConfig } from '../services/accessConfig';
import PropertyManagerPanel from '../components/crm/PropertyManagerPanel';
import MegaProjectsManagerPanel from '../components/crm/MegaProjectsManagerPanel';
import DemandsManagerPanel from '../components/crm/DemandsManagerPanel';
import FounderCmsPanel from '../components/crm/FounderCmsPanel';
import AreaManagerPanel from '../components/crm/AreaManagerPanel';
import AdCampaignsPanel from '../components/crm/AdCampaignsPanel';
import SystemSection, { RestrictedSection } from '../components/crm/SystemSection';
import { announceNewLeads, announceDownloads, announceIntake } from '../utils/newLeadAlerts';
import { unlockChimeOnFirstTouch } from '../utils/notificationHub';
import { getDynamicPhone } from '../utils/founderCmsData';
import { fetchLeadById, subscribeToClientDownloads, subscribeToIntake, stripStaffIdentity, updateTask, addTaskWithId, loadSettings } from '../firebaseLazy';
import { hasStaffIdentity } from '../utils/publishApproval';
import useIdleLock from '../components/crm/useIdleLock';
import { setManifestFor } from '../utils/appManifest';
import { markCrmActive, LOCKED_FLAG } from '../utils/idleLock';
import { pushLocalSettingsMissingFromCloud } from '../utils/settingsCloudSync';
import { RemoteInspectionsPanel, TradeInsPanel } from '../components/crm/ExpatIntakePanels';
import GoLiveWizardModal from '../components/crm/GoLiveWizardModal';
import CrmSidebar from '../components/crm/CrmSidebar';
import CrmTopbar from '../components/crm/CrmTopbar';
import { useTeamDirectorySync } from '../hooks/useTeamDirectory';
import { useMentionsSync } from '../hooks/useMentions';
import { requestOpenLead } from '../utils/openLead';
import { playNotificationChime } from '../utils/notificationHub';
import CrmCommandPalette from '../components/crm/CrmCommandPalette';
import PushReminderPrompt from '../components/crm/PushReminderPrompt';
import TaskReminders from '../components/crm/TaskReminders';
import MessagesHub from '../components/crm/MessagesHub';
import { useCampaignNames } from '../utils/campaignNames';
import AlertHealthBanner from '../components/crm/AlertHealthBanner';
import SectionBoundary from '../components/common/SectionBoundary';
import LeadsLoadError from '../components/crm/LeadsLoadError';
import NewVersionNotice from '../components/crm/NewVersionNotice';
import { BRAND } from '../config/siteConfig';
import '../components/crm/CrmLayout.css';
import '../components/crm/crm-luxury.css';
import '../components/crm/crm-dark-surfaces.css';
import '../components/crm/crm-density.css';
import '../styles/crm-bridge.css';
import '../components/crm/crm-mobile-modals.css';
import '../components/crm/crm-type.css';
import { MotionRoot, ConfirmProvider } from '../components/ui';
import CrmContentArea from '../components/crm/CrmContentArea';
import { isFirebaseAuthAvailable, loginUser, requestPasswordReset } from '../firebaseService';
import { useAuth } from '../context/AuthContext';
import { useTasks, useTasksSync, setHiddenTaskLeads } from '../hooks/useTasks';
import { isSignupOnly } from '../utils/crmLeadViews';
import { usePrivateChats, usePrivateChatsSync } from '../hooks/usePrivateChats';
import { taskCounts, tasksOfEndedLeads, autoCompletion } from '../utils/tasks';
import { cadenceTasks, cadenceToStop, leadsNeedingCadence } from '../utils/followUpCadence';
import { matchLeadForDownload, downloadLogEntry, downloadFollowUpTask } from '../utils/downloadLeadLink';
import CallOutcomePrompt from '../components/crm/CallOutcomePrompt';
import WhatsAppSentPrompt from '../components/crm/WhatsAppSentPrompt';
import { useProperties } from '../context/PropertiesContext';
import { canEditInventory, canPublishInventory } from '../utils/accessModel';
import { canEditProperties, canEditLeadsRole, canExportCsv, DESK_BY_ROLE, scopeLeadsForAccess } from '../utils/rbacRules';
import { permsOfRole, PERM_IDS, LEGACY_DESK, canAssignTasks } from '../utils/accessModel';
import { verifyAdminCredentials, checkRateLimit, recordFailedAttempt, resetFailedAttempts } from '../utils/securityShield';
import { getAreas } from '../utils/areasData';
import { findExistingLeadListing } from '../utils/listingDedupe';
import { buildPrepopulatedPropertyFromLead, mergeInspectionDataIntoListing } from '../utils/supplyGapMatcher';
import { userDisplayName } from '../utils/assignees';
import { leadListFromUrl } from '../utils/leadListLink';
import { checkPasswordOffline, canUnlockOffline, offlineNow, unlockDevice, OFFLINE_DAYS } from '../utils/offlineSession';
import { prepareOfflineCrm } from '../utils/offlineShell';
import { useLeadCountsSync } from '../hooks/useLeadCounts';
import OfflineBar from '../components/crm/OfflineBar';
import { setActorName } from '../utils/actorName';
import './CrmPage.app.css';
import '../components/crm/touch-targets.css';

// Sections a link can open directly: /crm?tab=… (desktop-app shortcuts, WhatsApp alerts, tapped notifications)
const URL_TABS = ['inbox', 'dashboard', 'leads', 'kanban', 'matching', 'properties', 'demands', 'projects', 'expat', 'trade_ins', 'chat', 'tasks', 'viewings'];

export default function CrmPage({
  lang = 'ar',
  leads = [],
  setLeads,
  properties = [],
  onAddProperty,
  onUpdateProperty,
  onDeleteProperty,
  projects = [],
  onAddProject,
  onUpdateProject,
  onDeleteProject,
  crmAuthenticated,
  setCrmAuthenticated,
  onLogout,
  triggerToast,
  onUpdateLead,
  onDeleteLead,
  onAddNewLead,
  demands = [],
  onAddDemand,
  onApproveDemand,
  onUpdateDemand,
  onDeleteDemand,
  onUnpublishDemand
}) {
  const { isAuthInitializing, authSlow, currentUser, userRole, lockCrm, unlockCrm } = useAuth();
  const { handleImportProperties, handleImportLeads, requestLiveCatalog, leadsHasMore } = useProperties();
  // Staff edit the catalog: switch from the cached public copy to the live listener
  useEffect(() => { if (currentUser) requestLiveCatalog(); }, [currentUser, requestLiveCatalog]);
  // The activity log names who did each thing
  useEffect(() => { setActorName(userDisplayName(currentUser), currentUser?.uid); return () => setActorName(''); }, [currentUser]);
  // Desktop-app shortcuts open a section directly: /crm?tab=inbox, /crm?open=add_lead
  const [activeTab, setActiveTab] = useState(() => {
    const t = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('tab') : null;
    return URL_TABS.includes(t) ? t : 'dashboard';
  });

  // Development auto-auth helper via query param (?dev_auth=true)
  useEffect(() => {
    if (import.meta.env?.DEV && typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('dev_auth') === 'true') {
        try {
          sessionStorage.setItem('crm_auth', 'true');
          sessionStorage.removeItem(LOCKED_FLAG);
          markCrmActive();
          setCrmAuthenticated(true);
        } catch { /* storage unavailable */ }
      }
    }
  }, [setCrmAuthenticated]);
  // Once signed in, keep the CRM's own files on the device so it opens without internet
  useEffect(() => (crmAuthenticated ? prepareOfflineCrm() : undefined), [crmAuthenticated]);
  // While the CRM is open, "Install" installs the 1Line CRM app (crm.webmanifest), not the site
  useEffect(() => {
    setManifestFor('/crm');
    return () => setManifestFor('/');
  }, []);
  // "Open this modal" requests from the top bar, command palette and dashboard shortcuts.
  // The target panel opens it once (useOpenRequest); leaving that tab drops the request.
  const [openRequest, setOpenRequest] = useState(null);
  if (openRequest && openRequest.tab !== activeTab) setOpenRequest(null);
  // A tapped notification opens the clients it counted: /crm?tab=leads&list=late&who=me (utils/reminderDigest.js)
  const [leadList, setLeadList] = useState(() => leadListFromUrl(typeof window !== 'undefined' ? window.location.search : ''));
  if (leadList && activeTab !== 'leads') setLeadList(null);
  const requestOpen = (type) => {
    // Never open a form the role can't save (the same checks guard the handlers themselves)
    const allowed = { add_lead: can.editLeads, add_property: can.editListings, add_demand: can.manageDemands, add_project: can.editProjects }[type];
    if (allowed === false) {
      if (triggerToast) triggerToast(lang === 'ar' ? 'صلاحياتك الحالية لا تسمح بهذا الإجراء' : 'Your role does not allow this action', 'error');
      return;
    }
    const ADMIN_PANEL_TABS = ['inbox', 'dashboard', 'leads', 'kanban', 'matching', 'agents', 'financials', 'retargeting', 'campaigns', 'performance', 'tasks', 'viewings', 'chat', 'analytics'];
    const tab = { add_lead: 'leads', add_property: 'properties', add_demand: 'demands', add_project: 'projects' }[type]
      || (ADMIN_PANEL_TABS.includes(activeTab) ? activeTab : 'dashboard');
    setActiveTab(tab);
    setOpenRequest({ type, tab, seq: Date.now() });
  }; // 'dashboard' | 'leads' | 'kanban' | 'properties' | 'demands' | 'projects' | 'financials' | 'matching' | 'analytics' | 'system'
  const [accessCfg, setAccessCfg] = useState(getActiveAccessConfig);
  useEffect(() => subscribeToAccessConfig(setAccessCfg), []);
  const allRoles = getMergedCrmRoles(accessCfg);

  // Fail closed: a signed-in account whose role is unknown (e.g. 'agent' from a claims error)
  // gets read-only 'viewer'. Only the local-password session (no Firebase user) is super_admin.
  const knownRole = (r) => (allRoles.some((x) => x.id === r) ? r : null);
  const ROLE_ALIASES = { admin: 'super_admin' };
  const resolveRole = (r) => knownRole(ROLE_ALIASES[r] || r);
  // The local-password session exists only for a build with no Firebase at all (offline demo,
  // nothing to protect). With Firebase configured — dev builds included — a role comes only from
  // the signed-in account's token.
  const hasLocalSessionFlag = !isFirebaseAuthAvailable()
    && typeof window !== 'undefined' && sessionStorage.getItem('crm_auth') === 'true';
  const verifiedUserRole = currentUser
    ? (resolveRole(currentUser.role) || 'viewer')
    : (resolveRole(userRole) || (hasLocalSessionFlag ? 'super_admin' : 'viewer'));
  const isSuperAdminUser = verifiedUserRole === 'super_admin';
  // Older saves stamped the staff email on public listings / projects; the general manager's
  // session removes it once (src/utils/publishApproval.js STAFF_IDENTITY_FIELDS)
  const identityCleanTried = useRef(false);
  useEffect(() => {
    if (identityCleanTried.current || !isSuperAdminUser) return;
    const props = properties.filter(hasStaffIdentity).map((p) => p.id);
    const projs = projects.filter(hasStaffIdentity).map((p) => p.id);
    if (props.length === 0 && projs.length === 0) return;
    identityCleanTried.current = true;
    stripStaffIdentity('properties', props).catch(() => {});
    stripStaffIdentity('projects', projs).catch(() => {});
  }, [isSuperAdminUser, properties, projects]);
  // null = "no simulation": follows the verified role until the super admin picks another one
  const [simulatedRole, setSimulatedRole] = useState(null);
  const selectedRole = isSuperAdminUser && knownRole(simulatedRole) ? simulatedRole : verifiedUserRole;
  const setSelectedRole = (r) => setSimulatedRole(r === 'super_admin' ? null : r);
  const activeRole = isSuperAdminUser ? selectedRole : verifiedUserRole;
  const isSimulationMode = isSuperAdminUser && selectedRole !== 'super_admin';

  // Permission enforcement on the mutation handlers themselves — the panels only render
  // buttons, so hiding UI alone would leave viewer/finance able to edit inventory.
  // Effective permissions and team: the account's own (from its token), or — while the super admin
  // previews another role — that role's set, so the preview shows what that role really gets.
  const userPerms = isSimulationMode
    ? permsOfRole(accessCfg, activeRole)
    : (activeRole === 'super_admin' ? PERM_IDS : (Array.isArray(currentUser?.perms) ? currentUser.perms : permsOfRole(accessCfg, activeRole)));
  const userDesk = isSimulationMode
    ? (LEGACY_DESK[activeRole] || DESK_BY_ROLE[activeRole] || '')
    : (currentUser?.desk || LEGACY_DESK[activeRole] || DESK_BY_ROLE[activeRole] || '');
  // Every CRM screen (tables, kanban, search, command palette, exports) gets this list, not the raw one
  const visibleLeads = useMemo(
    () => scopeLeadsForAccess(leads, { role: activeRole, perms: userPerms, desk: userDesk }),
    [leads, activeRole, userPerms, userDesk]
  );
  const seesEveryLead = activeRole === 'super_admin' || Boolean(userPerms?.includes('ld.all') || userPerms?.includes('ld.manage'));
  useLeadCountsSync(visibleLeads, { enabled: Boolean(crmAuthenticated && currentUser && leadsHasMore !== false && (seesEveryLead || userDesk)), uid: currentUser?.uid || '', desk: seesEveryLead ? '' : userDesk || '' });
  const can = {
    // Inventory by kind of item; «ينشر» (inv.publish) also edits what it approves, and
    // only «ينشر» takes a save live, anyone else's waits for approval
    publish: activeRole === 'super_admin' || canPublishInventory(userPerms),
    editListings: canEditProperties(activeRole, userPerms, 'listings'),
    editProjects: canEditProperties(activeRole, userPerms, 'projects'),
    deleteInventory: activeRole === 'super_admin' || activeRole === 'property_manager' || Boolean(userPerms?.includes('inv.delete')),
    manageDemands: ['super_admin', 'sales_manager', 'property_manager'].includes(activeRole) || canEditInventory(userPerms || [], 'demands'),
    // viewer / finance / property_manager read leads but don't change their pipeline
    editLeads: canEditLeadsRole(activeRole, userPerms),
    // Bulk file import of clients (and owners from a property file): managers only
    importLeads: activeRole === 'super_admin' || activeRole === 'sales_manager' || Boolean(userPerms?.includes('ld.import')),
    // Campaigns message clients directly: sales roles that see real numbers
    campaigns: activeRole === 'super_admin' || Boolean(userPerms?.includes('ld.manage')),
    retarget: activeRole === 'super_admin' || (canEditLeadsRole(activeRole, userPerms) && Boolean(userPerms?.includes('ld.phone'))),
    exportCsv: activeRole === 'super_admin' || canExportCsv(activeRole, userPerms),
    seesPhones: activeRole === 'super_admin' || Boolean(userPerms?.includes('ld.phone'))
  };
  // Tasks: one shared subscription for the sidebar badge, the tasks tab and a client's drawer;
  // a manager sees the whole team's, everyone else the tasks assigned to them
  useTasksSync(currentUser?.uid, activeRole === 'super_admin' || canAssignTasks(userPerms));
  useCampaignNames();
  // Private chats: one subscription for the sidebar's unread count and the chat page
  usePrivateChatsSync(currentUser?.uid);
  const { unread: unreadChatCount } = usePrivateChats(currentUser?.uid);
  const { tasks: allTasks, synced: tasksSynced } = useTasks();
  // Team notes and chat: this person's name card (so colleagues can @mention them), the colleagues' cards, and
  // the messages addressed to them, which ring and toast when one arrives while the CRM is open
  const teamSelf = currentUser?.uid ? {
    uid: currentUser.uid,
    name: userDisplayName(currentUser),
    desk: userDesk || '',
    role: activeRole,
    canManage: can.campaigns
  } : null;
  useTeamDirectorySync(teamSelf);
  useMentionsSync(currentUser?.uid, (fresh) => {
    playNotificationChime('chime');
    const m = fresh[0];
    triggerToast?.(lang === 'ar' ? `${m.fromName || 'زميل'} بعتلك رسالة: ${m.snippet}` : `${m.fromName || 'A colleague'}: ${m.snippet}`, 'info');
  });
  const openMention = (m) => {
    if (m.entityType === 'lead') { setActiveTab('leads'); requestOpenLead(m.entityId); }
    else if (m.entityType === 'property') setActiveTab('properties');
    else if (m.entityType === 'project') setActiveTab('projects');
    else setActiveTab('chat');
  };
  const taskBadge = taskCounts(allTasks, currentUser?.uid).due;
  useEffect(() => { setHiddenTaskLeads(leads.filter(isSignupOnly).map((l) => String(l.id))); }, [leads]);
  // A client who closed or was lost no longer needs chasing: close their open tasks (once per task)
  const autoClosed = useRef(new Set());
  useEffect(() => {
    if (!crmAuthenticated) return;
    for (const t of tasksOfEndedLeads(allTasks, leads)) {
      if (autoClosed.current.has(t.id)) continue;
      autoClosed.current.add(t.id);
      updateTask(t.id, autoCompletion());
    }
  }, [allTasks, leads, crmAuthenticated]);
  // The automatic follow-ups stop once the client has answered (CRM → الأتمتة can keep them going)
  useEffect(() => {
    if (!crmAuthenticated || !can.editLeads) return;
    const todo = cadenceToStop(allTasks, leads).filter((t) => !autoClosed.current.has(t.id));
    if (!todo.length) return;
    todo.forEach((t) => autoClosed.current.add(t.id));
    loadSettings('automation').catch(() => null).then((s) => { if (s?.cadenceStop !== false) todo.forEach((t) => updateTask(t.id, autoCompletion())); });
  }, [allTasks, leads, crmAuthenticated, can.editLeads]);
  // A client who was given to this person by hand (or by a manager) gets the same first-week follow-up the
  // automatic assignment makes, once the server's own list of the person's tasks shows none for him
  const cadenced = useRef(new Set());
  useEffect(() => {
    const uid = currentUser?.uid;
    if (!crmAuthenticated || !tasksSynced || !uid || !can.editLeads) return;
    const todo = leadsNeedingCadence(leads, allTasks, uid).filter((l) => !cadenced.current.has(l.id));
    if (!todo.length) return;
    todo.forEach((l) => cadenced.current.add(l.id));
    (async () => {
      const s = await loadSettings('automation').catch(() => null);
      if (s?.cadence === false) return;
      const seller = { uid, name: userDisplayName(currentUser) };
      for (const l of todo.slice(0, 10)) {
        for (const { id, task } of cadenceTasks({ lead: l, seller, createdBy: uid, settings: s })) await addTaskWithId(id, task);
      }
    })();
  }, [allTasks, tasksSynced, leads, crmAuthenticated, currentUser, can.editLeads]);
  const canAddMap = { lead: can.editLeads, property: can.editListings, demand: can.manageDemands, project: can.editProjects, retarget: can.retarget };
  // Returns false when blocked so callers that check `=== false` don't report success
  const guard = (allowed, fn) => (...args) => {
    if (!allowed) {
      if (triggerToast) triggerToast(lang === 'ar' ? 'صلاحياتك الحالية لا تسمح بهذا الإجراء' : 'Your role does not allow this action', 'error');
      return false;
    }
    return fn ? fn(...args) : undefined;
  };
  // "إضافة عميل" shortcut of the desktop app: open the form once, after sign-in
  const pendingOpenRef = useRef(typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('open') : null);
  useEffect(() => {
    // Wait for the role to load: before that every permission reads false
    if (!crmAuthenticated || !can.editLeads || pendingOpenRef.current !== 'add_lead') return;
    pendingOpenRef.current = null;
    requestOpen('add_lead');
  });
  const [systemSubTab, setSystemSubTab] = useState('areas');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [honeypot, setHoneypot] = useState('');
  const [loginError, setLoginError] = useState('');
  // Auto-lock after the chosen idle minutes (top bar → account menu), or «اقفل اللوحة دلوقتي»: ask for the password again
  const lockForIdle = useCallback(async () => {
    try { sessionStorage.setItem(LOCKED_FLAG, '1'); sessionStorage.removeItem('crm_auth'); } catch { /* storage unavailable */ }
    await lockCrm();
  }, [lockCrm]);
  useIdleLock(crmAuthenticated, lockForIdle);
  if (!crmAuthenticated && typeof window !== 'undefined') {
    let idleLocked = false;
    try { idleLocked = sessionStorage.getItem(LOCKED_FLAG) === '1'; } catch { /* storage unavailable */ }
    if (idleLocked) {
      try { sessionStorage.removeItem(LOCKED_FLAG); } catch { /* storage unavailable */ }
      setLoginError(lang === 'ar'
        ? 'اتقفلت لوحة الإدارة لعدم الاستخدام. سجّل دخولك تاني علشان تكمل.'
        : 'The CRM locked after a period of inactivity. Sign in again to continue.');
    }
  }
  // Signed out by the super admin (access changed): say why on the login screen
  if (!crmAuthenticated && typeof window !== 'undefined') {
    let forced = false;
    try { forced = sessionStorage.getItem('oneline_forced_signout') === '1'; } catch { /* storage unavailable */ }
    if (forced) {
      try { sessionStorage.removeItem('oneline_forced_signout'); } catch { /* storage unavailable */ }
      setLoginError(lang === 'ar'
        ? 'المدير حدّث صلاحياتك أو طلب تسجيل دخول جديد — سجّل دخولك تاني.'
        : 'Your access was updated by an admin — please sign in again.');
    }
  }
  const [isVerifying, setIsVerifying] = useState(false);
  const [replaceOwnerFor, setReplaceOwnerFor] = useState(''); // the email that was warned about another member's unsent changes
  const [resetNotice, setResetNotice] = useState(null); // { ok: boolean, text: string }
  const [resetSending, setResetSending] = useState(false);
  const [resetCooldownUntil, setResetCooldownUntil] = useState(0);
  const [externalPropertyData, setExternalPropertyData] = useState(null);
  const [universalSearch, setUniversalSearch] = useState('');
  const [showGoLiveWizard, setShowGoLiveWizard] = useState(false);
  const [showCommandPalette, setShowCommandPalette] = useState(false);

  // Sidebar Layout State (Width, Collapsed, Mobile Drawer)
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    try {
      const saved = localStorage.getItem('oneline_crm_sidebar_width');
      return saved ? parseInt(saved, 10) : 270;
    } catch (e) {
      return 270;
    }
  });

  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem('oneline_crm_sidebar_collapsed') === 'true';
    } catch (e) {
      return false;
    }
  });

  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  const handleToggleCollapse = useCallback(() => {
    setSidebarCollapsed(prev => {
      const next = !prev;
      try {
        localStorage.setItem('oneline_crm_sidebar_collapsed', String(next));
      } catch { /* storage unavailable (private mode) — preference just isn't remembered */ }
      return next;
    });
  }, []);

  const handleWidthChange = useCallback((newWidth) => {
    setSidebarWidth(newWidth);
    try {
      localStorage.setItem('oneline_crm_sidebar_width', String(newWidth));
    } catch { /* storage unavailable — width isn't remembered */ }
  }, []);

  // New lead in the live list → chime, toast and (if allowed) a desktop notification
  useEffect(() => {
    if (crmAuthenticated) announceNewLeads(visibleLeads, { isAr: lang === 'ar', toast: triggerToast });
  }, [visibleLeads, crmAuthenticated, lang, triggerToast]);

  // Expat remote inspections and trade-ins (their own lists): ring and show in the bell like leads
  const [intakeRequests, setIntakeRequests] = useState([]);
  const seesIntake = crmAuthenticated && can.editLeads;
  useEffect(() => {
    if (!seesIntake) return undefined;
    const lists = { remote_inspections: [], trade_ins: [] };
    const unsubs = Object.keys(lists).map((kind) => subscribeToIntake(kind, (list) => {
      lists[kind] = (list || []).map((r) => ({ ...r, _kind: kind }));
      setIntakeRequests([...lists.remote_inspections, ...lists.trade_ins]);
    }, 30));
    return () => unsubs.forEach((u) => { if (typeof u === 'function') u(); });
  }, [seesIntake]);
  useEffect(() => {
    if (seesIntake) announceIntake(intakeRequests, { isAr: lang === 'ar', toast: triggerToast });
  }, [intakeRequests, seesIntake, lang, triggerToast]);

  // Sound stays off until the page is touched once: unlock it on the first tap, not on the first lead
  useEffect(() => (crmAuthenticated ? unlockChimeOnFirstTouch() : undefined), [crmAuthenticated]);

  // /crm?lead=<id> (the WhatsApp alert's link) and a tapped phone notification open that lead,
  // once it has loaded; a link to a section (?tab=expat) switches to it
  const [leadToOpen, setLeadToOpen] = useState(() => (typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('lead') : '') || '');
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.serviceWorker) return undefined;
    const onMessage = (e) => {
      if (e.data?.type !== 'oneline_open') return;
      // Protect active property input from being closed by background notification clicks
      if (typeof window !== 'undefined' && window.__oneline_is_editing_property) {
        if (triggerToast) {
          triggerToast(
            lang === 'ar'
              ? 'وصل إشعار عميل جديد. تم الإبقاء على شاشة إدخال العقار لحماية بياناتك من الضياع.'
              : 'New lead alert received. Maintained property form to protect unsaved work.',
            'info'
          );
        }
        return;
      }
      const params = new URLSearchParams(String(e.data.url || '').split('?')[1] || '');
      const lead = e.data.leadId || params.get('lead');
      if (lead) setLeadToOpen(String(lead));
      else if (URL_TABS.includes(params.get('tab'))) {
        setActiveTab(params.get('tab'));
        setLeadList(leadListFromUrl(params));
      }
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [lang, triggerToast]);
  useEffect(() => {
    if (!crmAuthenticated || !leadToOpen) return undefined;
    if (typeof window !== 'undefined' && window.__oneline_is_editing_property) {
      // Don't switch tab away while user is actively entering a property
      return undefined;
    }
    let opener = 0;
    let gone = false;
    const done = () => {
      setLeadToOpen('');
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('lead');
        window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
      } catch { /* the address bar keeps ?lead= */ }
    };
    // Switch to the leads screen, then open the lead once that screen listens for the event
    const open = (lead) => {
      setActiveTab('leads');
      opener = setTimeout(() => {
        window.dispatchEvent(new CustomEvent('oneline_open_lead', { detail: { leadId: lead.id, lead } }));
        done();
      }, 300);
    };
    const lead = visibleLeads.find((l) => String(l.id) === leadToOpen);
    // Not among the newest loaded: give the list a moment, then ask the server for this one
    const start = setTimeout(async () => {
      if (lead) { open(lead); return; }
      const found = (await fetchLeadById(leadToOpen).catch(() => null))?.lead;
      if (gone) return;
      if (found) { open(found); return; }
      triggerToast?.(lang === 'ar' ? 'العميل ده مش موجود، أو مش من صلاحيتك تشوفه.' : 'This client was not found, or is not yours to see.', 'info');
      done();
    }, lead ? 0 : 3500);
    return () => { gone = true; clearTimeout(start); clearTimeout(opener); };
  }, [crmAuthenticated, leadToOpen, visibleLeads, lang, triggerToast]);

  // Clients' downloads (brochures, story cards, files): managers see who downloaded what, live
  const [clientDownloads, setClientDownloads] = useState([]);
  const seesDownloads = crmAuthenticated && (isSuperAdminUser || ['sales_manager'].includes(activeRole));
  useEffect(() => {
    if (!seesDownloads) return undefined;
    // Downloads made with the company's own number are the team trying the site: not a client
    const own = String(getDynamicPhone() || '').replace(/\D/g, '').slice(-10);
    const isOwn = (d) => own.length === 10 && String(d?.clientPhone || '').replace(/\D/g, '').slice(-10) === own;
    return subscribeToClientDownloads((list) => setClientDownloads((list || []).filter((d) => !isOwn(d))), 30);
  }, [seesDownloads]);
  useEffect(() => {
    if (seesDownloads) announceDownloads(clientDownloads, { isAr: lang === 'ar', toast: triggerToast });
  }, [clientDownloads, seesDownloads, lang, triggerToast]);
  // A download whose phone matches a lead: log it on that lead's own record and nudge their agent to
  // follow up — otherwise it only ever rang a toast here and never reached the client's file. Only while
  // this session is open and subscribed; there's no server-side trigger for it (see src/services/downloads.js).
  const linkedDownloads = useRef(new Set());
  useEffect(() => {
    if (!seesDownloads || !currentUser?.uid) return;
    const fresh = clientDownloads.filter((d) => d?.id && !linkedDownloads.current.has(d.id));
    if (!fresh.length) return;
    fresh.forEach((d) => linkedDownloads.current.add(d.id));
    for (const d of fresh) {
      const lead = matchLeadForDownload(d, leads);
      if (!lead) continue;
      const entry = downloadLogEntry(d, { isAr: lang === 'ar' });
      onUpdateLead?.(lead.id, { activityLogs: [entry, ...(lead.activityLogs || [])].slice(0, 100) });
      const followUp = downloadFollowUpTask({ lead, download: d, createdBy: currentUser.uid, createdByName: userDisplayName(currentUser) });
      if (followUp) addTaskWithId(followUp.id, followUp.task);
    }
  }, [clientDownloads, seesDownloads, leads, currentUser, lang, onUpdateLead]);

  // Settings saved only in this browser (cloud write failed earlier) never reach visitors:
  // upload whatever Firestore doesn't have yet, once per CRM visit of a signed-in super admin.
  const settingsAdminUid = crmAuthenticated && currentUser && isSuperAdminUser ? currentUser.uid : null;
  useEffect(() => {
    if (!settingsAdminUid) return;
    let cancelled = false;
    pushLocalSettingsMissingFromCloud().then(({ uploaded, failed }) => {
      if (cancelled || !triggerToast) return;
      if (failed.length) {
        triggerToast(lang === 'ar'
          ? 'إعدادات الموقع (الفيديو/الإعلانات) محفوظة على جهازك فقط ولم تُرفع للسحابة — العملاء لا يرونها. التفاصيل في النظام ← أخطاء الموقع'
          : 'Site settings (video/ads) are saved on this device only and did not reach the cloud — visitors cannot see them. Details: System → Site errors', 'error');
      } else if (uploaded.length) {
        triggerToast(lang === 'ar'
          ? 'تم رفع إعدادات الموقع المحفوظة على جهازك للسحابة — أصبحت تظهر لكل الزوار'
          : 'Site settings saved on this device were uploaded — every visitor sees them now', 'success');
      }
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsAdminUid]);

  // Keyboard shortcut Ctrl+B or Cmd+B to toggle sidebar collapse
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        handleToggleCollapse();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowCommandPalette(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleToggleCollapse]);

  const isAr = lang === 'ar';
  const pendingDemandsCount = demands.filter(d => d.status === 'pending').length;

  const handleConvertToProperty = (lead) => {
    const existing = findExistingLeadListing(properties, lead.id, [
      lead.convertedPropertyId,
      ...(Array.isArray(lead.details?.listingIds) ? lead.details.listingIds : [])
    ]);
    if (existing) {
      const toOpen = mergeInspectionDataIntoListing(existing, lead, getAreas());
      setExternalPropertyData({ ...toOpen, _openExisting: true });
      setActiveTab('properties');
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

    const prepopulated = buildPrepopulatedPropertyFromLead(lead, getAreas());
    const imagesVal = Array.isArray(prepopulated?.images) ? prepopulated.images : [];

    setExternalPropertyData(prepopulated);
    setActiveTab('properties');
    if (triggerToast) {
      triggerToast(isAr 
        ? `تم تجهيز مسودة العقار مع ${imagesVal.length} صورة ومواصفات الوحدة بنجاح! راجع البيانات واضغط نشر.` 
        : 'Listing draft created with specs and photos! Review and publish.', 'success');
    }
  };

  // "Forgot password": Firebase emails a reset link for the address typed in the email field.
  // The same message shows whether or not that address has an account.
  const handleForgotPassword = async () => {
    setLoginError('');
    const target = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)) {
      setResetNotice({ ok: false, text: isAr ? 'اكتب بريدك الإلكتروني في الخانة أعلاه أولاً، ثم اضغط «نسيت كلمة السر؟»' : 'Type your email address above first, then press "Forgot password?"' });
      return;
    }
    if (Date.now() < resetCooldownUntil) {
      setResetNotice({ ok: false, text: isAr ? 'تم إرسال رابط منذ قليل — انتظر دقيقة قبل طلب رابط جديد' : 'A link was just sent — wait a minute before asking again' });
      return;
    }
    setResetSending(true);
    try {
      await requestPasswordReset(target, lang);
      setResetCooldownUntil(Date.now() + 60 * 1000);
      setResetNotice({ ok: true, text: isAr ? `إذا كان ${target} مسجلاً لدينا، سيصلك خلال دقائق رابط لتعيين كلمة سر جديدة (راجع البريد غير المرغوب أيضاً).` : `If ${target} has an account, a link to set a new password arrives within minutes (check spam too).` });
    } catch (err) {
      const code = err?.code || '';
      setResetNotice({ ok: false, text: code === 'auth/too-many-requests'
        ? (isAr ? 'طلبات كثيرة — حاول بعد قليل' : 'Too many requests — try again shortly')
        : code === 'auth/invalid-email'
          ? (isAr ? 'صيغة البريد الإلكتروني غير صحيحة' : 'That email address is not valid')
          : (isAr ? 'تعذّر إرسال الرابط الآن — تحقق من الاتصال وحاول مرة أخرى' : 'Could not send the link — check your connection and try again') });
    } finally {
      setResetSending(false);
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setIsVerifying(true);
    setLoginError('');

    // Anti-Bot Honeypot: Drop bot requests instantly
    if (honeypot) {
      setIsVerifying(false);
      setLoginError(isAr ? 'تم حظر الطلب تلقائياً لحماية أمان النظام' : 'Request blocked by security shield');
      return;
    }

    // Validation
    if (!email || !email.trim()) {
      setLoginError(isAr ? 'يرجى إدخال البريد الإلكتروني.' : 'Please enter your email.');
      setIsVerifying(false);
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setLoginError(isAr ? 'أدخل بريداً إلكترونياً صالحاً.' : 'Please enter a valid email address.');
      setIsVerifying(false);
      return;
    }
    if (!password) {
      setLoginError(isAr ? 'يرجى إدخال كلمة المرور.' : 'Please enter your password.');
      setIsVerifying(false);
      return;
    }

    // The password this device remembers, when the sign-in service can't be reached
    const openOffline = async () => {
      const check = await checkPasswordOffline(email, password);
      if (check.ok) {
        if (unlockCrm(check.uid)) { resetFailedAttempts(); return { success: true }; }
        return { success: false, message: isAr ? 'مفيش إنترنت، والحساب محتاج يدخل مرة وهو متصل.' : 'No connection, and this account needs to sign in online once.' };
      }
      if (check.reason === 'wrong') {
        recordFailedAttempt();
        return { success: false, message: isAr ? 'كلمة السر غلط.' : 'Wrong password.' };
      }
      return {
        success: false,
        message: check.reason === 'expired'
          ? (isAr ? `عدّى أكتر من ${OFFLINE_DAYS} أيام من غير إنترنت. اتصل بالنت وادخل مرة علشان تكمل.` : `More than ${OFFLINE_DAYS} days without a connection. Go online and sign in once to continue.`)
          : (isAr ? 'مفيش إنترنت. أول دخول على الجهاز ده لازم يكون بإنترنت، وبعدها يفتح من غيره.' : 'No connection. The first sign-in on this device needs one; after that it opens without.')
      };
    };

    let res;
    if (!isFirebaseAuthAvailable()) {
      // 🔒 Cryptographically secure salted SHA-256 verification with brute-force rate limiter
      const verifyRes = await verifyAdminCredentials(password);
      if (verifyRes.success) {
        res = { success: true };
      } else {
        res = {
          success: false,
          message: verifyRes.message || (isAr
            ? 'بيانات الدخول غير صحيحة أو تم تقييد المحاولات مؤقتاً لحماية النظام.'
            : 'Invalid credentials or rate limit reached.')
        };
      }
    } else {
      const lock = checkRateLimit();
      if (lock.isLocked) {
        setIsVerifying(false);
        setLoginError(isAr ? lock.message_ar : lock.message_en);
        return;
      }
      try {
        if (offlineNow()) {
          res = await openOffline();
        } else {
          const { reload } = await loginUser(email, password, { replaceOwner: replaceOwnerFor === email });
          resetFailedAttempts();
          unlockDevice();
          if (reload) {
            sessionStorage.setItem('crm_auth', 'true');
            markCrmActive();
            window.location.reload();
            return;
          }
          unlockCrm();
          res = { success: true };
        }
      } catch (err) {
        // Fallback: in development or if local admin credentials match
        let localFallback = false;
        if (import.meta.env?.DEV) {
          try {
            const verifyRes = await verifyAdminCredentials(password);
            if (verifyRes.success) {
              localFallback = true;
              resetFailedAttempts();
              res = { success: true };
            }
          } catch {
            /* ignore dev fallback error */
            void 0;
          }
        }

        if (!localFallback && err?.code === 'crm/unsent-changes') {
          setReplaceOwnerFor(email);
          res = {
            success: false,
            message: isAr
              ? `على الجهاز ده ${err.count} تعديل لسه مترفعش لحساب ${err.email}. الأحسن صاحبه يدخل ويرفعهم. لو دوست «تسجيل الدخول» تاني هيتمسحوا.`
              : `This device holds ${err.count} changes not uploaded yet from ${err.email}. They should sign in to upload them. Signing in again here will erase them.`
          };
        } else if (!localFallback && err?.code === 'auth/network-request-failed' && canUnlockOffline()) {
          res = await openOffline();
        } else if (!localFallback) {
          const errCode = err?.code || '';
          if (errCode !== 'auth/network-request-failed') recordFailedAttempt();
          let genericMsg = isAr 
            ? 'تعذر تسجيل الدخول. تحقق من البيانات أو تواصل مع مدير النظام.' 
            : 'Sign-in failed. Please verify credentials or contact system admin.';
          if (errCode === 'auth/network-request-failed') {
            genericMsg = isAr ? 'تعذر الاتصال بالخدمة. حاول مرة أخرى.' : 'Network connection error. Try again.';
          } else if (errCode === 'auth/too-many-requests') {
            genericMsg = isAr ? 'محاولات كثيرة. تم إيقاف الدخول مؤقتاً، حاول بعد قليل.' : 'Too many attempts. Sign-in is paused — try again later.';
          } else if (err?.message?.includes('unauthorized') || err?.message?.includes('permission')) {
            genericMsg = isAr ? 'هذا الحساب غير مصرح له بالوصول إلى لوحة الإدارة.' : 'Account unauthorized for admin access.';
          }
          res = {
            success: false,
            message: genericMsg
          };
        }
      }
    }
    setIsVerifying(false);

    if (res.success) {
      sessionStorage.setItem('crm_auth', 'true');
      markCrmActive();
      setCrmAuthenticated(true);
      if (triggerToast) {
        triggerToast(isAr ? 'تم الدخول بنجاح' : 'Authenticated successfully', 'success');
      }
    } else {
      setLoginError(res.message);
      if (triggerToast) {
        triggerToast(res.message, 'error');
      }
    }
  };

  // 0. Smooth Session Initialization Spinner (Zero Flash of Login)
  if (isAuthInitializing) {
    return (
      <div className="crm-login-fullscreen">
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px' }}>
          <div style={{
            width: '42px',
            height: '42px',
            borderRadius: '50%',
            border: '3px solid rgba(179, 138, 69, 0.2)',
            borderTopColor: 'var(--gold, #B38A45)',
            animation: 'routeSpin 0.8s linear infinite'
          }} />
          <span style={{ color: 'var(--crm-muted)', fontSize: 'var(--crm-text-base)', fontWeight: 'bold' }}>
            {isAr ? 'جاري فحص الجلسة المشفرة...' : 'Verifying secure session...'}
          </span>
          {authSlow && (
            <>
              <span style={{ color: 'var(--crm-muted)', fontSize: 'var(--crm-text-sm)', maxWidth: '320px', textAlign: 'center', lineHeight: 1.7 }}>
                {isAr
                  ? 'الاتصال بخدمة الدخول بطيء. لو فضل كده جرّب داتا الموبايل بدل الواي فاي، أو أعد المحاولة.'
                  : 'The sign-in service is slow to answer. Try mobile data instead of Wi-Fi, or retry.'}
              </span>
              <button type="button" className="ui-btn ui-btn--secondary ui-btn--sm" onClick={() => window.location.reload()}>
                {isAr ? 'أعد المحاولة' : 'Retry'}
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  // 1. Dedicated Full-Screen Luxury Admin Login Portal (Zero Dashboard Leak)
  const isLocalSession = typeof window !== 'undefined' && sessionStorage.getItem('crm_auth') === 'true';
  if (!crmAuthenticated && !isLocalSession) {
    return (
      <div className="crm-login-fullscreen">
        <div className="crm-login-card">
          <div className="crm-lock-emblem">
            <ShieldCheck size={36} className="text-gold" />
          </div>

          <div className="crm-login-title-wrap">
            <span className="crm-secure-badge">
              <Lock size={13} />
              <span>{isAr ? 'بوابة إدارة 1Line' : '1Line Management Portal'}</span>
            </span>
            <h2>{isAr ? 'بوابة إدارة 1Line' : '1Line Management Portal'}</h2>
            <p>
              {isAr 
                ? 'الوصول مخصص لفريق 1Line والمستخدمين المصرح لهم فقط.' 
                : 'Access is restricted to authorized 1Line team members only.'}
            </p>
          </div>

          <form onSubmit={handleLogin} className="crm-login-form-box">
            {/* Anti-Bot Honeypot Field */}
            <div style={{ display: 'none', visibility: 'hidden', height: 0, overflow: 'hidden' }} aria-hidden="true">
              <input
                type="text"
                name="admin_bot_trap"
                tabIndex="-1"
                autoComplete="off"
                value={honeypot}
                onChange={(e) => setHoneypot(e.target.value)}
              />
            </div>

            <div className="crm-input-group">
              <label htmlFor="crm-work-email">{isAr ? 'البريد الإلكتروني للعمل' : 'Work Email Address'}</label>
              <div className="crm-password-input-relative">
                <KeyRound size={18} className="input-icon-left" />
                <input
                  id="crm-work-email"
                  type="email"
                  dir="ltr"
                  placeholder="admin@1line.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  required
                />
              </div>
            </div>

            <div className="crm-input-group">
              <label htmlFor="crm-security-password">{isAr ? 'كلمة المرور' : 'Password'}</label>
              <div className="crm-password-input-relative">
                <KeyRound size={18} className="input-icon-left" />
                <input
                  id="crm-security-password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder={isAr ? 'أدخل كلمة المرور الخاصة بك' : 'Enter your password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  className="toggle-pwd-btn"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={isAr ? (showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور') : (showPassword ? 'Hide password' : 'Show password')}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <div style={{ textAlign: 'end', marginTop: '-4px' }}>
              <button
                type="button"
                onClick={handleForgotPassword}
                disabled={resetSending}
                style={{ background: 'none', border: 0, padding: '2px 0', cursor: 'pointer', fontSize: 'var(--crm-text-sm)', fontWeight: 600, color: 'var(--crm-accent-text)', textDecoration: 'underline', textUnderlineOffset: '3px' }}
              >
                {resetSending ? (isAr ? 'جارٍ الإرسال...' : 'Sending...') : (isAr ? 'نسيت كلمة السر؟' : 'Forgot password?')}
              </button>
            </div>

            {resetNotice && (
              <div className={resetNotice.ok ? 'crm-auth-info-alert' : 'crm-auth-error-alert'} role="status" aria-live="polite"
                style={resetNotice.ok ? { padding: '10px 12px', borderRadius: '10px', fontSize: 'var(--crm-text-sm)', lineHeight: 1.6, background: 'rgba(16, 185, 129, 0.12)', border: '1px solid rgba(16, 185, 129, 0.35)', color: 'var(--crm-text, inherit)' } : undefined}>
                <span>{resetNotice.text}</span>
              </div>
            )}

            {loginError && (
              <div className="crm-auth-error-alert" role="alert">
                <AlertTriangle size={15} style={{ marginInlineEnd: '6px', verticalAlign: 'middle' }} />
                <span>{loginError}</span>
              </div>
            )}

            <button type="submit" className="btn btn-primary btn-full crm-submit-btn" disabled={isVerifying}>
              <Sparkles size={16} />
              <span>
                {isVerifying 
                  ? (isAr ? 'جارٍ التحقق...' : 'Verifying...') 
                  : (loginError 
                      ? (isAr ? 'تعذر تسجيل الدخول' : 'Sign-in Failed') 
                      : (isAr ? 'تسجيل الدخول' : 'Sign In'))}
              </span>
            </button>
            {import.meta.env?.DEV && (
              <button
                type="button"
                data-testid="dev-quick-login-btn"
                onClick={() => {
                  try {
                    sessionStorage.setItem('crm_auth', 'true');
                    sessionStorage.removeItem(LOCKED_FLAG);
                    markCrmActive();
                  } catch { /* dev-mode shortcut only; a blocked sessionStorage just skips it */ }
                  setCrmAuthenticated(true);
                  if (triggerToast) triggerToast(isAr ? 'تم الدخول بوضع التطوير المباشر' : 'Logged in via Dev Mode', 'success');
                }}
                style={{
                  marginTop: '10px',
                  padding: '9px 16px',
                  background: 'rgba(212, 175, 55, 0.12)',
                  border: '1px dashed var(--crm-accent)',
                  borderRadius: '8px',
                  color: 'var(--crm-accent-text)',
                  cursor: 'pointer',
                  fontSize: 'var(--crm-text-sm)',
                  fontWeight: '600',
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px'
                }}
              >
                ⚡ {isAr ? 'دخول تجريبي فوري (وضع التطوير)' : 'Quick Dev Login (Testing Mode)'}
              </button>
            )}
          </form>

          <div style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '8px', textAlign: 'center' }}>
            <a 
              href="mailto:1linesolutions@gmail.com?subject=طلب مساعدة من مدير النظام" 
              style={{ 
                fontSize: 'var(--crm-text-sm)', 
                color: 'var(--crm-accent-text)', 
                textDecoration: 'none',
                fontWeight: '600'
              }}
            >
              {isAr ? 'طلب مساعدة من مدير النظام' : 'Request help from system admin'}
            </a>

            <Link 
              to="/" 
              style={{ 
                fontSize: 'var(--crm-text-sm)', 
                color: 'var(--crm-faint)', 
                textDecoration: 'none', 
                transition: 'color 0.2s',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '4px'
              }}
              onMouseEnter={(e) => e.currentTarget.style.color = 'var(--gold)'}
              onMouseLeave={(e) => e.currentTarget.style.color = 'var(--crm-on-dark-faint)'}
            >
              ← {isAr ? 'العودة إلى الموقع العام' : 'Return to Public Website'}
            </Link>
          </div>

          <div className="crm-login-footer">
            <span>{isAr ? '1LINE REAL ESTATE SOLUTIONS © 2026' : '1LINE CRM SECURE SYSTEM'}</span>
          </div>
        </div>
      </div>
    );
  }

  // 2. Authenticated Full Dashboard Interface with Presidential Sidebar Layout
  return (
    <MotionRoot>
    <ConfirmProvider cancelLabel={isAr ? 'إلغاء' : 'Cancel'}>
    <NewVersionNotice isAr={isAr} />
    <div 
      className={`crm-layout ${isAr ? 'rtl-dir' : 'ltr-dir'}`}
      style={{
        '--crm-sidebar-w': `${sidebarWidth}px`,
        '--current-sidebar-w': sidebarCollapsed ? '72px' : `${sidebarWidth}px`
      }}
    >
      <CallOutcomePrompt leads={leads} onUpdateLead={guard(can.editLeads, onUpdateLead)} me={{ uid: currentUser?.uid, name: userDisplayName(currentUser) }} isAr={isAr} enabled={crmAuthenticated && can.editLeads} />
      <WhatsAppSentPrompt leads={leads} onUpdateLead={guard(can.editLeads, onUpdateLead)} me={{ uid: currentUser?.uid, name: userDisplayName(currentUser) }} isAr={isAr} enabled={crmAuthenticated && can.editLeads} />

      {/* 1. Presidential Sidebar */}
      <CrmSidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        systemSubTab={systemSubTab}
        setSystemSubTab={setSystemSubTab}
        isAr={isAr}
        leads={visibleLeads}
        leadsComplete={leadsHasMore === false}
        properties={properties}
        demands={demands}
        pendingDemandsBadge={pendingDemandsCount > 0 ? `${pendingDemandsCount} معلق` : null}
        projects={projects}
        activeRole={activeRole}
        canRetarget={can.retarget}
        canCampaigns={can.campaigns}
        tasksBadge={taskBadge}
        chatBadge={unreadChatCount}
        canWorkRequests={can.editLeads}
        collapsed={sidebarCollapsed}
        onToggleCollapse={handleToggleCollapse}
        width={sidebarWidth}
        onWidthChange={handleWidthChange}
        isMobileOpen={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
        onLogout={() => {
          setCrmAuthenticated(false);
          sessionStorage.removeItem('crm_auth');
          if (onLogout) onLogout();
        }}
      />

      {/* 2. Main Executive Work Area */}
      <div className="crm-main-area">
        {/* Topbar */}
        <CrmTopbar
          lang={lang}
          isAr={isAr}
          leads={visibleLeads}
          properties={properties}
          demands={demands}
          clientDownloads={clientDownloads}
          intakeRequests={intakeRequests}
          universalSearch={universalSearch}
          setUniversalSearch={setUniversalSearch}
          selectedRole={selectedRole}
          setSelectedRole={setSelectedRole}
          activeRole={activeRole}
          isSuperAdmin={isSuperAdminUser}
          isSimulationMode={isSimulationMode}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          systemSubTab={systemSubTab}
          onLogout={() => {
            setCrmAuthenticated(false);
            sessionStorage.removeItem('crm_auth');
            if (onLogout) onLogout();
          }}
          onLock={lockForIdle}
          triggerToast={triggerToast}
          showGoLiveWizard={showGoLiveWizard}
          setShowGoLiveWizard={setShowGoLiveWizard}
          onToggleMobileSidebar={() => setIsMobileSidebarOpen(!isMobileSidebarOpen)}
          onOpenCommandPalette={() => setShowCommandPalette(true)}
          onRequestOpen={requestOpen}
          canAdd={canAddMap}
          pushProfile={{ manager: Boolean(can.campaigns), name: userDisplayName(currentUser) }}
        />

        {/* Role Simulation Mode Alert Banner */}
        {isSimulationMode && (
          <div style={{
            background: 'linear-gradient(90deg, var(--crm-warn-soft) 0%, var(--crm-warn-soft) 100%)',
            borderBottom: '1px solid var(--crm-warn-line)',
            padding: '8px 24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: 'var(--crm-text-sm)',
            color: 'var(--crm-warn)',
            boxShadow: '0 1px 3px rgba(217, 119, 6, 0.1)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <AlertTriangle size={16} style={{ color: 'var(--crm-accent-text)' }} />
              <span>
                {isAr
                  ? `وضع محاكاة الصلاحيات نشط: أنت تستعرض المنظومة بصلاحيات "${CRM_ROLES.find(r => r.id === selectedRole)?.label_ar}". يتم تطبيق قيود هذا الدور عملياً.`
                  : `Role Simulation Mode: Viewing system as "${CRM_ROLES.find(r => r.id === selectedRole)?.label_en}". Real role limits applied.`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedRole('super_admin')}
              style={{
                background: 'var(--crm-warn-solid)',
                color: 'var(--crm-on-dark)',
                border: 'none',
                borderRadius: '6px',
                padding: '4px 12px',
                fontSize: 'var(--crm-text-xs)',
                fontWeight: 'bold',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px'
              }}
            >
              <span>{isAr ? 'العودة لصلاحيات المدير العام' : 'Return to Super Admin'}</span>
            </button>
          </div>
        )}

        {/* 3. Main Dynamic Content Area */}
        <CrmContentArea view={`${activeTab}:${systemSubTab}`}>
          <TaskReminders uid={currentUser?.uid} triggerToast={triggerToast} />
          <MessagesHub uid={currentUser?.uid} lang={lang} hidden={activeTab === 'chat'} onOpenMention={openMention} />
          {/* The setup notices share one card instead of stacking as separate boxes above every page */}
          <div className="crm-notices">
            <OfflineBar isAr={isAr} />
            <LeadsLoadError />
            {can.editLeads && (
              <PushReminderPrompt manager={Boolean(can.campaigns)} name={userDisplayName(currentUser)} isAr={isAr} />
            )}
            {activeRole === 'super_admin' && (
              <AlertHealthBanner onOpen={() => { setSystemSubTab('alerts'); setActiveTab('system'); }} />
            )}
          </div>
          <SectionBoundary name={`tab:${activeTab}`} resetKey={activeTab} isAr={isAr}>
          {activeTab === 'properties' ? (
            <PropertyManagerPanel
              shareRef={currentUser?.email || ''}
              canApprove={can.publish}
              canExport={can.exportCsv}
              seesPhones={can.seesPhones}
              openRequest={openRequest}
              projects={projects}
              readOnly={!can.editListings}
              properties={properties}
              leads={visibleLeads}
              demands={demands}
              onAddProperty={guard(can.editListings, onAddProperty)}
              onUpdateProperty={guard(can.editListings, onUpdateProperty)}
              onDeleteProperty={guard(can.deleteInventory, onDeleteProperty)}
              onImportProperties={can.editListings ? handleImportProperties : undefined}
              onImportLeads={can.importLeads ? handleImportLeads : undefined}
              onAddContactLead={can.editLeads ? onAddNewLead : undefined}
              onUpdateLead={onUpdateLead}
              lang={lang}
              triggerToast={triggerToast}
              externalNewPropertyData={externalPropertyData}
              onClearExternalData={() => setExternalPropertyData(null)}
              onConvertToProperty={handleConvertToProperty}
            />
          ) : activeTab === 'demands' ? (
            <DemandsManagerPanel
              openRequest={openRequest}
              readOnly={!can.manageDemands}
              seesAccounts={can.campaigns}
              demands={demands}
              properties={properties}
              onAddDemand={guard(can.manageDemands, onAddDemand)}
              onApproveDemand={guard(can.manageDemands, onApproveDemand)}
              onUpdateDemand={guard(can.manageDemands, onUpdateDemand)}
              onDeleteDemand={guard(activeRole === 'super_admin', onDeleteDemand)}
              onUnpublishDemand={guard(can.manageDemands, onUnpublishDemand)}
              lang={lang}
              userRole={activeRole}
              canPublish={can.publish}
              triggerToast={triggerToast}
            />
          ) : activeTab === 'projects' ? (
            <MegaProjectsManagerPanel
              canApprove={can.publish}
              properties={properties}
              canEditDevelopers={activeRole === 'super_admin' || activeRole === 'admin'}
              openRequest={openRequest}
              readOnly={!can.editProjects}
              projects={projects}
              onAddProject={guard(can.editProjects, onAddProject)}
              onUpdateProject={guard(can.editProjects, onUpdateProject)}
              onDeleteProject={guard(can.deleteInventory, onDeleteProject)}
              lang={lang}
              triggerToast={triggerToast}
            />
          ) : (activeTab === 'expat' || activeTab === 'trade_ins') && !can.editLeads ? (
            <div className="crm-table-container" style={{ padding: '32px', textAlign: 'center', color: 'var(--crm-muted)' }}>
              {isAr ? 'طلبات المغتربين والتبادل متاحة لفريق المبيعات والإدارة فقط.' : 'Expat and trade-in requests are for the sales team and managers only.'}
            </div>
          ) : activeTab === 'expat' ? (
            <RemoteInspectionsPanel
              properties={properties}
              canEdit={can.editLeads}
              isSuperAdmin={activeRole === 'super_admin'}
              triggerToast={triggerToast}
            />
          ) : activeTab === 'trade_ins' ? (
            <TradeInsPanel
              properties={properties}
              canEdit={can.editLeads}
              triggerToast={triggerToast}
            />
          ) : activeTab === 'ads' && activeRole === 'super_admin' ? (
            <AdCampaignsPanel lang={lang} triggerToast={triggerToast} />
          ) : activeTab === 'areas' && activeRole === 'super_admin' ? (
            <AreaManagerPanel
              lang={lang}
              triggerToast={triggerToast}
              properties={properties}
              leads={visibleLeads}
            />
          ) : activeTab === 'corporate' && activeRole === 'super_admin' ? (
            <FounderCmsPanel
              lang={lang}
              triggerToast={triggerToast}
            />
          ) : ['system', 'areas', 'corporate', 'ads'].includes(activeTab) ? (
            activeRole !== 'super_admin' ? (
              <RestrictedSection isAr={isAr} onBack={() => setActiveTab('dashboard')} />
            ) : (
              <SystemSection
                lang={lang}
                triggerToast={triggerToast}
                properties={properties}
                leads={visibleLeads}
                subTab={systemSubTab}
                setSubTab={setSystemSubTab}
                renderAdminPanel={(adminTab) => (
                  <CrmAdminPanel
                    leads={visibleLeads}
                    setLeads={setLeads}
                    lang={lang}
                    crmAuthenticated={true}
                    setCrmAuthenticated={setCrmAuthenticated}
                    currentUser={currentUser}
                    userRole={activeRole}
                    activeRole={activeRole}
                    onRoleChange={setSelectedRole}
                    adminTab={adminTab}
                    onSwitchTab={setActiveTab}
                    handleCrmLogout={onLogout || (() => setCrmAuthenticated(false))}
                    triggerToast={triggerToast}
                    properties={properties}
                    projects={projects}
                    openRequest={openRequest}
                    userPerms={userPerms}
                    userDesk={userDesk}
                    onConvertToProperty={handleConvertToProperty}
                    onUpdateLead={guard(can.editLeads, onUpdateLead)}
                    onDeleteLead={guard(activeRole === 'super_admin', onDeleteLead)}
                    onAddNewLead={guard(can.editLeads, onAddNewLead)}
                    onImportLeads={can.importLeads ? handleImportLeads : undefined}
                    demands={demands}
                    onSwitchToDemands={() => setActiveTab('demands')}
                    onSwitchToProperties={() => setActiveTab('properties')}
                    onSwitchToProjects={() => setActiveTab('projects')}
                    onSwitchToAreas={() => setActiveTab('areas')}
                    onSwitchToCorporate={() => setActiveTab('corporate')}
                  />
                )}
              />
            )
          ) : (
            /* For 'dashboard', 'leads', 'kanban', 'matching', 'financials', 'analytics' */
            <CrmAdminPanel
              leads={visibleLeads}
              setLeads={setLeads}
              lang={lang}
              crmAuthenticated={true}
              setCrmAuthenticated={setCrmAuthenticated}
              currentUser={currentUser}
              userRole={activeRole}
              activeRole={activeRole}
              onRoleChange={setSelectedRole}
              adminTab={activeTab}
              onSwitchTab={setActiveTab}
              leadList={leadList}
              handleCrmLogout={onLogout || (() => setCrmAuthenticated(false))}
              triggerToast={triggerToast}
              properties={properties}
              projects={projects}
              openRequest={openRequest}
              userPerms={userPerms}
              userDesk={userDesk}
              onConvertToProperty={handleConvertToProperty}
              onUpdateLead={guard(can.editLeads, onUpdateLead)}
              onDeleteLead={guard(activeRole === 'super_admin', onDeleteLead)}
              onAddNewLead={guard(can.editLeads, onAddNewLead)}
              onImportLeads={can.importLeads ? handleImportLeads : undefined}
              demands={demands}
              intake={intakeRequests}
              onSwitchToDemands={() => setActiveTab('demands')}
              onSwitchToProperties={() => setActiveTab('properties')}
              onSwitchToProjects={() => setActiveTab('projects')}
              onSwitchToAreas={() => setActiveTab('areas')}
              onSwitchToCorporate={() => setActiveTab('corporate')}
            />
          )}
          </SectionBoundary>
        </CrmContentArea>

        {/* 4. Footer: just the company and year (it claimed "v2.4 Enterprise" and "TLS 1.3 • AES-256") */}
        <footer className="crm-footer">
          <span>{isAr ? `© ${new Date().getFullYear()} ${BRAND.name_ar}` : `© ${new Date().getFullYear()} ${BRAND.name_en}`}</span>
        </footer>
      </div>

      {/* 5. Production Readiness & Go-Live Wizard Modal */}
      {showGoLiveWizard && (
        <GoLiveWizardModal
          isOpen={showGoLiveWizard}
          onClose={() => setShowGoLiveWizard(false)}
          leads={visibleLeads}
          properties={properties}
          demands={demands}
          lang={lang}
          triggerToast={triggerToast}
        />
      )}

      {/* 6. Global Command Center (Ctrl + K / Cmd + K) */}
      <CrmCommandPalette
        isOpen={showCommandPalette}
        onClose={() => setShowCommandPalette(false)}
        leads={visibleLeads}
        properties={properties}
        demands={demands}
        userRole={activeRole}
        isAr={isAr}
        canAdd={canAddMap}
        onSelectLead={() => {
          setActiveTab('leads');
          setShowCommandPalette(false);
        }}
        onSelectProperty={() => {
          setActiveTab('properties');
          setShowCommandPalette(false);
        }}
        onSelectDemand={() => {
          setActiveTab('demands');
          setShowCommandPalette(false);
        }}
        onAction={(actionType, payload) => {
          setShowCommandPalette(false);
          if (actionType === 'switch_tab') {
            setActiveTab(payload);
          } else if (['add_lead', 'add_property', 'add_demand'].includes(actionType)) {
            requestOpen(actionType);
          } else if (actionType === 'open_contract_studio') {
            requestOpen('contract_studio');
          } else if (actionType === 'open_ai_copywriter') {
            requestOpen('ai_copywriter');
          }
        }}
      />
    </div>
    </ConfirmProvider>
    </MotionRoot>
  );
}
