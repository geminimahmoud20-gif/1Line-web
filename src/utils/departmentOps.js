// «عجلة التسويق والتشغيل»: كل تقسيمة في التسويق (تصوير، محتوى، مونتاج، ميديا باينج، صفحات، سوشيال
// ميديا، براند) مربوطة بثلاث أرقام: قد إيه مطلوب منها فعلاً (الطلب)، قد إيه قادرة تنتج بالعدد
// والموظفين الموجودين (الكباسيتي)، وقد إيه مرصود لها (الميزانية) — عشان نقدر نقول بالظبط فين العجز،
// مش بس إن "التسويق محتاج حاجة". الطلب لتقسيمات التصوير/المحتوى/المونتاج بييجي أوتوماتيك من حالة
// المخزون الحقيقية (مفيش تتبع يدوي لازم)؛ الباقي (ميديا باينج، صفحات، سوشيال، براند) مفيهوش رقم
// مخزون طبيعي يقيسه، فبييجي من هدف شهري الفريق بيحدده بنفسه (department_ops/current).
import { photoCount } from './listingReview.js';

const LIVE_STATUSES = new Set(['published', 'under_negotiation']);
const isLive = (p) => LIVE_STATUSES.has(p?.status);

export const MARKETING_DEPARTMENTS = [
  { id: 'photography', label_ar: 'تصوير الوحدات', label_en: 'Property photography', demand: 'auto' },
  { id: 'content_creation', label_ar: 'صناعة المحتوى', label_en: 'Content creation', demand: 'auto' },
  { id: 'video_editing', label_ar: 'المونتاج والجولات الافتراضية', label_en: 'Video & virtual tours', demand: 'auto' },
  { id: 'media_buying', label_ar: 'ميديا باينج', label_en: 'Media buying', demand: 'manual' },
  { id: 'page_management', label_ar: 'إدارة الصفحات', label_en: 'Page management', demand: 'manual' },
  { id: 'social_media', label_ar: 'سوشيال ميديا', label_en: 'Social media', demand: 'manual' },
  { id: 'brand_management', label_ar: 'العلامة التجارية', label_en: 'Brand management', demand: 'manual' },
];

/** How many live listings still need this auto-tracked department's work right now. */
function autoDemand(deptId, liveProperties) {
  if (deptId === 'photography') return liveProperties.filter((p) => photoCount(p) === 0).length;
  if (deptId === 'content_creation') return liveProperties.filter((p) => !String(p?.description_ar || '').trim()).length;
  if (deptId === 'video_editing') return liveProperties.filter((p) => !p?.virtualTour).length;
  return 0;
}

/**
 * One row per marketing department: demand (units of work needed now), capacity (headcount ×
 * output per head), the gap between them (positive = short-staffed), and budget. `ops` is
 * department_ops/current's saved `departments` map (`{ [deptId]: { headcount, capacityPerHead,
 * monthlyTarget, monthlyBudget } }`) — may be partial or empty before anyone configures it.
 */
export function departmentGaps(ops = {}, properties = []) {
  const live = properties.filter(isLive);
  return MARKETING_DEPARTMENTS.map((dept) => {
    const cfg = ops[dept.id] || {};
    const headcount = Number(cfg.headcount) || 0;
    const capacityPerHead = Number(cfg.capacityPerHead) || 0;
    const capacity = headcount * capacityPerHead;
    const demand = dept.demand === 'auto' ? autoDemand(dept.id, live) : (Number(cfg.monthlyTarget) || 0);
    const monthlyBudget = Number(cfg.monthlyBudget) || 0;
    return {
      ...dept,
      headcount,
      capacityPerHead,
      capacity,
      demand,
      gap: demand - capacity,
      monthlyBudget,
      configured: Boolean(cfg.headcount || cfg.monthlyBudget || cfg.monthlyTarget),
    };
  });
}

/** Total extra headcount the company is short across every department (0 when nobody is behind). */
export function totalHeadcountShortfall(rows = []) {
  return rows.reduce((sum, r) => (r.gap > 0 && r.capacityPerHead > 0 ? sum + Math.ceil(r.gap / r.capacityPerHead) : sum), 0);
}

/** Configured monthly budget across every department vs the company's actual ad spend this month. */
export function budgetVsSpend(rows = [], spend = {}) {
  const planned = rows.reduce((sum, r) => sum + r.monthlyBudget, 0);
  const actual = (Number(spend?.meta) || 0) + (Number(spend?.other) || 0);
  return { planned, actual, over: planned > 0 && actual > planned };
}
