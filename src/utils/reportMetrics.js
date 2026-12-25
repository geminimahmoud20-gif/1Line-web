// =============================================================
//  How each headline number of the reports is named, explained and drawn, in one place: the label, the one line behind
//  its «i» (docs/REPORT-METRICS.md in short) and which clients it opens. Pure: tests/unit/side-report.test.mjs
// =============================================================
import { shareText, MIN_RATE_SAMPLE } from './replyStats.js';
import { OFFICE_DAY_MS } from './officeTime.js';

const num = (n) => Number(n || 0).toLocaleString('en-US');

export const REPORT_METRICS = {
  newLeads: { ar: 'عملاء جدد', en: 'New clients', tone: 'info', list: 'newLeads', info_ar: 'كل عميل وصل في الفترة دي، من غير المؤرشفين.', info_en: 'Every client who arrived in the period, archived ones left out.' },
  inTimePct: { ar: 'الرد في الميعاد', en: 'Replied in time', list: 'late', share: ['inTime', 'judged'], list_ar: 'اتأخر الرد عليهم أو لسه مستنيين', list_en: 'Replied late or still waiting', info_ar: 'اللي اتردّ عليهم خلال المهلة (15 دقيقة لعميل الإعلان، ساعتين للباقي، من مواعيد العمل بس) من كل عملاء الفترة اللي ينفع نحكم عليهم. الضغط على الرقم بيفتح المتأخرين.', info_en: 'Clients answered within the limit (15 minutes for ad clients, 2 hours for the rest, office hours only) out of those we can judge. The number opens the late ones.' },
  viewings: { ar: 'وصلوا لمعاينة', en: 'Reached a viewing', tone: 'accent', list: 'viewings', info_ar: 'عملاء دخلوا مرحلة المعاينة لأول مرة في الفترة، حتى لو وصلوا قبلها.', info_en: 'Clients who first reached a viewing in the period, even if they arrived before it.' },
  closed: { ar: 'صفقات اتقفلت', en: 'Deals closed', tone: 'success', list: 'closed', info_ar: 'عملاء اتقفلوا في الفترة ولسه مقفولين، مهما كان وقت وصولهم.', info_en: 'Clients closed in the period and still closed, whenever they arrived.' },
  conversionPct: { ar: 'نسبة التحويل', en: 'Conversion', tone: 'primary', list: 'converted', share: ['converted', 'newLeads'], list_ar: 'عملاء الفترة اللي اتقفلوا', list_en: 'Clients of the period who closed', info_ar: 'من العملاء اللي وصلوا في الفترة، كام واحد اتقفل لحد دلوقتي.', info_en: 'Of the clients who arrived in the period, how many have closed by now.' },
  commission: { ar: 'العمولة', en: 'Commission', tone: 'accent', list: 'closed', money: true, list_ar: 'الصفقات اللي جابت العمولة', list_en: 'The deals behind the commission', info_ar: 'إجمالي عمولة الصفقات اللي اتقفلت في الفترة.', info_en: 'Total commission of the deals closed in the period.' },
  replied: { ar: 'اتردّ عليهم', en: 'Answered', tone: 'info', list: 'replied', info_ar: 'عملاء الفترة اللي وقت أول رد عليهم متسجّل، في الميعاد أو متأخر.', info_en: 'Clients of the period with a recorded first reply, in time or late.' },
  medianReplyMs: { ar: 'وقت الرد (الوسيط)', en: 'Reply time (median)', tone: 'neutral', list: 'replied', time: true, lowerBetter: true, info_ar: 'نص العملاء اتردّ عليهم أسرع من كده والنص التاني أبطأ. بيتحسب من مواعيد العمل بس: الليل والجمعة والإجازات مش داخلين.', info_en: 'Half of the clients were answered faster than this, half slower. Office hours only: nights, Fridays and holidays are left out.' },
  lost: { ar: 'عملاء خسرناهم', en: 'Clients lost', tone: 'danger', list: 'lost', lowerBetter: true, info_ar: 'عملاء اتسجّلت خسارتهم في الفترة ولسه مخسورين.', info_en: 'Clients marked lost in the period and still lost.' },
  tasksDone: { ar: 'مهام خلصت', en: 'Tasks done', tone: 'neutral', list: 'tasksDone', info_ar: 'مهام مربوطة بعملاء وخلصت في الفترة.', info_en: 'Client tasks finished in the period.' }
};

/** Office time (utils/officeTime). 90000 → { value: 2, unit: 'د' }: minutes, then hours, then working days */
export function durationParts(ms, isAr = true) {
  if (!ms) return { value: null, unit: '', digits: 0 };
  const m = Math.max(1, Math.round(ms / 60000));
  if (m < 60) return { value: m, unit: isAr ? 'د' : 'min', digits: 0 };
  const h = Math.round(m / 6) / 10;
  if (h < 48) return { value: h, unit: isAr ? 'س' : 'h', digits: Number.isInteger(h) ? 0 : 1 };
  return { value: Math.round(ms / OFFICE_DAY_MS), unit: isAr ? 'يوم عمل' : 'working days', digits: 0 };
}
export const durationText = (ms, isAr = true) => {
  const d = durationParts(ms, isAr);
  return d.value === null ? '—' : `${d.value} ${d.unit}`;
};

/** 120450 → { value: 120.5, unit: 'ألف ج.م' }, so it fits a tile; `exact` is false when it was rounded */
export function moneyParts(v, isAr = true) {
  const n = Number(v) || 0;
  const [by, unit] = n >= 1e6 ? [1e6, isAr ? 'مليون ج.م' : 'M EGP'] : n >= 1e3 ? [1e3, isAr ? 'ألف ج.م' : 'K EGP'] : [1, isAr ? 'ج.م' : 'EGP'];
  const places = by === 1e6 ? 100 : 10;
  const value = by === 1 ? n : Math.round((n / by) * places) / places;
  const digits = String(value).split('.')[1]?.length || 0;
  return { value, unit, digits, exact: value * by === n };
}

/**
 * The props of one KpiTile. m is compareMetrics' output; hasPrev says whether there is a comparison at all.
 * A percentage of nobody is not 0%: no value and no change either.
 */
export function metricTile(id, m, { isAr = true, hasPrev = true } = {}) {
  const def = REPORT_METRICS[id];
  const v = m[id];
  const was = (text) => (isAr ? `كان ${text}` : `was ${text}`);
  const base = { label: isAr ? def.ar : def.en, info: isAr ? def.info_ar : def.info_en, tone: def.tone, invertDelta: Boolean(def.lowerBetter) };
  if (def.share) {
    const [part, whole] = def.share.map((k) => m[k]);
    const judged = whole.cur > 0;
    const tone = id !== 'inTimePct' ? def.tone : whole.cur < MIN_RATE_SAMPLE ? 'neutral' : v.cur >= 80 ? 'success' : v.cur >= 60 ? 'warning' : 'danger';
    return {
      ...base, tone, value: judged ? v.cur : null, unit: '%', emptyText: isAr ? 'مفيش حد يتحسب' : 'Nobody to judge',
      delta: hasPrev && judged && whole.prev ? v.cur - v.prev : undefined, deltaLabel: isAr ? 'نقطة' : 'pts', hint: shareText(part.cur, whole.cur, isAr)
    };
  }
  const delta = hasPrev && v.change !== null ? v.change : undefined;
  if (def.time) {
    const d = durationParts(v.cur, isAr);
    return { ...base, ...d, emptyText: '—', delta: v.cur ? delta : undefined, deltaLabel: '%', hint: hasPrev && v.prev ? was(durationText(v.prev, isAr)) : undefined };
  }
  if (def.money) {
    const { exact, ...d } = moneyParts(v.cur, isAr);
    const hint = [!exact && num(v.cur), hasPrev && was(num(v.prev))].filter(Boolean).join(' · ');
    return { ...base, ...d, value: v.cur > 0 ? d.value : null, emptyText: isAr ? 'لسه مفيش' : 'None yet', delta, deltaLabel: '%', hint: hint || undefined };
  }
  return { ...base, value: v.cur, delta, deltaLabel: '%', hint: hasPrev ? was(num(v.prev)) : undefined };
}

/** The list a number opens, with the title of that list */
export const metricList = (id, isAr = true) => {
  const def = REPORT_METRICS[id];
  return { id: def.list, title: isAr ? def.list_ar || def.ar : def.list_en || def.en };
};
