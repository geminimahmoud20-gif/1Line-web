// =============================================================
//  «مهمة أوتوماتيك فشلت»: which jobs may say so, and the WhatsApp message the owner gets. Pure;
//  tests/unit/job-alert.test.mjs runs it. api/job-alert.js checks the caller and sends.
// =============================================================
export const AUDIENCE = '1line-job-alert';

/** Job id (its workflow file's name) → what it is, and what stops while it is down */
export const JOBS = {
  backup: { ar: 'النسخة الاحتياطية اليومية', effect: 'مفيش نسخة جديدة من بيانات العملاء النهارده.' },
  'followup-reminders': { ar: 'تذكيرات المتابعة على الموبايل', effect: 'الفريق مش بيوصله تذكير بالعملاء والمهام.' },
  'mention-pushes': { ar: 'إشعارات المنشن', effect: 'اللي بيتعمله منشن مش بيوصله إشعار.' },
  'reassign-unanswered': { ar: 'تحويل العملاء اللي محدش رد عليهم', effect: 'العميل المتأخر هيفضل مع نفس الشخص.' },
  'analytics-cleanup': { ar: 'تنظيف بيانات الزيارات القديمة', effect: 'مفيش تأثير على الشغل اليومي.' }
};

const RUN_URL = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/runs\/\d+$/;

/** { status: 200, text } or { status: 400 }. Only known words reach the message, never free text from the caller */
export function jobAlert(body) {
  const job = Object.hasOwn(JOBS, String(body?.job)) ? JOBS[body.job] : null;
  if (!job) return { status: 400 };
  return {
    status: 200,
    text: [
      `⚠️ مهمة أوتوماتيك فشلت: ${job.ar}`,
      job.effect,
      body.reason === 'quota'
        ? 'السبب: حصة قراءات قاعدة البيانات (Firebase) خلصت النهارده، وبتتجدد حوالي 10 الصبح.'
        : 'السبب: خطأ في المهمة نفسها ومحتاج مراجعة.',
      RUN_URL.test(String(body.url || '')) ? `التفاصيل: ${body.url}` : ''
    ].filter(Boolean).join('\n')
  };
}
