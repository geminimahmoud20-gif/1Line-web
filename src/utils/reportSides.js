// Buyers and owners go through different stages at a different pace, and mixing them hid both (CRM feedback,
// 2026-12-19). Every report shows the two apart, with a switch between them (components/crm/SideReports.jsx).
import { isSellerLead } from './crmLeadViews.js';
import { STAGE_LABELS, STAGE_LABELS_SELLER } from './performanceReport.js';

export const REPORT_SIDES = [
  { id: 'buyer', ar: 'عملاء الشراء', en: 'Buyer clients', filter: (l) => !isSellerLead(l), labels: STAGE_LABELS },
  { id: 'seller', ar: 'عروض البيع', en: 'Sell offers', filter: (l) => isSellerLead(l), labels: STAGE_LABELS_SELLER }
];
