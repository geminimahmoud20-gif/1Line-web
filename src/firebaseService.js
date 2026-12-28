// =============================================================
//  ONE LINE SOLUTIONS - FIREBASE DATA SERVICE LAYER
//  Handles all CRUD operations for Leads, Demands and the rest of the CRM data.
//  Falls back to localStorage if Firebase is not configured.
// =============================================================

//  The implementation lives in src/services/ (one module per domain); this file is the single
//  import point the app and firebaseLazy.js use.

export * from './services/catalog.js';
export * from './services/cmsMedia.js';
export * from './services/propertyMeta.js';
export * from './services/adStats.js';
export * from './services/clientErrors.js';
export * from './services/contactIntents.js';
export * from './services/leads.js';
export * from './services/backupService.js';
export * from './services/team.js';
export * from './services/downloads.js';
export { listPlatformAccounts } from './services/platformAccounts.js';
export * from './services/deals.js';
export { settleQueuedWrites } from './services/offlineSync.js';
export { issueReceipt } from './services/receipts.js';
export { loadLeadMessages } from './services/leadMessages.js';
export { loadCommissionPayments, saveCommissionPayment, voidCommissionPayment } from './services/commissionPayments.js';
export { loadNotifyStatus, sendTestAlert, loadAlertsSeenAt, saveAlertsSeenAt, runDailyReport } from './services/staffNotify.js';
export { loadAuditEvents } from './services/auditLog.js';
export { pushSupported, pushReminderState, enablePushReminders, disablePushReminders } from './services/pushReminders.js';
export { loadCampaignSpend, saveCampaignSpend, loadCampaignLinks, saveCampaignLinks, loadMonthlySpend, saveMonthlySpend } from './services/campaignSpend.js';
export { subscribeToTasks, addTask, addTaskWithId, updateTask, removeTask, fetchDoneTasks } from './services/tasks.js';
export { loadGoals, saveGoals } from './services/goals.js';
export { loadKpiTargets, saveKpiTargets } from './services/kpiTargets.js';
export { loadDepartmentOps, saveDepartmentOps } from './services/departmentOps.js';
export { loadDecisionSnapshots, saveDecisionSnapshot } from './services/decisionSnapshots.js';
export { registerSelf, subscribeToPeople, subscribeToNotes, sendNote, removeNote, subscribeToMentions, markMentionsRead } from './services/teamNotes.js';
export { subscribeToChats, subscribeToMessages, openChat, sendChatMessage, markChatRead } from './services/privateChat.js';
export { pullMetaSpend, pullMetaPerformance, pullMetaMonthly } from './services/adsSpend.js';
export { REQUEST_CONTACT_FIELDS } from './services/requestContacts.js';
export * from './services/demands.js';
export * from './services/analytics.js';
export * from './services/intake.js';
export * from './services/settings.js';
export * from './services/auth.js';
