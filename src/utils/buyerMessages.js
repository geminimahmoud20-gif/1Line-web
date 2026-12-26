// =============================================================
//  WhatsApp messages for a buyer client (someone looking to buy or rent a unit).
//  Symmetric to utils/ownerMessages.js: one richer list for the client file and the pipeline card,
//  with a default that follows the stage of the deal instead of three fixed, stage-blind messages.
//  Pure: tests/unit/buyer-messages.test.mjs
// =============================================================
import { parseMoney } from './crmLeadViews.js';

const budgetText = (lead) => {
  const n = parseMoney(lead?.budget) || parseMoney(lead?.details?.budget);
  return n > 0 ? ` بميزانية حوالي ${n.toLocaleString('en-US')} ج.م` : '';
};

/**
 * [{ id, title, msg }]. ctx: { areaName, propTypeName }.
 */
export function buyerMessages(lead = {}, { areaName = 'سوهاج', propTypeName = 'عقار' } = {}) {
  const name = lead.name || 'العميل الكريم';
  const hello = `أهلاً بك أستاذ ${name}`;
  return [
    {
      id: 'intro',
      title: 'ترحيب واستكشاف الاحتياج',
      msg: `${hello}، معك فريق 1Line Solutions للاستشارات العقارية بسوهاج. نتابع طلبك بخصوص ${propTypeName} في منطقة ${areaName}${budgetText(lead)}. هل يناسبك اتصال سريع لمناقشة أفضل الخيارات المتاحة حالياً؟`
    },
    {
      id: 'shortlist',
      title: 'عرض قائمة وحدات مطابقة',
      msg: `${hello}، جهّزنا لحضرتك قائمة وحدات مفحوصة قانونياً ومطابقة لطلبك في ${areaName}${budgetText(lead)}. حابب نبعتلك التفاصيل على واتساب ولا نرتب اتصال؟`
    },
    {
      id: 'viewing',
      title: 'دعوة لمعاينة ميدانية',
      msg: `أستاذ ${name} العزيز، يسعدنا ترتيب موعد معاينة ميدانية لوحدات ${propTypeName} في ${areaName} بصحبة مستشارك العقاري في الموعد الذي يناسبك.`
    },
    {
      id: 'financing',
      title: 'عروض وتسهيلات سداد',
      msg: `تحياتنا أستاذ ${name}، لدينا وحدات في ${areaName} يقبل أصحابها التفاوض على طريقة السداد. شروط السداد يتم الاتفاق عليها مع المالك كتابياً، وتقدر تستعرض التفاصيل معنا.`
    },
    {
      id: 'negotiate',
      title: 'متابعة بعد المعاينة',
      msg: `${hello}، بعد المعاينة حابين نعرف رأي حضرتك في الوحدة، وهل السعر والموقع ناسبوك؟ يسعدنا التفاوض مع المالك لصالحك للوصول لأفضل سعر وشروط سداد.`
    },
    {
      id: 'closing',
      title: 'استكمال إجراءات التعاقد',
      msg: `${hello}، بعد الاتفاق على الوحدة في ${areaName}، نحتاج استكمال بيانات التعاقد (المستندات والعربون) لتثبيت الحجز باسمك. هل يناسبك موعد لاستكمال الإجراءات؟`
    },
    {
      id: 'thanks',
      title: 'شكر بعد إتمام الصفقة',
      msg: `${hello}، تهانينا على إتمام صفقتك معنا! يشرّفنا خدمتك دايماً، ولو حد من معارفك محتاج عقار أو استشارة، إحنا في خدمتكم.`
    },
    {
      id: 'followup',
      title: 'متابعة بعد عدم الرد',
      msg: `${hello}، حاولنا التواصل معك بخصوص طلبك العقاري في ${areaName} ولم نحظَ بالرد. لو لسه حضرتك مهتم، تواصل معنا في أي وقت يناسبك وهنكمل معاك فوراً.`
    }
  ];
}

/** The message to open by default at this stage of the deal (lost/inactive/unknown fall back to a follow-up) */
export function buyerMessageFor(lead = {}, ctx = {}) {
  const status = lead.status || 'new';
  const id = ({ new: 'intro', contacted: 'shortlist', site_visit: 'viewing', negotiating: 'negotiate', closing: 'closing', closed: 'thanks' })[status] || 'followup';
  const all = buyerMessages(lead, ctx);
  return all.find((m) => m.id === id) || all[0];
}
