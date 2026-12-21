// «عجلة التسويق والتشغيل»: كل تقسيمة في التسويق (تصوير، محتوى، مونتاج، ميديا باينج، صفحات، سوشيال
// ميديا، براند) مربوطة بثلاث أرقام: قد إيه مطلوب منها فعلاً (الطلب)، قد إيه قادرة تنتج بالعدد
// والموظفين الموجودين (الكباسيتي)، وقد إيه مرصود لها (الميزانية) — عشان نقدر نقول بالظبط فين العجز،
// مش بس إن "التسويق محتاج حاجة".
//
// أوتوماتيك، من غير إدخال يدوي:
//  - الطلب لتقسيمات التصوير/المحتوى/المونتاج: من حالة المخزون الحقيقية.
//  - العدد (headcount): بيتحسب من عدد الموظفين المعيّنين فعلاً على القسم ده (memberUids) — مش رقم
//    بيتكتب، ده بينتج من "مين شغال في القسم ده" الحقيقي.
//  - طاقة الفرد (capacityPerHead): قيمة افتراضية معقولة لكل قسم (DEFAULT_CAPACITY_PER_HEAD)، قابلة
//    للتعديل لو حد عايز يدقّقها، لكن مش شرط تتكتب.
// يدوي لسه (مفيهوش رقم طبيعي يقيسه): الهدف الشهري لتقسيمات (ميديا باينج، صفحات، سوشيال، براند)،
// والميزانية الشهرية لكل قسم.
import { photoCount } from './listingReview.js';

const LIVE_STATUSES = new Set(['published', 'under_negotiation']);
const isLive = (p) => LIVE_STATUSES.has(p?.status);

// The real order work actually happens in, once a unit exists: it gets photographed, then written
// up, then filmed/toured, then published on its own page, then promoted (media buying), then
// carried on social, with brand management as the standing umbrella over all of it. The pipeline
// map numbers and connects these steps in exactly this order — confirmed with the team, not
// guessed — so the board reads as a real sequence, not a flat set of equal, unordered cards.
export const MARKETING_DEPARTMENTS = [
  { id: 'photography', label_ar: 'تصوير الوحدات', label_en: 'Property photography', demand: 'auto' },
  { id: 'content_creation', label_ar: 'صناعة المحتوى', label_en: 'Content creation', demand: 'auto' },
  { id: 'video_editing', label_ar: 'المونتاج والجولات الافتراضية', label_en: 'Video & virtual tours', demand: 'auto' },
  { id: 'page_management', label_ar: 'إدارة الصفحات', label_en: 'Page management', demand: 'manual' },
  { id: 'media_buying', label_ar: 'ميديا باينج', label_en: 'Media buying', demand: 'manual' },
  { id: 'social_media', label_ar: 'سوشيال ميديا', label_en: 'Social media', demand: 'manual' },
  { id: 'brand_management', label_ar: 'العلامة التجارية', label_en: 'Brand management', demand: 'manual' },
];

/** Units one person can produce a month, when nobody has overridden it — a starting assumption, not a measurement. */
export const DEFAULT_CAPACITY_PER_HEAD = {
  photography: 15,
  content_creation: 25,
  video_editing: 8,
  media_buying: 8,
  page_management: 10,
  social_media: 20,
  brand_management: 5,
};

// A bound on each manual field, not a validation of truth: nothing here can confirm a typed-in
// target or budget is realistic, but it stops a stray extra zero (2,000 vs 20,000) from quietly
// skewing every gap and budget comparison that reads it — enforced here, not only in the editor
// UI, so it holds for any value however it was written (console, a script, an older client).
export const FIELD_MAX = { capacityPerHead: 500, monthlyTarget: 10000, monthlyBudget: 5000000 };
const bounded = (v, max) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0; };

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
 * department_ops/current's saved `departments` map (`{ [deptId]: { memberUids, capacityPerHead,
 * monthlyTarget, monthlyBudget } }`) — may be partial or empty before anyone configures it.
 * headcount is never typed in: it is the length of `memberUids`, the team members actually
 * assigned to that department.
 */
export function departmentGaps(ops = {}, properties = []) {
  const live = properties.filter(isLive);
  return MARKETING_DEPARTMENTS.map((dept) => {
    const cfg = ops[dept.id] || {};
    const memberUids = Array.isArray(cfg.memberUids) ? [...new Set(cfg.memberUids.filter(Boolean))] : [];
    const headcount = memberUids.length;
    const capacityPerHead = bounded(cfg.capacityPerHead, FIELD_MAX.capacityPerHead) || DEFAULT_CAPACITY_PER_HEAD[dept.id] || 0;
    const capacity = headcount * capacityPerHead;
    const demand = dept.demand === 'auto' ? autoDemand(dept.id, live) : bounded(cfg.monthlyTarget, FIELD_MAX.monthlyTarget);
    const monthlyBudget = bounded(cfg.monthlyBudget, FIELD_MAX.monthlyBudget);
    return {
      ...dept,
      memberUids,
      headcount,
      capacityPerHead,
      capacityIsDefault: !Number(cfg.capacityPerHead),
      capacity,
      demand,
      gap: demand - capacity,
      monthlyBudget,
      configured: Boolean(memberUids.length || cfg.monthlyBudget || cfg.monthlyTarget),
    };
  });
}

/** Total extra headcount the company is short across every department (0 when nobody is behind). */
export function totalHeadcountShortfall(rows = []) {
  return rows.reduce((sum, r) => (r.gap > 0 && r.capacityPerHead > 0 ? sum + Math.ceil(r.gap / r.capacityPerHead) : sum), 0);
}

/**
 * Media buying is the only department whose budget has a real counterpart in the system: actual ad
 * spend (campaign_spend). The rest (photography, content, pages, social, brand...) are payroll/time
 * costs we don't track anywhere, so comparing their "budget" against ad spend would be comparing two
 * unrelated numbers — this deliberately only ever looks at media buying.
 */
export function budgetVsSpend(rows = [], spend = {}, now = Date.now()) {
  const mediaBuying = rows.find((r) => r.id === 'media_buying');
  const planned = mediaBuying?.monthlyBudget || 0;
  const d = new Date(now);
  const curMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const entry = spend && ('meta' in spend || 'other' in spend) ? spend : (spend?.[curMonth] || {});
  const actual = (Number(entry?.meta) || 0) + (Number(entry?.other) || 0);
  return { planned, actual, over: planned > 0 && actual > planned };
}

/**
 * A person counted as full-time capacity in two departments at once is counted twice — one person
 * can't produce a full month's output in each. Returns each member assigned to 2+ departments, so
 * the overlap can be flagged instead of silently inflating total capacity. `members` is the CRM team
 * list ({ uid, name }); `rows` is departmentGaps()'s output.
 */
export function sharedMemberConflicts(rows = [], members = []) {
  const nameOf = (uid) => members.find((m) => m.uid === uid)?.name || uid;
  const byMember = new Map();
  for (const r of rows) {
    for (const uid of r.memberUids) {
      if (!byMember.has(uid)) byMember.set(uid, []);
      byMember.get(uid).push(r);
    }
  }
  return [...byMember.entries()]
    .filter(([, depts]) => depts.length > 1)
    .map(([uid, depts]) => ({ uid, name: nameOf(uid), departments: depts }));
}
