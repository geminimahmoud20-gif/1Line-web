// =============================================================
//  The quick filters above the clients list: money, stage, last result and follow-up.
//  Pure: tests/unit/lead-quick-filters.test.mjs
// =============================================================
import { leadBudget, isOverdue, isDueToday, localDayKey } from './crmLeadViews.js';
import { outcomesOf } from './stageGate.js';
import { nextTaskFor, bucketOf } from './tasks.js';

export const PRICE_RANGES = [
  { id: 'lt500', ar: 'أقل من 500 ألف', en: 'Under 500k', min: 1, max: 499_999 },
  { id: '500-1m', ar: 'من 500 ألف لمليون', en: '500k – 1M', min: 500_000, max: 999_999 },
  { id: '1-2m', ar: 'من مليون لـ 2 مليون', en: '1M – 2M', min: 1_000_000, max: 1_999_999 },
  { id: '2-3m', ar: 'من 2 لـ 3 مليون', en: '2M – 3M', min: 2_000_000, max: 2_999_999 },
  { id: '3m+', ar: '3 مليون فأكتر', en: '3M and up', min: 3_000_000, max: Infinity },
  { id: 'none', ar: 'من غير مبلغ', en: 'No amount', min: 0, max: 0 }
];
export const STAGE_CHOICES = [
  { id: 'new', ar: 'عميل محتمل', en: 'New' },
  { id: 'contacted', ar: 'مؤهل', en: 'Qualified' },
  { id: 'site_visit', ar: 'معاينة', en: 'Viewing' },
  { id: 'negotiating', ar: 'تفاوض', en: 'Negotiating' },
  { id: 'closing', ar: 'تعاقد', en: 'Closing' }
];
export const RESULT_CHOICES = [
  { id: 'never', ar: 'لسه محدش كلّمه', en: 'No result yet' },
  { id: 'no_answer', ar: 'آخر مرة ما ردّش', en: 'Did not answer' },
  { id: 'answered', ar: 'آخر مرة ردّ', en: 'Answered' }
];
export const FOLLOW_CHOICES = [
  { id: 'late', ar: 'متابعة متأخرة', en: 'Late' },
  { id: 'today', ar: 'متابعة النهارده', en: 'Today' },
  { id: 'none', ar: 'من غير متابعة', en: 'Nothing planned' }
];
export const NO_QUICK = { price: '', stage: '', result: '', follow: '' };

const followOf = (lead, tasks, now) => {
  const task = nextTaskFor(tasks, lead.id);
  const today = localDayKey(now);
  if (task) {
    const bucket = bucketOf(task, now);
    return bucket === 'overdue' ? 'late' : bucket === 'today' ? 'today' : 'later';
  }
  if (isOverdue(lead, today)) return 'late';
  if (isDueToday(lead, today)) return 'today';
  return lead.nextFollowUpAt ? 'later' : 'none';
};

export function applyQuick(leads = [], quick = NO_QUICK, { tasks = [], now = Date.now() } = {}) {
  const price = PRICE_RANGES.find((r) => r.id === quick.price);
  if (!price && !quick.stage && !quick.result && !quick.follow) return leads;
  // one pass over the tasks, not one per client
  const open = quick.follow ? new Map() : null;
  if (open) for (const t of tasks) if (t && t.status !== 'done') open.set(String(t.leadId), [...(open.get(String(t.leadId)) || []), t]);
  return leads.filter((l) => {
    if (price) {
      const value = leadBudget(l);
      if (value < price.min || value > price.max) return false;
    }
    if (quick.stage && (l.status || 'new') !== quick.stage) return false;
    if (quick.result) {
      const last = outcomesOf(l).at(-1);
      const is = !last ? 'never' : last.id === 'no_answer' ? 'no_answer' : 'answered';
      if (is !== quick.result) return false;
    }
    return !quick.follow || followOf(l, open.get(String(l.id)) || [], now) === quick.follow;
  });
}

/** Sorting or filtering by money is only right over every client, not the newest page */
export const needsEveryLead = (sort, quick) => String(sort).startsWith('value_') || Boolean(quick?.price);
