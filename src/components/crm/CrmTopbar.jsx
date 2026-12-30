import { useState, useRef, useEffect, useMemo, useSyncExternalStore } from 'react';
import './team-notes.css';
import { Menu, Search, X, Plus, ChevronDown, Bell, Lock, Rocket, Globe, LogOut, Users, Building, Zap, Sparkles, CheckCircle2, AlertTriangle, ArrowRight, ArrowLeft, UserRound, House, Eye, Download, Inbox, WifiOff } from 'lucide-react';
import { getMergedCrmRoles } from './crmRoles';
import InstallAppButton from '../common/InstallAppButton';
import { isSignupOnly } from '../../utils/crmLeadViews';
import { offlineShellState, subscribeOfflineShell } from '../../utils/offlineShell';
import { canUnlockOffline } from '../../utils/offlineSession';
import { LOCK_OPTIONS, getLockMinutes, setLockMinutes, lockLabel, markCrmActive } from '../../utils/idleLock';
import { getActiveAccessConfig, subscribeToAccessConfig } from '../../services/accessConfig';
import { desktopAlertsState, enableDesktopAlerts, describeDownload, panelHeadline, intakeHeadline, INTAKE_KINDS } from '../../utils/newLeadAlerts';
import { loadAlertsSeenAt, saveAlertsSeenAt, enablePushReminders, markMentionsRead } from '../../firebaseLazy';
import { addOpened, unseenOf, loadOpened, saveOpened } from '../../utils/bellSeen';
import { useMentions } from '../../hooks/useMentions';
import { unreadMentions } from '../../utils/teamNotes';
import { MentionsList } from './MentionsList';
import PushToggleItem from './PushToggleItem';
import { ageLabel } from '../../utils/inboxView';
import { formatPhoneNumber } from '../../utils/crmNoteSanitizer';
import PhoneText from './PhoneText';
import { normalizeArabicText } from '../../utils/semanticSearchEngine';
import { phoneMatchesQuery, isSellerLead } from '../../utils/crmLeadViews';
import { normalizePhoneNumber } from '../../utils/securityShield';

const DAY_MS = 24 * 60 * 60 * 1000;

// The command palette key: ⌘K on a Mac, Ctrl K elsewhere (the title already says Ctrl + K)
const SHORTCUT_LABEL = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || '') ? '⌘K' : 'Ctrl K';

// What a request is, for the bell's icon: an owner offering a unit, a viewing, or a buyer
const leadKind = (l) => {
  if (l?.type === 'visit' || l?.type === 'viewing') return 'viewing';
  if (l?.landingPage === '/sell' || isSellerLead(l)) return 'seller';
  return 'buyer';
};
const KIND_ICON = { seller: House, viewing: Eye, buyer: UserRound };
const NOTIF_LIMIT = 30;

export default function CrmTopbar({
  clientDownloads = [],
  intakeRequests = [],
  isAr = true,
  leads = [],
  properties = [],
  demands = [],
  universalSearch,
  setUniversalSearch,
  selectedRole,
  setSelectedRole,
  activeRole,
  isSuperAdmin = true,
  isSimulationMode = false,
  activeTab,
  setActiveTab,
  systemSubTab,
  onLogout,
  onLock,
  setShowGoLiveWizard,
  onToggleMobileSidebar,
  onRequestOpen,
  canAdd = {},
  onOpenCommandPalette,
  pushProfile = {},
  triggerToast
}) {
  const [showQuickActionMenu, setShowQuickActionMenu] = useState(false);
  const [showNotifMenu, setShowNotifMenu] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  // This device's auto-lock delay (utils/idleLock); the CRM page applies it
  const [lockMinutes, setLockMinutesState] = useState(getLockMinutes);
  const offlineShell = useSyncExternalStore(subscribeOfflineShell, offlineShellState, offlineShellState);
  const [notifTab, setNotifTab] = useState('all'); // 'all' | 'leads' | 'downloads' | 'demands'
  const [alertsState, setAlertsState] = useState(desktopAlertsState);
  const [accessCfg, setAccessCfg] = useState(getActiveAccessConfig);
  useEffect(() => subscribeToAccessConfig(setAccessCfg), []);
  const currentRolesList = useMemo(() => getMergedCrmRoles(accessCfg), [accessCfg]);
  const activeRoleObj = currentRolesList.find((r) => r.id === activeRole);
  const quickActionRef = useRef(null);
  const notifRef = useRef(null);
  const userMenuRef = useRef(null);
  const searchRef = useRef(null);

  // Close dropdowns on outside click or Escape key
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (quickActionRef.current && !quickActionRef.current.contains(e.target)) {
        setShowQuickActionMenu(false);
      }
      if (notifRef.current && !notifRef.current.contains(e.target)) {
        setShowNotifMenu(false);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) {
        setShowUserMenu(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setShowQuickActionMenu(false);
        setShowNotifMenu(false);
        setShowUserMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const { mentions } = useMentions();
  const unreadMentionCount = useMemo(() => unreadMentions(mentions), [mentions]);
  const pendingDemands = useMemo(() => demands.filter(d => d.status === 'pending'), [demands]);

  const createdMs = (r) => {
    const c = r?.createdAt;
    if (c && typeof c.toMillis === 'function') return c.toMillis();
    if (c && typeof c.seconds === 'number') return c.seconds * 1000;
    return Date.parse(c || r?.createdAtIso || r?.timestamp || '') || 0;
  };

  // Downloads stay visible until «تحديد الكل كمقروء» (same rule as leads — closing the panel is not reading)
  const [downloadsSeenAt, setDownloadsSeenAt] = useState(() => {
    try { return Number(localStorage.getItem('oneline_crm_downloads_seen_at')) || 0; } catch { return 0; }
  });
  const recentDownloads = useMemo(
    () => clientDownloads.filter((d) => createdMs(d) > downloadsSeenAt),
    [clientDownloads, downloadsSeenAt]
  );

  // Requests not seen yet. "Seen" is kept per team member (staff_prefs) as well as in this browser,
  // so a request seen on the laptop is not counted again on the phone. The first time, only the
  // last 24 hours count — not every lead ever left on «جديد».
  const [leadsSeenAt, setLeadsSeenAt] = useState(() => {
    try { return Number(localStorage.getItem('oneline_crm_leads_seen_at')) || Date.now() - DAY_MS; } catch { return Date.now() - DAY_MS; }
  });
  useEffect(() => {
    let live = true;
    loadAlertsSeenAt().then((ms) => {
      if (!live || !ms) return;
      setLeadsSeenAt((cur) => Math.max(cur, ms));
      setDownloadsSeenAt((cur) => Math.max(cur, ms));
    }).catch(() => {});
    return () => { live = false; };
  }, []);
  // The clock the bell's «منذ …» ages count from: read when the panel opens
  const [bellNow, setBellNow] = useState(() => Date.now());
  const [opened, setOpened] = useState(loadOpened);
  const markOpened = (ids) => setOpened((cur) => addOpened(cur, ids));
  useEffect(() => { saveOpened(opened); }, [opened]);
  // A client's file opened from anywhere in the CRM is not new any more
  useEffect(() => {
    const onOpened = (e) => { if (e.detail?.leadId) markOpened([e.detail.leadId]); };
    window.addEventListener('oneline_lead_opened', onOpened);
    return () => window.removeEventListener('oneline_lead_opened', onOpened);
  }, []);
  const unseenNewLeads = useMemo(
    () => unseenOf(leads.filter((l) => !isSignupOnly(l)), { seenAt: leadsSeenAt, opened, timeOf: createdMs }),
    [leads, leadsSeenAt, opened]
  );
  const unseenIntake = useMemo(
    () => unseenOf(intakeRequests, { seenAt: leadsSeenAt, opened, timeOf: createdMs }),
    [intakeRequests, leadsSeenAt, opened]
  );

  // One row per customer, not one per request: the same phone showing up 5 times (several taps of
  // WhatsApp/Call, or an older unmerged duplicate) is one row with a «×5» count, the most recent one
  // shown and opened — not five separate rows for the same person.
  const groupedUnseenLeads = useMemo(() => {
    const groups = new Map();
    for (const l of unseenNewLeads) {
      const key = normalizePhoneNumber(l.phone || l.whatsapp) || `id:${l.id}`;
      const g = groups.get(key);
      if (!g) { groups.set(key, { latest: l, count: 1, ids: [l.id] }); continue; }
      g.count += 1;
      g.ids.push(l.id);
      if (createdMs(l) > createdMs(g.latest)) g.latest = l;
    }
    return [...groups.values()].sort((a, b) => createdMs(b.latest) - createdMs(a.latest));
  }, [unseenNewLeads]);

  const markAllSeen = () => {
    const now = Date.now();
    setDownloadsSeenAt(now);
    setLeadsSeenAt(now);
    try {
      localStorage.setItem('oneline_crm_downloads_seen_at', String(now));
      localStorage.setItem('oneline_crm_leads_seen_at', String(now));
    } catch { /* not remembered */ }
    saveAlertsSeenAt(now).catch(() => {});
    const unreadIds = mentions.filter((m) => !m.readAt).map((m) => m.id);
    if (unreadIds.length) markMentionsRead(unreadIds).catch(() => {});
  };

  // Refresh relative timestamps while open; closing the panel does NOT mark items as read
  useEffect(() => {
    if (!showNotifMenu) return undefined;
    const timer = setInterval(() => setBellNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [showNotifMenu]);

  const totalNotifications = pendingDemands.length + groupedUnseenLeads.length + unseenIntake.length + recentDownloads.length + unreadMentionCount;

  // Dynamic breadcrumb labels
  const tabTitles = {
    inbox: isAr ? 'صندوق الوارد' : 'Inbox',
    dashboard: isAr ? 'لوحة القيادة' : 'Dashboard',
    leads: isAr ? 'العملاء والمبيعات' : 'Leads & Sales',
    kanban: isAr ? 'مسار الصفقات' : 'Pipeline Kanban',
    matching: isAr ? 'المطابقات الذكية' : 'Smart AI Matching',
    agents: isAr ? 'فريق المبيعات والعمولات' : 'Sales Team & Commissions',
    retargeting: isAr ? 'إعادة الاستهداف الذكي' : 'Smart Retargeting Hub',
    expat: isAr ? 'خدمات المغتربين' : 'Expat VIP Desk',
    trade_ins: isAr ? 'صفقات التبادل العقاري' : 'Trade-in Deals',
    properties: isAr ? 'محفظة العقارات' : 'Properties Portfolio',
    demands: isAr ? 'طلبات المشترين' : 'Buyer Demands',
    projects: isAr ? 'المشروعات الكبرى' : 'Mega Projects',
    tasks: isAr ? 'مهامي' : 'My tasks',
    viewings: isAr ? 'المعاينات' : 'Viewings',
    chat: isAr ? 'محادثة الفريق' : 'Team chat',
    performance: isAr ? 'مركز التقارير' : 'Reports Center',
    campaigns: isAr ? 'تقرير الحملات' : 'Campaign Report',
    ads: isAr ? 'الإعلانات والحملات' : 'Ads & Campaigns',
    financials: isAr ? 'المالية والأقساط' : 'Financials & Loans',
    analytics: isAr ? 'تحليلات وذكاء المنصة' : 'Visitor Intelligence & Analytics',
    visitor_intelligence: isAr ? 'تحليلات وذكاء المنصة' : 'Visitor Intelligence & Analytics',
    system: isAr ? 'إدارة المنظومة' : 'System Administration',
    areas: isAr ? 'المناطق والأحياء' : 'Districts CMS',
    corporate: isAr ? 'هوية الشركة والمؤسس' : 'Corporate CMS'
  };

  const systemSubTitles = {
    team: isAr ? 'الفريق والصلاحيات' : 'Team & roles',
    areas: isAr ? 'المناطق والأحياء' : 'Districts CMS',
    corporate: isAr ? 'هوية المؤسس والشركة' : 'Corporate & Founder CMS',
    site: isAr ? 'إعدادات الموقع' : 'Site settings',
    backup: isAr ? 'النسخ الاحتياطي والبيانات' : 'Backups & Restore',
    alerts: isAr ? 'تنبيهات الطلبات' : 'Request alerts',
    automation: isAr ? 'الأتمتة والتنبيهات' : 'Automations',
    errors: isAr ? 'أخطاء الموقع' : 'Site errors',
    uikit: isAr ? 'مكتبة التصميم' : 'UI kit'
  };

  const currentTabName = tabTitles[activeTab] || activeTab;
  const currentSubTabName = activeTab === 'system' ? (systemSubTitles[systemSubTab] || systemSubTab) : null;

  // Filtered matching items for live search
  const matchingLeads = useMemo(() => {
    if (!universalSearch || !universalSearch.trim()) return [];
    const q = normalizeArabicText(universalSearch);
    const qDigits = q.replace(/\D/g, '');
    return leads.filter(l => normalizeArabicText(l.name).includes(q) || phoneMatchesQuery(l.phone, qDigits)).slice(0, 4);
  }, [leads, universalSearch]);

  const matchingProperties = useMemo(() => {
    if (!universalSearch || !universalSearch.trim()) return [];
    const q = normalizeArabicText(universalSearch);
    return properties.filter(p => normalizeArabicText(p.title_ar).includes(q) || normalizeArabicText(p.locationName_ar).includes(q)).slice(0, 4);
  }, [properties, universalSearch]);

  const matchingDemands = useMemo(() => {
    if (!universalSearch || !universalSearch.trim()) return [];
    const q = normalizeArabicText(universalSearch);
    const qDigits = q.replace(/\D/g, '');
    return demands.filter(d => normalizeArabicText(d.text_ar).includes(q) || normalizeArabicText(d.clientName).includes(q) || phoneMatchesQuery(d.phone, qDigits)).slice(0, 4);
  }, [demands, universalSearch]);

  return (
    <header className="crm-topbar">
      {/* Left: Mobile Toggle & Dynamic Breadcrumb */}
      <div className="crm-topbar-left">
        <button
          type="button"
          onClick={onToggleMobileSidebar}
          className="crm-topbar-toggle-btn"
          title={isAr ? 'فتح القائمة الجانبية' : 'Toggle Sidebar'}
          aria-label="Toggle Sidebar"
        >
          <Menu size={18} />
        </button>

        <div className="crm-page-title">
          <span className="crm-page-title__main">{currentTabName}</span>
          {currentSubTabName && (
            <>
              <span className="crm-page-title__sep" aria-hidden="true">{isAr ? <ArrowLeft size={12} /> : <ArrowRight size={12} />}</span>
              <span className="crm-page-title__sub">{currentSubTabName}</span>
            </>
          )}
        </div>
      </div>

      {/* Center: Universal Search */}
      <div className="crm-topbar-search-wrap" ref={searchRef}>
        <Search size={14} className="crm-topbar-search-icon" />
        <input
          type="text"
          placeholder={isAr ? 'بحث في العملاء، العقارات، الأوامر…' : 'Search leads, properties, commands...'}
          value={universalSearch}
          onChange={(e) => setUniversalSearch(e.target.value)}
          className="crm-topbar-search-input"
        />
        <div className="crm-topbar-search-actions">
          {universalSearch && (
            <button
              type="button"
              onClick={() => setUniversalSearch('')}
              className="crm-topbar-search-clear"
              title={isAr ? 'مسح البحث' : 'Clear search'}
            >
              <X size={13} />
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenCommandPalette?.()}
            title={isAr ? 'لوحة الأوامر السريعة (Ctrl + K)' : 'Command Palette (Ctrl + K)'}
            className="crm-topbar-kbd-pill"
          >
            {SHORTCUT_LABEL}
          </button>
        </div>

        {/* Live Search Instant Results Dropdown */}
        {universalSearch.trim() && (
          <div className="crm-topbar-search-dropdown">
            {/* Matching Leads */}
            {matchingLeads.length > 0 && (
              <div className="crm-search-dropdown-group">
                <span className="crm-search-dropdown-title is-lead">
                  {isAr ? 'العملاء المطابقين' : 'Matching Leads'}
                </span>
                {matchingLeads.map(l => (
                  <div
                    key={l.id}
                    onClick={() => { setActiveTab('leads'); setUniversalSearch(''); }}
                    className="crm-search-result-item is-lead"
                  >
                    <div>
                      <div className="crm-search-result-name">{l.name}</div>
                      <div className="crm-search-result-sub">{l.phone}</div>
                    </div>
                    <span className="crm-search-result-badge">
                      {isAr ? ({ new: 'عميل محتمل', contacted: 'مؤهل', site_visit: 'اجتماع / معاينة', negotiating: 'تفاوض', closing: 'إغلاق', closed: 'إغلاق', inactive: 'غير متفاعل' }[l.status] || 'عميل محتمل') : (l.status || 'new')}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Matching Properties */}
            {matchingProperties.length > 0 && (
              <div className="crm-search-dropdown-group">
                <span className="crm-search-dropdown-title is-prop">
                  {isAr ? 'العقارات المطابقة' : 'Matching Properties'}
                </span>
                {matchingProperties.map(p => (
                  <div
                    key={p.id}
                    onClick={() => { setActiveTab('properties'); setUniversalSearch(''); }}
                    className="crm-search-result-item is-prop"
                  >
                    <div>
                      <div className="crm-search-result-name">{p.title_ar}</div>
                      <div className="crm-search-result-sub">{p.price?.toLocaleString('en-US')} ج.م</div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Matching Demands */}
            {matchingDemands.length > 0 && (
              <div className="crm-search-dropdown-group">
                <span className="crm-search-dropdown-title is-demand">
                  {isAr ? 'طلبات المشترين' : 'Matching Demands'}
                </span>
                {matchingDemands.map(d => (
                  <div
                    key={d.id}
                    onClick={() => { setActiveTab('demands'); setUniversalSearch(''); }}
                    className="crm-search-result-item is-demand"
                  >
                    <div>
                      <div className="crm-search-result-name">{d.text_ar || d.clientName}</div>
                      <div className="crm-search-result-sub">ميزانية: {d.budget} ج.م</div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {matchingLeads.length === 0 && matchingProperties.length === 0 && matchingDemands.length === 0 && (
              <div className="crm-notif-empty">
                <span>{isAr ? 'لا توجد نتائج مطابقة لبحثك' : 'No matching results found'}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right Actions Cluster */}
      <div className="crm-topbar-right">
        {/* Quick Action Button */}
        <div className="crm-quick-action-wrap" ref={quickActionRef}>
          <button
            type="button"
            onClick={() => setShowQuickActionMenu(!showQuickActionMenu)}
            className="crm-btn-primary-gold"
            aria-expanded={showQuickActionMenu}
            aria-haspopup="menu"
            aria-label={isAr ? 'إضافة جديد' : 'Add new'}
            style={{ padding: '6px 13px', fontSize: 'var(--crm-text-xs)' }}
          >
            <Plus size={14} />
            <span>{isAr ? 'جديد' : 'New'}</span>
            <ChevronDown size={12} style={{ transform: showQuickActionMenu ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
          </button>

          {showQuickActionMenu && (
            <div className="crm-quick-action-dropdown">
              {canAdd.lead !== false && (
                <button
                  type="button"
                  onClick={() => { if (onRequestOpen) onRequestOpen('add_lead'); else setActiveTab('leads'); setShowQuickActionMenu(false); }}
                  className="crm-quick-action-item"
                >
                  <Users size={15} style={{ color: 'var(--crm-info)' }} />
                  <span>{isAr ? 'عميل جديد' : 'New lead'}</span>
                </button>
              )}

              {canAdd.property !== false && (
                <button
                  type="button"
                  onClick={() => { if (onRequestOpen) onRequestOpen('add_property'); else setActiveTab('properties'); setShowQuickActionMenu(false); }}
                  className="crm-quick-action-item"
                >
                  <Building size={15} style={{ color: 'var(--crm-accent-text)' }} />
                  <span>{isAr ? 'عقار جديد' : 'New property'}</span>
                </button>
              )}

              {canAdd.demand !== false && (
                <button
                  type="button"
                  onClick={() => { if (onRequestOpen) onRequestOpen('add_demand'); else setActiveTab('demands'); setShowQuickActionMenu(false); }}
                  className="crm-quick-action-item"
                >
                  <Zap size={15} style={{ color: 'var(--crm-positive)' }} />
                  <span>{isAr ? 'طلب مشترٍ' : 'Buyer demand'}</span>
                </button>
              )}

              {canAdd.project !== false && (
                <button
                  type="button"
                  onClick={() => { if (onRequestOpen) onRequestOpen('add_project'); else setActiveTab('projects'); setShowQuickActionMenu(false); }}
                  className="crm-quick-action-item"
                >
                  <Building size={15} style={{ color: 'var(--crm-violet)' }} />
                  <span>{isAr ? 'مشروع جديد' : 'New project'}</span>
                </button>
              )}

              <div className="crm-quick-action-divider" />

              <button
                type="button"
                onClick={() => { setActiveTab('matching'); setShowQuickActionMenu(false); }}
                className="crm-quick-action-item"
              >
                <Sparkles size={15} style={{ color: 'var(--crm-accent-text)' }} />
                <span>{isAr ? 'المطابقات' : 'Matches'}</span>
              </button>

              {canAdd.retarget !== false && (
                <button
                  type="button"
                  onClick={() => { setActiveTab('retargeting'); setShowQuickActionMenu(false); }}
                  className="crm-quick-action-item"
                >
                  <Zap size={15} style={{ color: 'var(--crm-danger)' }} />
                  <span>{isAr ? 'حملة إعادة استهداف' : 'Retargeting campaign'}</span>
                </button>
              )}
            </div>
          )}
        </div>


        {/* Notifications Center */}
        <div className="crm-notif-wrap" ref={notifRef}>
          <button
            type="button"
            className="crm-notif-btn"
            onClick={() => { setBellNow(Date.now()); setShowNotifMenu(!showNotifMenu); }}
            title={isAr ? 'الإشعارات والتنبيهات' : 'Notifications'}
            aria-expanded={showNotifMenu}
          >
            <Bell size={16} />
            {totalNotifications > 0 && <span className="crm-notif-badge">{totalNotifications}</span>}
          </button>

          {showNotifMenu && (
            <div className="crm-notif-dropdown">
              <div className="crm-notif-header">
                <span className="crm-notif-header-title">
                  <Bell size={15} style={{ color: 'var(--crm-accent-text)' }} />
                  <span>{isAr ? 'الإشعارات' : 'Notifications'}</span>
                </span>
                <div className="crm-notif-header-actions">
                  {totalNotifications > 0 && (
                    <button type="button" className="ui-btn ui-btn--ghost ui-btn--xs" onClick={markAllSeen}>
                      {isAr ? 'تحديد الكل كمقروء' : 'Mark all read'}
                    </button>
                  )}
                  <span className="crm-notif-header-badge">
                    {totalNotifications} {isAr ? 'تنبيه' : 'alerts'}
                  </span>
                </div>
              </div>

              {/* Category Filter Tabs */}
              <div className="crm-notif-tabs">
                <button
                  type="button"
                  className={`crm-notif-tab-btn ${notifTab === 'all' ? 'is-active' : ''}`}
                  onClick={() => setNotifTab('all')}
                >
                  {isAr ? 'الكل' : 'All'} ({totalNotifications})
                </button>
                {((groupedUnseenLeads.length + unseenIntake.length) > 0 || notifTab === 'leads') && (
                <button
                  type="button"
                  className={`crm-notif-tab-btn ${notifTab === 'leads' ? 'is-active' : ''}`}
                  onClick={() => setNotifTab('leads')}
                >
                  {isAr ? 'العملاء' : 'Leads'} ({groupedUnseenLeads.length + unseenIntake.length})
                </button>
                )}
                {(unreadMentionCount > 0 || notifTab === 'mentions') && (
                <button
                  type="button"
                  className={`crm-notif-tab-btn ${notifTab === 'mentions' ? 'is-active' : ''}`}
                  onClick={() => setNotifTab('mentions')}
                >
                  {isAr ? 'إشارات' : 'Mentions'} ({unreadMentionCount})
                </button>
                )}
                {(recentDownloads.length > 0 || notifTab === 'downloads') && (
                <button
                  type="button"
                  className={`crm-notif-tab-btn ${notifTab === 'downloads' ? 'is-active' : ''}`}
                  onClick={() => setNotifTab('downloads')}
                >
                  {isAr ? 'التحميلات' : 'Downloads'} ({recentDownloads.length})
                </button>
                )}
                {(pendingDemands.length > 0 || notifTab === 'demands') && (
                <button
                  type="button"
                  className={`crm-notif-tab-btn ${notifTab === 'demands' ? 'is-active' : ''}`}
                  onClick={() => setNotifTab('demands')}
                >
                  {isAr ? 'الطلبات' : 'Demands'} ({pendingDemands.length})
                </button>
                )}
              </div>

              <div className="crm-notif-body">
                {alertsState === 'default' && (
                  <button
                    type="button"
                    className="crm-topbar-tool-btn"
                    onClick={async () => { if (await enableDesktopAlerts()) await enablePushReminders(pushProfile).catch(() => {}); setAlertsState(desktopAlertsState()); }}
                    style={{ width: '100%', justifyContent: 'center' }}
                  >
                    <Bell size={13} /> {isAr ? 'فعّل الإشعارات على الجهاز ده' : 'Turn on alerts on this device'}
                  </button>
                )}
                {alertsState === 'denied' && (
                  <small className="crm-notif-hint">
                    {isAr ? 'الإشعارات مقفولة للموقع ده من إعدادات المتصفح. افتحها من القفل جنب العنوان ← الإشعارات ← سماح.' : 'Notifications are blocked for this site in the browser settings.'}
                  </small>
                )}
                {alertsState === 'unsupported' && (
                  <small className="crm-notif-hint">
                    {isAr ? 'المتصفح ده مش بيدعم الإشعارات. على الآيفون: ثبّت الـCRM على الشاشة الرئيسية (مشاركة ← إضافة إلى الشاشة الرئيسية) وافتحه من هناك.' : 'This browser has no notifications. On iPhone, add the CRM to the Home Screen and open it from there.'}
                  </small>
                )}

                {/* Team @mentions */}
                {(notifTab === 'mentions' || (notifTab === 'all' && unreadMentionCount > 0)) && (
                  <section className="crm-notif-group">
                    <header className="crm-notif-group__head">
                      <span>{isAr ? 'إشارات الفريق ليك' : 'Team mentions'}</span>
                      <b>{unreadMentionCount}</b>
                    </header>
                    <MentionsList
                      isAr={isAr}
                      withHead={false}
                      onOpen={(m) => {
                        if (m.entityType === 'lead' && m.entityId) {
                          window.dispatchEvent(new CustomEvent('oneline_open_lead', { detail: { leadId: m.entityId } }));
                        } else if (m.entityType === 'property') setActiveTab('properties');
                        else if (m.entityType === 'project') setActiveTab('projects');
                        else setActiveTab('chat');
                        setShowNotifMenu(false);
                      }}
                    />
                  </section>
                )}

                {/* Unseen new leads: deduplicated by customer, the list scrolls */}
                {(notifTab === 'all' || notifTab === 'leads') && groupedUnseenLeads.length > 0 && (
                  <section className="crm-notif-group">
                    <header className="crm-notif-group__head">
                      <span>{isAr ? 'طلبات جديدة مستنية رد' : 'New requests to answer'}</span>
                      <b>{groupedUnseenLeads.length}</b>
                    </header>
                    {groupedUnseenLeads.slice(0, NOTIF_LIMIT).map(({ latest: l, count, ids }) => {
                      const kind = leadKind(l);
                      const Icon = KIND_ICON[kind];
                      const age = createdMs(l) ? ageLabel(bellNow - createdMs(l), isAr) : '';
                      const phone = (l.phone || l.whatsapp) ? formatPhoneNumber(l.phone || l.whatsapp) : '';
                      return (
                        <button
                          type="button"
                          key={l.id}
                          className={`crm-notif-row is-${kind}`}
                          onClick={() => {
                            if (typeof window !== 'undefined' && window.__oneline_is_editing_property) {
                              if (triggerToast) {
                                triggerToast(
                                  isAr
                                    ? 'لديك شاشة إدخال عقار مفتوحة. يرجى حفظها أو إغلاقها أولاً قبل فتح العميل.'
                                    : 'Finish property entry before viewing client.',
                                  'warning'
                                );
                              }
                              setShowNotifMenu(false);
                              return;
                            }
                            markOpened(ids);
                            window.dispatchEvent(new CustomEvent('oneline_open_lead', { detail: { leadId: l.id, lead: l } }));
                            setShowNotifMenu(false);
                          }}
                        >
                          <span className="crm-notif-row__icon" aria-hidden="true"><Icon size={16} /></span>
                          <span className="crm-notif-row__text">
                            <strong>{panelHeadline(l, isAr)}</strong>
                            <small>
                              <span>{l.name || (isAr ? 'عميل' : 'Client')}</span>
                              {phone && <PhoneText leadId={l.id} value={phone} isAr={isAr} showToggle={false} />}
                            </small>
                          </span>
                          <span className="crm-notif-row__meta">
                            {count > 1 && <b className="crm-notif-row__count">×{count}</b>}
                            {age && <time className="crm-notif-row__age">{age}</time>}
                          </span>
                        </button>
                      );
                    })}
                  </section>
                )}

                {/* Expat remote inspections and trade-ins */}
                {(notifTab === 'all' || notifTab === 'leads') && unseenIntake.length > 0 && (
                  <section className="crm-notif-group">
                    <header className="crm-notif-group__head">
                      <span>{isAr ? 'طلبات المغتربين والبدل' : 'Expat & trade-in requests'}</span>
                      <b>{unseenIntake.length}</b>
                    </header>
                    {unseenIntake.slice(0, NOTIF_LIMIT).map((r) => (
                      <button
                        type="button"
                        key={`${r._kind}-${r.id}`}
                        className="crm-notif-row is-intake"
                        onClick={() => { markOpened([r.id]); setActiveTab((INTAKE_KINDS[r._kind] || INTAKE_KINDS.remote_inspections).tab); setShowNotifMenu(false); }}
                      >
                        <span className="crm-notif-row__icon" aria-hidden="true"><Globe size={16} /></span>
                        <span className="crm-notif-row__text"><strong>{intakeHeadline(r, isAr)}</strong></span>
                      </button>
                    ))}
                  </section>
                )}

                {/* Unseen Client Downloads (matches badge count & clears on mark all read) */}
                {(notifTab === 'all' || notifTab === 'downloads') && recentDownloads.length > 0 && (
                  <section className="crm-notif-group">
                    <header className="crm-notif-group__head">
                      <span>{isAr ? 'آخر تحميلات البروشورات' : 'Client downloads'}</span>
                      <b>{recentDownloads.length}</b>
                    </header>
                    {recentDownloads.slice(0, NOTIF_LIMIT).map((d) => (
                      <div key={d.id} className="crm-notif-row is-download">
                        <span className="crm-notif-row__icon" aria-hidden="true"><Download size={16} /></span>
                        <span className="crm-notif-row__text">
                          <strong>{describeDownload(d, isAr)}</strong>
                          {(d.clientPhone || d.clientEmail) && <small><bdi dir="ltr">{d.clientPhone || d.clientEmail}</bdi></small>}
                        </span>
                      </div>
                    ))}
                  </section>
                )}

                {/* Pending Buyer Demands (accessible button) */}
                {(notifTab === 'all' || notifTab === 'demands') && pendingDemands.length > 0 && (
                  <button
                    type="button"
                    className="crm-notif-card is-demands"
                    onClick={() => { setActiveTab('demands'); setShowNotifMenu(false); }}
                  >
                    <span className="crm-notif-card__title">
                      <AlertTriangle size={13} aria-hidden="true" />
                      <span>{isAr ? `يوجد ${pendingDemands.length} طلب مشترٍ بحاجة للمراجعة!` : `${pendingDemands.length} pending demands`}</span>
                    </span>
                    <small className="crm-notif-card__sub">
                      {isAr ? 'انقر للذهاب لصفحة الطلبات واعتمادها' : 'Click to review and approve'}
                    </small>
                  </button>
                )}

                {totalNotifications === 0 && (
                  <div className="crm-notif-empty">
                    <CheckCircle2 size={24} style={{ color: 'var(--crm-positive)' }} />
                    <span>{isAr ? 'مفيش إشعارات جديدة' : 'No new notifications'}</span>
                  </div>
                )}
              </div>
              {unseenNewLeads.length > 0 && (
                <footer className="crm-notif-foot">
                  <button type="button" onClick={() => { setActiveTab('inbox'); setShowNotifMenu(false); }}>
                    <Inbox size={15} aria-hidden="true" />
                    {isAr ? 'افتح صندوق الوارد' : 'Open the inbox'}
                    {isAr ? <ArrowLeft size={14} aria-hidden="true" /> : <ArrowRight size={14} aria-hidden="true" />}
                  </button>
                </footer>
              )}
            </div>
          )}
        </div>

        {/* Account menu: role, launch readiness, site preview and sign-out live here instead of the bar */}
        <div className="crm-user-menu" ref={userMenuRef}>
          <button
            type="button"
            className={`crm-user-menu__btn ${isSimulationMode ? 'is-simulating' : ''}`}
            onClick={() => setShowUserMenu((v) => !v)}
            aria-expanded={showUserMenu}
            aria-haspopup="menu"
            aria-label={isAr ? 'قائمة الحساب' : 'Account menu'}
          >
            <span className="crm-user-menu__avatar" aria-hidden="true"><UserRound size={16} /></span>
            <span className="crm-user-menu__role">{isAr ? (activeRoleObj?.label_ar || activeRole) : (activeRoleObj?.label_en || activeRole)}</span>
            <ChevronDown size={14} aria-hidden="true" />
          </button>
          {showUserMenu && (
            <div className="crm-user-menu__panel" role="menu">
              {isSuperAdmin ? (
                <label className="crm-user-menu__field">
                  <span>{isAr ? 'معاينة كـ' : 'Preview as'}</span>
                  <select
                    className="crm-role-select"
                    value={selectedRole}
                    onChange={(e) => setSelectedRole(e.target.value)}
                  >
                    {currentRolesList.map(r => (
                      <option key={r.id} value={r.id}>{isAr ? r.label_ar : r.label_en}</option>
                    ))}
                  </select>
                </label>
              ) : (
                <div className="crm-user-menu__info">
                  <Lock size={14} aria-hidden="true" />
                  <span>{isAr ? (activeRoleObj?.label_ar || activeRole) : (activeRoleObj?.label_en || activeRole)}</span>
                </div>
              )}
              <PushToggleItem isAr={isAr} profile={pushProfile} triggerToast={triggerToast} />
              <button type="button" role="menuitem" className="crm-user-menu__item" onClick={() => { setShowGoLiveWizard(true); setShowUserMenu(false); }}>
                <Rocket size={16} aria-hidden="true" />
                <span>{isAr ? 'جاهزية الإطلاق' : 'Launch readiness'}</span>
              </button>
              <a role="menuitem" className="crm-user-menu__item" href="/" target="_blank" rel="noopener noreferrer" onClick={() => setShowUserMenu(false)}>
                <Globe size={16} aria-hidden="true" />
                <span>{isAr ? 'فتح الموقع' : 'Open the site'}</span>
              </a>
              <InstallAppButton
                lang={isAr ? 'ar' : 'en'}
                className="crm-user-menu__item crm-user-menu__install"
                label={isAr ? 'ثبّت 1Line CRM على الكمبيوتر' : 'Install 1Line CRM on this computer'}
                onDone={() => setShowUserMenu(false)}
              />
              <label className="crm-user-menu__field">
                <span>{isAr ? 'قفل تلقائي لو مفيش استخدام' : 'Auto-lock when idle'}</span>
                <select
                  className="crm-role-select"
                  value={lockMinutes}
                  onChange={(e) => { const m = Number(e.target.value); setLockMinutes(m); setLockMinutesState(m); markCrmActive(); }}
                >
                  {LOCK_OPTIONS.map((m) => <option key={m} value={m}>{lockLabel(m, isAr)}</option>)}
                </select>
              </label>
              {(offlineShell === 'ready' || offlineShell === 'reload') && (
                <div className="crm-user-menu__info">
                  <WifiOff size={14} aria-hidden="true" />
                  <span>{offlineShell === 'reload'
                    ? (isAr ? 'حدّث الصفحة مرة علشان الجهاز يشتغل من غير إنترنت' : 'Reload once so this device can work offline')
                    : canUnlockOffline()
                    ? (isAr ? 'الجهاز ده جاهز يشتغل من غير إنترنت' : 'This device is ready to work offline')
                    : (isAr ? 'علشان يفتح من غير إنترنت، اخرج وادخل مرة بكلمة السر' : 'Sign out and in once so the password works offline')}</span>
                </div>
              )}
              {onLock && (
                <button type="button" role="menuitem" className="crm-user-menu__item" onClick={() => { setShowUserMenu(false); onLock(); }}>
                  <Lock size={16} aria-hidden="true" />
                  <span>{isAr ? 'اقفل اللوحة دلوقتي' : 'Lock now'}</span>
                </button>
              )}
              <div className="crm-user-menu__divider" />
              <button type="button" role="menuitem" className="crm-user-menu__item is-danger" onClick={onLogout}>
                <LogOut size={16} aria-hidden="true" />
                <span>{isAr ? 'تسجيل الخروج' : 'Sign out'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
