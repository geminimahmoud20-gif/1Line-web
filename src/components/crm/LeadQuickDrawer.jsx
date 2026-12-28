import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { AlertTriangle, Building, Check, ChevronLeft, ChevronRight, CircleCheckBig, ClipboardCheck, MessageSquare, Phone, ShieldAlert, Trash2, X } from 'lucide-react';
import { PROPERTY_TYPES } from '../../data/propertiesData';
import { areaListLoaded } from '../../utils/areasData';
import { placeNameOf } from '../../utils/buyerRequest';
import { trackEvent } from '../../utils/visitorTracker';
import LeadDrawerOverview from './lead-profile/LeadDrawerOverview';
import LeadDrawerMatching from './lead-profile/LeadDrawerMatching';
import LeadDrawerBuyers from './lead-profile/LeadDrawerBuyers';
import { boardStagesFor, buyersForSeller, askingPriceOf } from '../../utils/leadPipeline';
import { boardColumnOf, PROGRESS_STAGE_IDS } from '../../utils/dealStages';
import LostReasonModal from './LostReasonModal';
import FieldInspectionModal from './FieldInspectionModal';
import StageDeliverableModal from './StageDeliverableModal';
import SiteVisitModal from './SiteVisitModal';
import { validateStageTransition, HIGH_VALUE_DEAL_THRESHOLD, handoffToCrmTask } from '../../services/stateMachineEngine';
import { addTask, updateTask } from '../../firebaseLazy';
import { useTasks } from '../../hooks/useTasks';
import { isVisitTask } from '../../utils/viewings';
import { formatPhoneNumber } from '../../utils/crmNoteSanitizer';
import { auditContactUse } from '../../utils/contactAudit';
import { leadScore, isSellerLead, isAccountLead, firstContactPatch, leadBudget, isOpenLead } from '../../utils/crmLeadViews';
import { checkStageChange, isManagerRole, outcomeEntry, outcomeSave, outcomeById, guardStage } from '../../utils/stageGate';
import { useAuth } from '../../context/AuthContext';
import { scheduleNextAttempt } from '../../utils/retryCall';
import { suggestNextStep, SKIP_LOG } from '../../utils/nextStep';
import NextStepSheet from './NextStepSheet';
import { completion, dayKeyFrom, dueLabel, MAX_CALL_ATTEMPTS, generatePlaybookTasksForStage } from '../../utils/tasks';
import useAreas from '../../hooks/useAreas';
import { rankAndNominateProperties } from '../../services/matchingEngineV2';
import { scoreForBuyer, MATCH_THRESHOLD, formatWhatsAppPhone } from '../../utils/matchingEngine';
import { liveListings } from '../../utils/marketStats';
import { Avatar, Drawer, Button, IconButton, Badge, Tabs, useConfirm } from '../ui';
import ClientDetails from './client-file/ClientDetails';
import ClientTimeline from './client-file/ClientTimeline';
import ClientMessages from './client-file/ClientMessages';
import ClientDocuments from './client-file/ClientDocuments';
import { buildTimeline } from '../../utils/clientTimeline';
import './stage-colors.css';
import './lead-drawer.css';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import BrokerFile from './lead-profile/BrokerFile';
import { brokerUnits, brokerDemands, brokerLeadsOf } from '../../utils/brokerFile';
import { userDisplayName } from '../../utils/assignees';
import LeadTeamPanel from './lead-profile/LeadTeamPanel';
import ClientSideCard from './lead-profile/ClientSideCard';
import ClientPlatformTab from './lead-profile/ClientPlatformTab';
import LeadCommissionBox from './lead-profile/LeadCommissionBox';
import useClientHistory from '../../hooks/useClientHistory';
import { personActivity } from '../../utils/platformAccounts';
import { clientInsights } from '../../utils/clientInsights';
import useTeamMembers from '../../hooks/useTeamMembers';
import AccountBadge from './AccountBadge';
import usePlatformAccounts from '../../hooks/usePlatformAccounts';
import { accountStatus } from '../../utils/platformAccounts';
import { attentionOf, nextStepFor as stepFor } from '../../utils/dealSignals';
import { clientRoleOf, missingFor } from '../../utils/clientRole';
import { ownerMessages, ownerMessageFor } from '../../utils/ownerMessages';
import { buyerMessages, buyerMessageFor } from '../../utils/buyerMessages';
import { stageSinceMs, toMs, daysLabel, shortMoney } from '../../utils/pipelineCards';
import { isActiveListing } from '../../utils/listingDedupe';

/** The message that fits this client now, first and marked; the others follow */
const fitFirst = (all, fit, isAr) => [
  { ...fit, title: `${fit.title} · ${isAr ? 'المناسبة دلوقتي' : 'suggested'}` },
  ...all.filter((m) => m.id !== fit.id)
];

const SHORT_STEPPER_LABELS = {
  seller: {
    new: 'جديد',
    contacted: 'مؤهل',
    site_visit: 'معاينة',
    negotiating: 'عروض',
    closed: 'تم البيع'
  },
  buyer: {
    new: 'جديد',
    contacted: 'مؤهل',
    site_visit: 'معاينة',
    negotiating: 'تفاوض',
    closed: 'تم التعاقد'
  }
};

export default function LeadQuickDrawer({
  lead,
  onClose,
  onUpdateLead,
  onDeleteLead,
  canDeleteLeads = false,
  onConvertToProperty,
  onNavigate,
  tab: tabProp,
  onTabChange,
  properties = [],
  demands = [],
  filteredLeads = [],
  allLeads = [],
  isAr = true,
  triggerToast,
  activeRole = 'super_admin',
  mayAssignTasks = false,
  seesAccounts = false,
  canSeeMoney = false,
  canRecordMoney = false,
  canEditClient = true,
  intake = []
}) {
  const platform = usePlatformAccounts(seesAccounts && Boolean(lead));
  const [newNote, setNewNote] = useState('');
  const [bookingOpen, setBookingOpen] = useState(false);
  const [lostOpen, setLostOpen] = useState(false);
  const [inspectionOpen, setInspectionOpen] = useState(false);
  const [localTab, setLocalTab] = useState('work'); // 'work' | 'client' | 'team' | 'history' | 'matching' | 'broker'
  const members = useTeamMembers(allLeads);
  const areas = useAreas();
  const activeTab = tabProp || localTab;
  const isPhone = useMediaQuery('(max-width: 639px)');
  const tabsTop = useRef(null);
  const setActiveTab = (t) => {
    setLocalTab(t);
    onTabChange?.(t);
    // The tabs stay on screen while a long section scrolls; the next section opens from its start
    const at = tabsTop.current;
    const box = at?.closest('.ui-modal__body');
    if (box && at.getBoundingClientRect().top < box.getBoundingClientRect().top) at.scrollIntoView({ block: 'start' });
  };
  const goToOutcome = () => {
    setActiveTab('work');
    requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById('crm-ld-call')?.scrollIntoView({ block: 'start', behavior: 'smooth' })));
  };
  const [inlineBlocker, setInlineBlocker] = useState(null);
  const [deliverableModalOpen, setDeliverableModalOpen] = useState(false);
  const confirm = useConfirm();
  const { currentUser } = useAuth();
  const { tasks } = useTasks();
  const [nextStepFor, setNextStepFor] = useState('');
  const [nextStepConfig, setNextStepConfig] = useState(null);

  // Dirty State (Unsaved Changes) Protection
  const hasUnsavedChanges = Boolean(newNote.trim());

  const safeClose = useCallback(async () => {
    if (hasUnsavedChanges) {
      const discard = await confirm({
        title: isAr ? 'تقفل من غير ما تحفظ؟' : 'Close without saving?',
        message: isAr ? 'الملاحظة أو موعد المعاينة اللي كتبته هيضيع.' : 'The note or viewing you typed will be lost.',
        confirmLabel: isAr ? 'اقفل وامسحها' : 'Discard and close'
      });
      if (!discard) return;
    }
    onClose();
  }, [hasUnsavedChanges, isAr, onClose, confirm]);

  // The phone's back gesture closes the drawer instead of leaving the CRM (Esc is handled by the Drawer)
  // Runs once per opening: it used to re-run whenever safeClose changed (every update to the lead),
  // and its cleanup's history.back() fired a popstate that the next run took as "close", so logging
  // a call, changing the stage or saving anything closed the drawer.
  const isOpen = Boolean(lead);
  const safeCloseRef = useRef(safeClose);
  useEffect(() => { safeCloseRef.current = safeClose; }, [safeClose]);
  useEffect(() => {
    if (!isOpen) return undefined;
    window.history.pushState({ modalOpen: true }, '');
    const handlePopState = () => { safeCloseRef.current(); };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      if (window.history.state?.modalOpen) {
        window.history.back();
      }
    };
  }, [isOpen]);

  // An owner selling a unit gets buyers for it, not units to buy (utils/leadPipeline)
  const sellerFile = Boolean(lead) && isSellerLead(lead);
  // The same ranking the "matches" tab shows, so the tab count and the list agree
  const matchingResult = useMemo(
    () => (lead && !sellerFile ? rankAndNominateProperties(lead, liveListings(properties), { scorer: (p, buyer) => scoreForBuyer(p, buyer, areas), minScore: MATCH_THRESHOLD }) : { matches: [] }),
    [lead, sellerFile, properties, areas]
  );
  const sellerBuyers = useMemo(
    () => (lead && sellerFile ? buyersForSeller(lead, allLeads.length ? allLeads : filteredLeads, demands) : []),
    [lead, sellerFile, allLeads, filteredLeads, demands]
  );

  // «ملف الوسيط»: for brokers, and for anyone who brought units, requests or pipeline deals
  const brokerCount = useMemo(
    () => (lead ? brokerUnits(lead, properties).length + brokerDemands(lead, demands).length + brokerLeadsOf(lead, allLeads).length : 0),
    [lead, properties, demands, allLeads]
  );
  const showBrokerFile = Boolean(lead) && (lead.type === 'broker' || brokerCount > 0);

  const linkedProperty = useMemo(() => {
    if (!lead?.id || !properties?.length) return null;
    return properties.find(p => String(p.sourceLeadId) === String(lead.id) && isActiveListing(p))
      || properties.find(p => String(p.sourceLeadId) === String(lead.id))
      || null;
  }, [lead, properties]);
  const hasActiveLinkedProperty = Boolean(linkedProperty && isActiveListing(linkedProperty));

  // Everything this person did under the same number: requests (older ones fetched once per file), demands,
  // downloads and saved browsing. The side card, the platform tab and the counts all read this one result.
  const history = useClientHistory(lead);
  const people = useMemo(() => {
    const map = new Map([...allLeads, ...filteredLeads].map((l) => [String(l.id), l]));
    history.leads.forEach((l) => { if (!map.has(String(l.id))) map.set(String(l.id), l); });
    return [...map.values()];
  }, [allLeads, filteredLeads, history.leads]);
  const activity = useMemo(
    () => (lead ? personActivity(lead, { leads: people, demands, intake, downloads: platform.downloads || [], index: platform.index }) : null),
    [lead, people, demands, intake, platform.downloads, platform.index]
  );
  const insights = useMemo(() => (lead ? clientInsights(lead, activity, properties) : null), [lead, activity, properties]);

  // Refresh clock & clear transient per-lead UI state whenever switching leads (Prev/Next navigation)
  const [nowMs, setNowMs] = useState(() => Date.now());
  const leadIdKey = lead?.id || '';
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNowMs(Date.now());
    setInlineBlocker(null);
    setNewNote('');
    setBookingOpen(false);
    setLostOpen(false);
  }, [leadIdKey]);
  if (!lead) return null;

  // Next / Prev lead navigation index
  const currentIndex = filteredLeads.findIndex(l => l.id === lead.id);
  const prevLead = currentIndex > 0 ? filteredLeads[currentIndex - 1] : null;
  const nextLead = currentIndex < filteredLeads.length - 1 ? filteredLeads[currentIndex + 1] : null;

  const cleanPhone = (lead.phone || '').replace(/[^0-9+]/g, '');
  // Masked numbers (010****78) are shown as text only: no call / WhatsApp link to a broken number
  const hasRealPhone = Boolean(lead.phone || lead.whatsapp) && !/\*/.test(`${lead.phone || ''}${lead.whatsapp || ''}`);
  // Shared with every other WhatsApp link in the CRM (utils/matchingEngine): adds Egypt's 20 only to a
  // bare Egyptian mobile, and leaves an expat's number (already carrying its own country code) alone,
  // unlike the old inline rule here that forced a 20 prefix onto any number not already starting with it.
  const egWhatsapp = formatWhatsAppPhone(lead.whatsapp || lead.phone || '');

  // Stage Pipeline Steps
  // A buyer's or an owner's stages (same ids, different names and rules)
  const STAGE_TONES = { new: 'info', contacted: 'primary', site_visit: 'warning', negotiating: 'warning', closed: 'success', inactive: 'neutral', lost: 'danger' };
  const stages = boardStagesFor(lead).map((st) => ({ ...st, tone: STAGE_TONES[st.id] }));

  // The old «توقيع وحجز» step sits in the «إغلاق» chip (boardColumnOf)
  const currentColumn = boardColumnOf(lead.status);

  const nextStageFor = (curr) => {
    const idx = PROGRESS_STAGE_IDS.indexOf(curr);
    return (idx >= 0 && idx < PROGRESS_STAGE_IDS.length - 1) ? PROGRESS_STAGE_IDS[idx + 1] : (curr || 'new');
  };

  const handleApproveHighValue = () => {
    const nowIso = new Date().toISOString();
    const agent = userDisplayName(currentUser) || 'د. محمود الباز';
    onUpdateLead?.(lead.id, {
      isFounderApproved: true,
      founderApprovedAt: nowIso,
      founderApprovedBy: agent,
      _bypassGate: true,
      _forceStage: true,
      activityLogs: [
        {
          timestamp: nowIso,
          action: 'تم اعتماد الصفقة الكبرى رسمياً بواسطة المؤسس (د. محمود الباز) ✍️',
          kind: 'approval',
          agent
        },
        ...(Array.isArray(lead.activityLogs) ? lead.activityLogs : [])
      ].slice(0, 100)
    }, lead.version);
    setInlineBlocker(null);
    triggerToast?.(isAr ? 'تم اعتماد الصفقة الكبرى رسمياً من قِبل المؤسس د. محمود الباز' : 'High-value deal approved by Founder', 'success');
  };

  const handleUpdateStatus = (newStatus, lostFields, forceBypass = false) => {
    if (!onUpdateLead) return;
    if (newStatus === 'lost' && !lostFields) { setLostOpen(true); return; }

    let nextHandoff = null;
    if (!forceBypass) {
      if (!guardStage(lead, { status: newStatus, ...(newStatus === 'lost' ? { lostReason: lostFields?.lostReason || 'pending' } : {}) }, { role: activeRole, toast: triggerToast })) return;

      const validation = validateStageTransition(lead, newStatus, {
        userRole: activeRole,
        lostReason: lostFields?.lostReason || (newStatus === 'lost' ? lostFields?.reason : undefined),
        isFounderApproved: lead.isFounderApproved || activeRole === 'super_admin'
      });

      if (!validation.allowed) {
        setInlineBlocker({
          targetStatus: newStatus,
          deliverableKey: validation.deliverableKey,
          missingDeliverable: validation.missingDeliverable
        });
        triggerToast?.(validation.missingDeliverable, 'error');
        return;
      }
      if (validation.nextTask) {
        nextHandoff = validation.nextTask;
      }
    }

    setInlineBlocker(null);

    const stageObj = stages.find(s => s.id === newStatus);
    const timeStr = new Date().toLocaleTimeString(isAr ? 'ar-EG-u-nu-latn' : 'en-US', { hour: '2-digit', minute: '2-digit' });
    const noteEntry = `[${timeStr}] تم تحديث المرحلة إلى: "${isAr ? stageObj?.label_ar : stageObj?.label_en}"`;
    const updatedNotes = lead.notes ? `${noteEntry}\n${lead.notes}` : noteEntry;

    const nowIso = new Date().toISOString();
    const updates = {
      status: newStatus,
      statusUpdatedAt: nowIso,
      _bypassGate: true,
      _forceStage: true,
      ...(newStatus === 'lost' ? { ...lostFields, lostAt: nowIso } : (lead.status === 'lost' ? { lostReason: null, lostNote: null, lostAt: null } : {})),
      notes: updatedNotes,
      lastActivityAt: nowIso,
      ...(nextHandoff ? { latestHandoffTask: nextHandoff } : {})
    };

    if (nextHandoff) {
      const crmTask = handoffToCrmTask(nextHandoff, lead, currentUser);
      if (crmTask) {
        addTask(crmTask).catch(() => {});
      }
    }

    onUpdateLead(lead.id, updates, lead.version);
    triggerToast?.(isAr ? `تم تحديث مرحلة العميل إلى "${stageObj?.label_ar}"` : `Stage updated to ${stageObj?.label_en}`, 'success');
  };

  // The same two checks handleUnifiedSave runs, asked first: a refused move must not leave a task behind or lose the note
  const checkBeforeSave = ({ newStage, lostReason }) => {
    if (!newStage || newStage === lead.status) return '';
    const gate = checkStageChange(lead, { status: newStage, ...(newStage === 'lost' ? { lostReason } : {}) }, { isManager: isManagerRole(activeRole) });
    // A deal with no value yet: the contract step below is where its price is typed
    if (!gate.ok && gate.code !== 'value') return gate.message;
    const validation = validateStageTransition(lead, newStage, { userRole: activeRole, lostReason, isFounderApproved: lead.isFounderApproved || activeRole === 'super_admin' });
    if (validation.allowed) return gate.ok ? '' : gate.message;
    // Something has to be filled in the file first: the notice there has the buttons for it
    setInlineBlocker({ targetStatus: newStage, deliverableKey: validation.deliverableKey, missingDeliverable: validation.missingDeliverable });
    triggerToast?.(validation.missingDeliverable, 'error');
    setNextStepFor('');
    setNextStepConfig(null);
    return null;
  };

  const handleUnifiedSave = (meta = {}, task = null) => {
    const { newStage, note, channel } = meta;
    const nowIso = new Date().toISOString();
    const channelLabels = {
      whatsapp: isAr ? 'واتساب' : 'WhatsApp',
      call: isAr ? 'اتصال هاتف' : 'Phone Call',
      visit: isAr ? 'معاينة ميدانية' : 'Viewing',
      meeting: isAr ? 'اجتماع في المكتب' : 'Office Meeting',
      note: isAr ? 'ملاحظة داخلية' : 'Internal Note'
    };
    const chLabel = channelLabels[channel] || (isAr ? 'تواصل' : 'Contact');

    const logText = note 
      ? `تواصل (${chLabel}): ${note}`
      : `تم التواصل مع العميل (${chLabel})`;

    const newLogs = [
      {
        timestamp: nowIso,
        action: logText,
        kind: 'contact',
        channel: channel || 'whatsapp',
        agent: userDisplayName(currentUser)
      },
      ...(Array.isArray(lead.activityLogs) ? lead.activityLogs : [])
    ].slice(0, 100);

    const timeStr = new Date().toLocaleTimeString(isAr ? 'ar-EG-u-nu-latn' : 'en-US', { hour: '2-digit', minute: '2-digit' });
    const noteEntry = note ? `[${timeStr}] ${chLabel}: ${note}` : `[${timeStr}] تم التواصل عبر ${chLabel}`;
    const updatedNotes = lead.notes ? `${noteEntry}\n${lead.notes}` : noteEntry;

    const patch = {
      activityLogs: newLogs,
      notes: updatedNotes,
      lastActivityAt: nowIso,
      lastContactedAt: nowIso,
      ...(firstContactPatch(lead) || {})
    };

    const changingStage = newStage && newStage !== lead.status;
    if (changingStage) {
      const stagePatch = { status: newStage, ...(newStage === 'lost' ? { lostReason: meta.lostReason || 'other' } : {}) };
      if (!guardStage(lead, stagePatch, { role: activeRole, toast: triggerToast })) return;

      const validation = validateStageTransition(lead, newStage, {
        userRole: activeRole,
        lostReason: meta.lostReason || (newStage === 'lost' ? 'other' : undefined),
        isFounderApproved: lead.isFounderApproved || activeRole === 'super_admin'
      });
      if (!validation.allowed) {
        setInlineBlocker({ targetStatus: newStage, deliverableKey: validation.deliverableKey, missingDeliverable: validation.missingDeliverable });
        triggerToast?.(validation.missingDeliverable, 'error');
        return;
      }

      patch._bypassGate = true;
      patch._forceStage = true;
      patch.status = newStage;
      patch.statusUpdatedAt = nowIso;
      if (newStage === 'lost') {
        patch.lostReason = meta.lostReason || 'other';
        patch.lostAt = nowIso;
        if (meta.lostNote) patch.lostNote = meta.lostNote;
      } else if (lead.status === 'lost') {
        patch.lostReason = null;
        patch.lostNote = null;
        patch.lostAt = null;
      }
      if (validation.nextTask) {
        patch.latestHandoffTask = validation.nextTask;
        const crmTask = handoffToCrmTask(validation.nextTask, lead, currentUser);
        if (crmTask) addTask(crmTask).catch(() => {});
      }
      if (newStage !== 'lost') {
        const playbookTasks = generatePlaybookTasksForStage(lead, newStage, currentUser);
        playbookTasks.forEach((pt) => addTask(pt).catch(() => {}));
      }
    }

    if (onUpdateLead) {
      onUpdateLead(lead.id, patch, lead.version);
    }
    setInlineBlocker(null);

    const stageLabel = stages.find(s => s.id === newStage)?.[isAr ? 'label_ar' : 'label_en'] || newStage;
    if (newStage === 'lost') {
      triggerToast?.(isAr ? 'تم نقل العميل إلى "خسارة" وتسجيل السبب بنجاح' : 'Lead marked as lost', 'info');
    } else if (changingStage) {
      const taskMsg = task ? (isAr ? ` وجدولة: ${task.title}` : ` & task scheduled`) : '';
      triggerToast?.(isAr ? `تم تسجيل التواصل ونقل العميل إلى "${stageLabel}"${taskMsg}` : 'Contact logged & stage updated', 'success');
    } else {
      triggerToast?.(isAr ? 'تم تسجيل التواصل بنجاح' : 'Contact logged', 'success');
    }
  };

  // firstContactPatch only sets lastContactedAt on the first tap (or to stop the "waiting for reply" clock);
  // every tap still belongs in the client's history, so a plain lastActivityAt bump logs it when that patch is null.
  // All the app actually knows is that it opened WhatsApp/the dialer, not what got said, so an open task of the
  // same kind due today or earlier is closed on that honest wording rather than a guessed outcome.
  const markContacted = (channel) => {
    auditContactUse(lead, channel);
    if (!onUpdateLead) return;
    const at = new Date().toISOString();
    const today = dayKeyFrom();
    const dueTask = tasks.find((t) => t.status === 'open' && String(t.leadId) === String(lead.id) && t.kind === channel && String(t.dueAt || '').slice(0, 10) <= today);
    const patch = firstContactPatch(lead, at) || { lastActivityAt: at };
    const label = channel === 'whatsapp' ? 'تواصل بالواتساب' : 'اتصال بالعميل';
    onUpdateLead(lead.id, { ...patch, _logAction: dueTask ? `${label} — اتقفلت مهمة: ${dueTask.title}` : label }, lead.version);
    if (dueTask) updateTask(dueTask.id, completion({ uid: currentUser?.uid, name: userDisplayName(currentUser) }));
  };

  const handleWhatsAppClick = () => {
    markContacted('whatsapp');
    setNextStepConfig({
      channel: 'whatsapp',
      targetStage: nextStageFor(lead.status)
    });
  };

  const handleCallClick = () => {
    markContacted('call');
    setNextStepConfig({
      channel: 'call',
      targetStage: nextStageFor(lead.status)
    });
  };

  // Activity outcome (utils/stageGate): one tap logs what happened. The stage lock reads it, a negative one carries
  // its reason, «لم يرد» counts the attempts, and only a qualifying one (interested, viewing booked) moves a brand-new client to «مؤهل».
  const handleLogCall = (outcomeId, extra = {}) => {
    if (!onUpdateLead) return;
    // A viewing that was set has a day, an hour and a place: the booking form logs the result with them
    if (outcomeId === 'viewing_set') { setBookingOpen(true); return; }
    const me = { uid: currentUser?.uid, name: userDisplayName(currentUser) };
    const entry = outcomeEntry(outcomeId, me, extra);
    if (!entry) {
      triggerToast?.(isAr ? 'النتيجة السلبية لازم يتسجّل معاها السبب.' : 'A negative outcome needs a reason.', 'error');
      return;
    }
    const patch = outcomeSave(lead, entry, { lose: extra.lose });
    const label = outcomeById(outcomeId)?.ar || outcomeId;
    if (outcomeId === 'viewing_done') {
      // The booked viewing is this one: off the calendar's «ميعادها فات» list, and its reminder is closed
      const sv = lead.siteVisit;
      if (['booked', 'confirmed'].includes(sv?.status)) patch.siteVisit = { ...sv, status: 'done', endedAt: entry.at };
      const today = dayKeyFrom();
      for (const t of tasks) {
        if (t.status === 'open' && String(t.leadId) === String(lead.id) && isVisitTask(t, lead) && (t.id === sv?.taskId || t.dueAt.slice(0, 10) <= today)) updateTask(t.id, completion(me));
      }
    }
    onUpdateLead(lead.id, patch, lead.version);
    triggerToast?.(isAr ? `اتسجّلت النتيجة: ${label}${patch.status === 'lost' ? ' · واتنقل لخسارة' : ''}` : `Outcome logged: ${label}`, 'success');
    // «لم يرد»: the next try becomes a task, up to the third; after that the client can move to غير متفاعل
    if (outcomeId === 'no_answer') {
      const attempts = patch.outcomeAttempts;
      scheduleNextAttempt({ id: lead.id, name: lead.name }, attempts, me).then((t) => {
        if (t) triggerToast?.(isAr ? `محاولة ${attempts} من ${MAX_CALL_ATTEMPTS} بلا رد. اتضافت مهمة المحاولة الجاية: ${dueLabel(t.task, true)}` : `Try ${attempts} of ${MAX_CALL_ATTEMPTS} unanswered; next call added as a task`, 'info');
        else if (attempts >= MAX_CALL_ATTEMPTS) triggerToast?.(isAr ? `${MAX_CALL_ATTEMPTS} محاولات بلا رد. تقدر تنقله «غير متفاعل».` : `${MAX_CALL_ATTEMPTS} tries without an answer: you can mark it unresponsive.`, 'info');
      });
    }
    // every positive/neutral outcome must leave a next step (or a logged «no next step»)
    if (suggestNextStep(outcomeId)) setNextStepFor(outcomeId);
    trackEvent('crm_call_logged', { leadId: lead.id, outcome: outcomeId });
  };

  const skipNextStep = () => {
    const at = new Date().toISOString();
    const who = userDisplayName(currentUser);
    onUpdateLead?.(lead.id, {
      activityLogs: [{ timestamp: at, action: SKIP_LOG, kind: 'note', ...(who ? { agent: who } : {}) }, ...(Array.isArray(lead.activityLogs) ? lead.activityLogs : [])].slice(0, 100)
    }, lead.version);
    setNextStepFor('');
  };

  // Add Custom Note: saved in the activity log, so it has a real time in the client's history
  const handleAddNote = (e) => {
    e.preventDefault();
    if (!newNote.trim() || !onUpdateLead) return;
    const at = new Date().toISOString();
    const me = userDisplayName(currentUser);
    onUpdateLead(lead.id, {
      activityLogs: [{ timestamp: at, action: newNote.trim(), kind: 'note', ...(me ? { agent: me } : {}) }, ...(Array.isArray(lead.activityLogs) ? lead.activityLogs : [])].slice(0, 100),
      lastActivityAt: at
    }, lead.version);

    setNewNote('');
    triggerToast?.(isAr ? 'اتضافت الملاحظة' : 'Note added', 'success');
  };

  const handleDelete = async () => {
    const ok = await confirm({
      title: isAr ? `حذف ملف "${lead.name || 'العميل'}"؟` : `Delete "${lead.name || 'client'}"?`,
      message: isAr 
        ? 'هل أنت متأكد من الحذف النهائي للعميل؟ سيتم مسح سجل المكالمات والمتابعات بالكامل. إذا كان العميل غير مهتم، يفضل نقله لمرحلة «خسارة» مع ذكر السبب لحفظ السجل.'
        : 'Are you sure you want to permanently delete this lead? All call logs and history will be lost.',
      confirmLabel: isAr ? 'تأكيد الحذف النهائي' : 'Delete',
      cancelLabel: isAr ? 'إلغاء' : 'Cancel',
      tone: 'danger'
    });
    if (!ok) return;
    onDeleteLead(lead.id);
    onClose();
  };

  const handleSafeConvertToProperty = async () => {
    if (!onConvertToProperty) return;
    if (hasActiveLinkedProperty) {
      onConvertToProperty(lead);
      return;
    }
    const details = lead.details || {};
    const size = parseInt(details.size, 10);
    const hasPrice = askingPriceOf(lead) > 0 || (lead.budget && Number(String(lead.budget).replace(/[^0-9]/g, '')) > 0);
    const hasPhotos = Array.isArray(details.images) && details.images.length > 0;

    const missingSpecs = [];
    if (!size) missingSpecs.push(isAr ? 'المساحة' : 'Size');
    if (!hasPrice) missingSpecs.push(isAr ? 'السعر' : 'Price');
    if (!hasPhotos) missingSpecs.push(isAr ? 'الصور' : 'Photos');

    if (missingSpecs.length > 0) {
      const ok = await confirm({
        title: isAr ? 'تحويل العقار كمسودة غير منشورة' : 'Convert as Hidden Draft',
        message: isAr
          ? `الوحدة تنقصها بيانات أساسية (${missingSpecs.join('، ')}). هل تريد إنشاء مسودة عقار غير منشورة (مخفية) واستكمال مواصفاتها في لوحة العقارات؟`
          : `Missing specs (${missingSpecs.join(', ')}). Create a hidden draft?`,
        confirmLabel: isAr ? 'إنشاء مسودة مخفية' : 'Create Draft',
        cancelLabel: isAr ? 'إلغاء' : 'Cancel'
      });
      if (!ok) return;
    }
    onConvertToProperty(lead);
  };

  // Schedule Viewing Action
  const rawLeadArea = lead.area || lead.details?.area;
  const leadArea = (!rawLeadArea || rawLeadArea === 'undefined' || rawLeadArea === 'null') ? 'سوهاج' : rawLeadArea;
  // Live list; an id no longer in it shows as «منطقة محذوفة», not a code. A client with no area is just «سوهاج»
  const knownArea = placeNameOf(leadArea, areas);
  const areaName = leadArea === 'سوهاج' ? 'سوهاج' : leadArea === 'all' ? 'كل المناطق' : (knownArea || (areaListLoaded(areas) ? 'منطقة محذوفة' : 'سوهاج'));
  const areaInMessage = leadArea !== 'all' && knownArea ? knownArea : 'سوهاج'; // never «منطقة محذوفة» to a client
  const rawPropType = lead.propertyType || lead.details?.propertyType;
  const propType = (!rawPropType || rawPropType === 'undefined' || rawPropType === 'null') ? 'عقار' : rawPropType;
  const propTypeName = PROPERTY_TYPES.find(p => p.id === propType)?.name_ar || (propType === 'undefined' ? 'عقار' : propType);

  const isSeller = sellerFile;
  const isViewingRequest = lead.type === 'viewing_request' || lead.type === 'visit' || Boolean(lead.details?.visitDate) || Boolean(lead.viewingPropertyId);

  let whatsappTemplates;

  if (isSeller) {
    // Owner wording and a default that follows the stage (utils/ownerMessages)
    const ctx = { areaName: areaInMessage, propTypeName, agentName: userDisplayName(currentUser) };
    whatsappTemplates = fitFirst(ownerMessages(lead, ctx), ownerMessageFor(lead, ctx), isAr);
  } else if (isViewingRequest) {
    whatsappTemplates = [
      {
        title: isAr ? 'تأكيد موعد المعاينة وإرسال اللوكيشن' : 'Confirm Viewing & Location',
        msg: `أهلاً بك أستاذ ${lead.name}، بخصوص طلب معاينة العقار في ${areaInMessage}، يسعدنا تأكيد الموعد المناسب لحضرتك. مستشارك العقاري سيكون بانتظارك في الموقع، ونرسل لحضرتك اللوكيشن وتفاصيل النقطة المحددة.`
      },
      {
        title: isAr ? 'اقتراح موعد بديل للمعاينة' : 'Reschedule / Alternative Slot',
        msg: `مرحباً أستاذ ${lead.name}، نتواصل معك بخصوص معاينة ${propTypeName} في ${areaInMessage}. هل يناسبك ترتيب موعد غداً أو في نهاية الأسبوع في الفترة الصباحية أم المسائية؟`
      },
      {
        title: isAr ? 'إرسال بروشور وتفاصيل الوحدة' : 'Send Brochure & Specs',
        msg: `تحياتنا أستاذ ${lead.name}، تجد مرفقاً كافة تفاصيل ومواصفات العقار الذي طلبت معاينته في ${areaInMessage} مع خطة الأسعار وطرق السداد المتاحة.`
      }
    ];
  } else {
    // Buyer wording and a default that follows the stage, same as the owner side (utils/buyerMessages)
    const ctx = { areaName: areaInMessage, propTypeName, agentName: userDisplayName(currentUser) };
    whatsappTemplates = fitFirst(buyerMessages(lead, ctx), buyerMessageFor(lead, ctx), isAr);
  }

  const score = leadScore(lead);
  const temperature = { hot: { ar: 'ساخن', en: 'Hot', tone: 'danger' }, warm: { ar: 'دافئ', en: 'Warm', tone: 'warning' }, cold: { ar: 'بارد', en: 'Cold', tone: 'info' } }[lead.temperature];
  const phoneText = formatPhoneNumber(lead.phone || lead.whatsapp) || '—';
  // Clean holder display name (resolves raw emails/UIDs to human names)
  const holder = lead.ownerName || lead.claimedBy || (lead.assignedTo && lead.assignedTo !== 'Unassigned' ? lead.assignedTo : '');
  const holderLower = String(holder || '').toLowerCase();
  
  let cleanHolder;
  if (holderLower.includes('elbaz') || holderLower.includes('moudelbaz')) {
    cleanHolder = isAr ? 'د. محمود الباز' : 'Dr. Mahmoud Elbaz';
  } else {
    const matchedMember = members?.find(m => 
      m.email === holder || 
      m.uid === holder || 
      m.id === holder ||
      (m.email && holder && m.email.toLowerCase().startsWith(holderLower)) ||
      (m.email && holder && holderLower.startsWith(m.email.split('@')[0].toLowerCase()))
    ) || (currentUser && (
      currentUser.email === holder || 
      currentUser.uid === holder || 
      (currentUser.email && holder && holderLower.startsWith(currentUser.email.split('@')[0].toLowerCase()))
    ) ? currentUser : null);

    cleanHolder = matchedMember?.name || matchedMember?.displayName 
      || (holder ? (holder.includes('@') ? holder.split('@')[0] : holder).replace(/[0-9._-]+/g, ' ').trim() : null);
  }

  // An unassigned client has no owner: never show the signed-in user in its place
  if (cleanHolder && (cleanHolder.includes('@') || /^[a-z0-9._-]+$/i.test(cleanHolder))) {
    if (/elbaz/i.test(cleanHolder)) {
      cleanHolder = isAr ? 'د. محمود الباز' : 'Dr. Mahmoud Elbaz';
    } else {
      cleanHolder = cleanHolder.split('@')[0].replace(/[0-9._-]+/g, ' ').trim();
    }
  }

  const historyCount = buildTimeline(lead).events.length;
  // The decision first: what is wrong with this deal, and the one thing to do next
  const dealValue = leadBudget(lead);
  const signal = isOpenLead(lead) ? attentionOf(lead, { now: nowMs, value: dealValue }) : null;
  const accountOnly = isOpenLead(lead) && isAccountLead(lead) && !isSellerLead(lead);
  const role = clientRoleOf(lead);
  const account = accountStatus(activity?.registeredAt ? { hasAccount: true } : lead, platform.index, platform);
  const missing = missingFor(lead);
  const nextLine = isOpenLead(lead) ? (accountOnly ? stepFor(lead, 'new') : stepFor(lead)) : '';
  const setClientType = (type) => {
    const prev = lead.type || 'account';
    onUpdateLead?.(lead.id, { type, lastActivityAt: new Date().toISOString() }, lead.version);
    triggerToast?.(isAr ? 'اتحدّد نوع العميل' : 'Client type set', 'success', {
      onUndo: () => onUpdateLead?.(lead.id, { type: prev, _undo: true, lastActivityAt: new Date().toISOString() }, (lead.version || 0) + 1),
      undoLabel: isAr ? 'تراجع' : 'Undo',
      duration: 6000
    });
  };
  const sinceMs = stageSinceMs(lead);
  const touchedMs = toMs(lead.lastContactedAt);
  const facts = [
    Number.isFinite(sinceMs) ? (isAr ? `في المرحلة ${daysLabel(Math.max(0, nowMs - sinceMs), true)}` : `In stage ${daysLabel(Math.max(0, nowMs - sinceMs), false)}`) : null,
    Number.isFinite(touchedMs) ? (isAr ? `آخر تواصل ${daysLabel(Math.max(0, nowMs - touchedMs), true)}` : `Last contact ${daysLabel(Math.max(0, nowMs - touchedMs), false)}`) : (isAr ? 'لسه ما اتكلمش معاه' : 'Not contacted yet')
  ].filter(Boolean);
  // What it is about, in one line: only what is really in the file, never a default area or type
  const asks = [rawPropType && rawPropType !== 'undefined' && propTypeName, rawLeadArea && rawLeadArea !== 'undefined' && areaName, lead.details?.size && `${lead.details.size} ${isAr ? 'م²' : 'm²'}`].filter(Boolean);
  const currentIdx = stages.findIndex((st) => st.id === currentColumn);
  const outOfPath = ['lost', 'inactive'].includes(currentColumn) || lead.status === 'lost';

  return (
    <>
      <Drawer
        open
        onClose={safeClose}
        title={(
          <span className="crm-ld__who">
            <span aria-hidden="true"><Avatar name={lead.name || '؟'} size="lg" toned /></span>
            <span dir="auto">{lead.name || (isAr ? 'عميل بدون اسم' : 'Unnamed client')}</span>
          </span>
        )}
        size="wide"
        description={(
          <span className="crm-ld__badges">
            <Badge tone={role.tone}>{isAr ? role.ar : role.en}</Badge>
            <AccountBadge status={account} isAr={isAr} showNo />
            {temperature && <Badge tone={temperature.tone} dot>{isAr ? temperature.ar : temperature.en}</Badge>}
            {lead.isArchived && <Badge>{isAr ? 'مؤرشف' : 'Archived'}</Badge>}
          </span>
        )}
        closeLabel={isAr ? 'إغلاق' : 'Close'}
        headerActions={(
          <div className="crm-ld__nav">
            <IconButton
              size="sm"
              label={prevLead ? `${isAr ? 'العميل السابق' : 'Previous'}: ${prevLead.name || ''}` : (isAr ? 'العميل السابق' : 'Previous')}
              icon={isAr ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
              disabled={!prevLead}
              onClick={() => prevLead && onNavigate?.(prevLead)}
            />
            <span className="crm-ld__counter" dir="ltr">{currentIndex + 1} / {filteredLeads.length || 1}</span>
            <IconButton
              size="sm"
              label={nextLead ? `${isAr ? 'العميل التالي' : 'Next'}: ${nextLead.name || ''}` : (isAr ? 'العميل التالي' : 'Next')}
              icon={isAr ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}
              disabled={!nextLead}
              onClick={() => nextLead && onNavigate?.(nextLead)}
            />
          </div>
        )}
        footer={isPhone ? (
          <div className="crm-ld__bar">
            {hasRealPhone && <a href={`tel:${cleanPhone}`} onClick={handleCallClick} className="ui-btn ui-btn--primary"><Phone size={18} aria-hidden="true" />{isAr ? 'اتصال' : 'Call'}</a>}
            {hasRealPhone && <a href={`https://wa.me/${egWhatsapp}`} target="_blank" rel="noopener noreferrer" onClick={handleWhatsAppClick} className="ui-btn ui-btn--secondary crm-ld__wa"><MessageSquare size={18} aria-hidden="true" />{isAr ? 'واتساب' : 'WhatsApp'}</a>}
            <Button variant="secondary" icon={<ClipboardCheck size={18} aria-hidden="true" />} onClick={goToOutcome}>{isAr ? 'النتيجة' : 'Result'}</Button>
          </div>
        ) : null}
      >
        <div className="crm-ld" data-stage={lead.status || 'new'}>
          <ClientSideCard
            lead={lead}
            isAr={isAr}
            phoneText={phoneText === '—' ? '' : phoneText}
            callHref={hasRealPhone ? `tel:${cleanPhone}` : ''}
            waHref={hasRealPhone ? `https://wa.me/${egWhatsapp}` : ''}
            onCall={handleCallClick}
            onWhatsApp={handleWhatsAppClick}
            holder={cleanHolder}
            score={score}
            account={account}
            activity={activity}
            insights={insights}
            historyLoading={history.loading}
            missing={activeTab === 'work' && sellerFile ? [] : missing}
            onFill={() => setActiveTab('client')}
            onOpenActivity={() => setActiveTab('platform')}
          />
          <div className="crm-ld__main">
          {(role.hint || dealValue >= HIGH_VALUE_DEAL_THRESHOLD) && (
            <section className="crm-ld__role" aria-label={isAr ? 'تنبيهات الملف' : 'File notices'}>
              {role.hint && isAr && <span className="crm-ld__role-hint">{role.hint}</span>}
              {dealValue >= HIGH_VALUE_DEAL_THRESHOLD && (
                lead.isFounderApproved ? (
                  <Badge tone="success">{isAr ? 'معتمدة من المؤسس (د. محمود الباز)' : 'Founder Approved'}</Badge>
                ) : (
                  <div className="crm-ld__founder-pending">
                    <Badge tone="danger">{isAr ? 'بانتظار اعتماد المؤسس (+5 مليون)' : 'Pending Founder Approval'}</Badge>
                    {activeRole === 'super_admin' && (
                      <button type="button" onClick={handleApproveHighValue} className="crm-ld__founder-approve-btn">
                        {isAr ? 'اعتماد الصفقة الآن' : 'Approve Now'}
                      </button>
                    )}
                  </div>
                )
              )}
            </section>
          )}
          <section className="crm-ld__hero" aria-label={isAr ? 'الصفقة' : 'The deal'}>
            <div className="crm-ld__hero-top">
              <p className="crm-ld__ask">
                {dealValue > 0 && <strong><bdi>{shortMoney(dealValue, isAr)} {isAr ? 'ج.م' : 'EGP'}</bdi></strong>}
                <span>{asks.length > 0 ? asks.join(' · ') : (dealValue > 0 ? '' : (isAr ? 'لسه مش معروف عايز إيه' : 'Request not known yet'))}</span>
              </p>
              <div className="crm-ld__outs">
                <button type="button" className="crm-ld__side-chip" aria-pressed={currentColumn === 'inactive'} onClick={() => handleUpdateStatus('inactive')}>{isAr ? 'غير متفاعل' : 'Unresponsive'}</button>
                <button type="button" className="crm-ld__side-chip is-lost" aria-pressed={currentColumn === 'lost' || lead.status === 'lost'} onClick={() => handleUpdateStatus('lost')}>{isAr ? 'خسارة' : 'Lost'}</button>
              </div>
            </div>
            <div className={`crm-ld__path${outOfPath ? ' is-out' : ''}`} role="group" aria-label={isAr ? 'مراحل المسار' : 'Pipeline stages'}>
              {stages.slice(0, 5).map((st, idx) => {
                const isCurrent = currentColumn === st.id;
                const isPassed = currentIdx > idx && !outOfPath;
                return (
                  <button
                    type="button"
                    key={st.id}
                    className={`crm-ld__step${isCurrent ? ' is-current' : ''}${isPassed ? ' is-passed' : ''}`}
                    aria-current={isCurrent ? 'step' : undefined}
                    onClick={() => setNextStepConfig({ targetStage: st.id, channel: 'call' })}
                    title={isAr ? st.label_ar : st.label_en}
                  >
                    {isPassed && <Check size={14} aria-hidden="true" />}
                    <span>{(isAr && SHORT_STEPPER_LABELS[isSeller ? 'seller' : 'buyer']?.[st.id]) || (isAr ? st.label_ar : st.label_en)}</span>
                  </button>
                );
              })}
            </div>
            <div className={`crm-ld__decide${signal ? ` is-${signal.tone}` : ''}`}>
              {nextLine && <span className="crm-ld__decide-icon" aria-hidden="true">{signal ? <AlertTriangle size={18} /> : <CircleCheckBig size={18} />}</span>}
              <div className="crm-ld__decide-text">
                {nextLine && <strong>{isAr ? 'الخطوة الجاية: ' : 'Next: '}{nextLine}</strong>}
                <small>{[nextLine && (signal ? `${signal.label}${signal.days ? (isAr ? ` ${signal.days} يوم` : ` ${signal.days}d`) : ''}` : (isAr ? 'ماشي في معاده' : 'On track')), ...facts].filter(Boolean).join(' · ')}</small>
            {accountOnly && onUpdateLead && (
              <div className="crm-ld__classify" role="group" aria-label={isAr ? 'حدّد نوع العميل' : 'Set the client type'}>
                <span>{isAr ? 'عايز إيه؟' : 'Wants to:'}</span>
                <button type="button" onClick={() => setClientType('buyer')}>{isAr ? 'مشتري' : 'Buyer'}</button>
                <button type="button" onClick={() => setClientType('seller')}>{isAr ? 'بائع / مالك' : 'Seller'}</button>
                <button type="button" onClick={() => setClientType('broker')}>{isAr ? 'وسيط' : 'Broker'}</button>
                <button type="button" onClick={() => setClientType('investor')}>{isAr ? 'مستثمر' : 'Investor'}</button>
              </div>
            )}
              </div>
            </div>
          </section>

          {linkedProperty && (linkedProperty.approval === 'rejected' || linkedProperty.status === 'rejected') && (
            <div className="crm-ld__rejected-banner">
              <div className="crm-ld__rejected-banner-text">
                <ShieldAlert size={16} />
                <span>{isAr ? 'تم رفض العقار المربوط بهذا العميل من قِبل الإدارة.' : 'Property from this lead was rejected by management.'}</span>
              </div>
              {lead.status !== 'lost' && onUpdateLead && (
                <button
                  type="button"
                  className="ui-btn ui-btn--danger ui-btn--xs"
                  onClick={() => handleUpdateStatus('lost', { lostReason: 'property_rejected', lostReasonDetails: 'تم رفض العقار من قِبل الإدارة' }, true)}
                >
                  {isAr ? 'نقل الصفقة إلى مرفوض / خسارة' : 'Mark Lost / Rejected'}
                </button>
              )}
            </div>
          )}

          {inlineBlocker && (
            <div className="crm-ld__blocker">
              <div className="crm-ld__blocker-head">
                <div className="crm-ld__blocker-title">
                  <AlertTriangle size={16} aria-hidden="true" /><span>{isAr ? 'قبل ما ينتقل للمرحلة دي:' : 'Before this stage:'}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setInlineBlocker(null)}
                  className="crm-ld__blocker-close"
                  aria-label={isAr ? 'إغلاق' : 'Close'}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
              <p className="crm-ld__blocker-msg">
                {inlineBlocker.missingDeliverable}
              </p>
              <div className="crm-ld__blocker-actions">
                {['site_visit_report', 'gate2_and_written_offer', 'gate3_and_executed_price', 'seller_executed_price'].includes(inlineBlocker.deliverableKey) && (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => setDeliverableModalOpen(true)}
                  >
                    {isAr ? 'استكمال المخرج الآن' : 'Complete deliverable'}
                  </Button>
                )}
                {inlineBlocker.deliverableKey === 'founder_high_value_approval' && activeRole === 'super_admin' && (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={handleApproveHighValue}
                  >
                    {isAr ? 'اعتماد الصفقة رسمياً (د. محمود الباز)' : 'Approve Deal (Founder)'}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setActiveTab('client');
                  }}
                >
                  {isAr ? 'استكمال البيانات بالملف' : 'Fill details'}
                </Button>
                {activeRole === 'super_admin' && inlineBlocker.deliverableKey !== 'founder_high_value_approval' && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleUpdateStatus(inlineBlocker.targetStatus, null, true)}
                  >
                    {isAr ? 'تجاوز بصلاحية الإدارة' : 'Bypass (Admin)'}
                  </Button>
                )}
              </div>
            </div>
          )}

          <div ref={tabsTop} className="crm-ld__tabs-top" />
          <Tabs
            label={isAr ? 'أقسام ملف العميل' : 'Client sections'}
            value={activeTab}
            onChange={setActiveTab}
            items={[
              { id: 'work', label: isAr ? 'الشغل' : 'Work' },
              ...(lead.lastWhatsAppAt ? [{ id: 'whatsapp', label: isAr ? 'واتساب' : 'WhatsApp', count: Number(lead.whatsappMessages) || null }] : []),
              { id: 'platform', label: isAr ? 'طلباته ونشاطه' : 'Activity', count: activity?.events.length || null },
              sellerFile
                ? { id: 'matching', label: isAr ? 'مشترين مناسبين' : 'Buyers', count: sellerBuyers.length }
                : { id: 'matching', label: isAr ? 'العقارات المناسبة' : 'Matches', count: matchingResult.matches.length },
              { id: 'client', label: isAr ? 'بياناته' : 'Details' },
              { id: 'history', label: isAr ? 'سجل الفريق' : 'Team log', count: historyCount || null },
              { id: 'docs', label: isAr ? 'المستندات' : 'Docs', count: (lead?.documents || []).length || null },
              { id: 'team', label: isAr ? 'الفريق' : 'Team' },
              ...(showBrokerFile ? [{ id: 'broker', label: isAr ? 'ملف الوسيط' : 'Broker file', count: brokerCount || null }] : [])
            ]}
          />

          {activeTab === 'work' && (
            <LeadDrawerOverview
              key={lead.id}
              activeRole={activeRole}
              onOpenClient={() => setActiveTab('client')}
              convertAction={sellerFile && onConvertToProperty ? (
                <Button variant="secondary" size="sm" icon={<Building size={16} aria-hidden="true" />} onClick={handleSafeConvertToProperty}>
                  {hasActiveLinkedProperty ? (isAr ? 'تعديل العقار المربوط' : 'Edit linked listing') : (isAr ? 'حوّله لعقار' : 'To listing')}
                </Button>
              ) : null}
              lead={lead}
              egWhatsapp={hasRealPhone ? egWhatsapp : ''}
              handleLogCall={handleLogCall}
              markContacted={() => markContacted('whatsapp')}
              agentName={userDisplayName(currentUser)}
              onBookViewing={() => setBookingOpen(true)}
              isAr={isAr}
              properties={properties}
              whatsappTemplates={whatsappTemplates}
              onUpdateLead={onUpdateLead}
              triggerToast={triggerToast}
              onOpenInspection={() => setInspectionOpen(true)}
            />
          )}

          {activeTab === 'client' && (
            <div className="crm-ld__stack">
              <section className="crm-ld__block">
                <ClientDetails key={lead.id} lead={lead} onUpdateLead={onUpdateLead} isAr={isAr} lang={isAr ? 'ar' : 'en'} triggerToast={triggerToast} userRole={activeRole} />
              </section>
              <LeadCommissionBox key={`commission-${lead.id}`} lead={lead} isAr={isAr} onUpdateLead={onUpdateLead} canSeeMoney={canSeeMoney} canRecordMoney={canRecordMoney} me={{ uid: currentUser?.uid, name: userDisplayName(currentUser) }} triggerToast={triggerToast} />
              {(activeRole === 'super_admin' || canDeleteLeads) && onDeleteLead && (
                <Button variant="ghost" size="sm" className="crm-ld__delete" icon={<Trash2 size={16} aria-hidden="true" />} onClick={handleDelete}>{isAr ? 'حذف العميل نهائيًا' : 'Delete client'}</Button>
              )}
            </div>
          )}

          {activeTab === 'platform' && (
            <ClientPlatformTab
              key={lead.id}
              lead={lead}
              isAr={isAr}
              allLeads={people}
              activity={activity}
              insights={insights}
              loading={history.loading}
              properties={properties}
            />
          )}

          {activeTab === 'whatsapp' && (
            <ClientMessages
              key={lead.id}
              lead={lead}
              isAr={isAr}
              waHref={hasRealPhone ? `https://wa.me/${egWhatsapp}` : ''}
              onReply={handleWhatsAppClick}
              onReplied={() => {
                const at = new Date().toISOString();
                onUpdateLead?.(lead.id, { lastContactedAt: at, lastActivityAt: at, _logAction: isAr ? 'رد على العميل في واتساب' : 'Replied on WhatsApp' }, lead.version);
              }}
            />
          )}

          {activeTab === 'docs' && (
            <ClientDocuments
              key={lead.id}
              lead={lead}
              isAr={isAr}
              onUpdateLead={onUpdateLead}
              triggerToast={triggerToast}
            />
          )}

          {activeTab === 'history' && (
            <ClientTimeline
              lead={lead}
              isAr={isAr}
              newNote={newNote}
              setNewNote={setNewNote}
              onAddNote={handleAddNote}
            />
          )}

          {activeTab === 'matching' && sellerFile && (
            <LeadDrawerBuyers
              lead={lead}
              buyers={sellerBuyers}
              areaName={areaName}
              propTypeName={propTypeName}
              isAr={isAr}
              onUpdateLead={onUpdateLead}
              triggerToast={triggerToast}
            />
          )}

          {activeTab === 'matching' && !sellerFile && (
            <LeadDrawerMatching
              areas={areas}
              egWhatsapp={hasRealPhone ? egWhatsapp : ''}
              isAr={isAr}
              lead={lead}
              matchingResult={matchingResult}
              canEdit={canEditClient}
              properties={properties}
              onUpdateLead={onUpdateLead}
              triggerToast={triggerToast}
            />
          )}

          {activeTab === 'broker' && showBrokerFile && (
            <BrokerFile lead={lead} properties={properties} demands={demands} leads={allLeads} />
          )}

          {activeTab === 'team' && (
            <LeadTeamPanel key={lead.id} lead={lead} isAr={isAr} triggerToast={triggerToast} onUpdateLead={onUpdateLead} members={members} canAssign={mayAssignTasks} activeRole={activeRole} />
          )}

          </div>
        </div>
      </Drawer>
      {(nextStepFor || nextStepConfig) && (
        <NextStepSheet
          key={`${lead.id}-${nextStepConfig?.targetStage || nextStepFor || 'step'}`}
          lead={lead}
          outcomeId={nextStepFor}
          initialChannel={nextStepConfig?.channel || 'whatsapp'}
          targetStage={nextStepConfig?.targetStage}
          stages={stages}
          isAr={isAr}
          me={{ uid: currentUser?.uid, name: userDisplayName(currentUser) }}
          beforeSave={checkBeforeSave}
          onSaved={(t, meta) => {
            setNextStepFor('');
            setNextStepConfig(null);
            handleUnifiedSave(meta, t);
          }}
          onStageOnly={(targetStage, meta) => {
            setNextStepFor('');
            setNextStepConfig(null);
            handleUnifiedSave({ ...meta, newStage: targetStage }, null);
          }}
          onSkip={skipNextStep}
          onClose={() => {
            setNextStepFor('');
            setNextStepConfig(null);
          }}
        />
      )}
      {lostOpen && (
        <LostReasonModal
          lead={lead}
          isAr={isAr}
          onCancel={() => setLostOpen(false)}
          onConfirm={(fields) => { setLostOpen(false); handleUpdateStatus('lost', fields); }}
        />
      )}
      {bookingOpen && <SiteVisitModal isOpen onClose={() => setBookingOpen(false)} lead={lead} leads={allLeads} properties={properties} onUpdateLead={onUpdateLead} activeRole={activeRole} lang={isAr ? 'ar' : 'en'} triggerToast={triggerToast} />}
      {inspectionOpen && (
        <FieldInspectionModal
          isOpen={inspectionOpen}
          onClose={() => setInspectionOpen(false)}
          lead={lead}
          properties={properties}
          onSaveReport={onUpdateLead}
          lang={isAr ? 'ar' : 'en'}
          triggerToast={triggerToast}
          currentUser={currentUser}
        />
      )}
      {deliverableModalOpen && inlineBlocker && (
        <StageDeliverableModal
          isOpen={deliverableModalOpen}
          onClose={() => setDeliverableModalOpen(false)}
          blockerInfo={inlineBlocker}
          lead={lead}
          onCompleteDeliverable={async (targetLead, _key, fields) => {
            const targetStatus = inlineBlocker.targetStatus;
            setDeliverableModalOpen(false);
            setInlineBlocker(null);
            if (onUpdateLead && targetLead) {
              // «إغلاق» asks for more than one thing (the offer, then the contract and the price): the stage moves once all are in
              const next = targetStatus ? validateStageTransition({ ...targetLead, ...fields }, targetStatus, { userRole: activeRole, isFounderApproved: targetLead.isFounderApproved || activeRole === 'super_admin' }) : { allowed: true };
              const nowIso = new Date().toISOString();
              await onUpdateLead(targetLead.id, {
                ...fields,
                ...(targetStatus && next.allowed ? { status: targetStatus, statusUpdatedAt: nowIso, _bypassGate: true, _forceStage: true } : {}),
                lastActivityAt: nowIso
              }, targetLead.version);
              if (next.allowed) triggerToast?.(isAr ? 'اتسجّل، والعميل اتنقل للمرحلة' : 'Saved and moved', 'success');
              else {
                setInlineBlocker({ targetStatus, deliverableKey: next.deliverableKey, missingDeliverable: next.missingDeliverable });
                triggerToast?.(isAr ? 'اتسجّل. فاضل خطوة قبل النقل' : 'Saved. One more step before the move', 'info');
              }
            }
          }}
        />
      )}
    </>
  );
}
