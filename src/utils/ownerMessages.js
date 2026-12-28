// =============================================================
//  WhatsApp messages for an owner who offers a property (a seller, or a broker offering a unit).
//  One list for the client file and the pipeline card; the default one follows the stage.
//  Pure: tests/unit/owner-messages.test.mjs
// =============================================================
import { sellerRoleOf } from './sellerRole.js';
import { helloTo, fromUs, silenceOf } from './messageContext.js';

const sizeText = (lead) => {
  const n = Number(lead?.details?.size);
  return n > 0 ? ` بمساحة ${n} م²` : '';
};

/**
 * [{ id, title, msg }]. ctx: { areaName, propTypeName, agentName }.
 * The wording stays neutral between an owner and a broker («وحدتكم»), and never promises a price or a date.
 */
export function ownerMessages(lead = {}, { areaName = 'سوهاج', propTypeName = 'عقار', agentName = '' } = {}) {
  const broker = sellerRoleOf(lead) === 'broker';
  const unit = broker ? 'الوحدة اللي حضرتك بتعرضها' : 'عقاركم';
  const hello = helloTo(lead);
  return [
    {
      id: 'intro',
      title: 'ترحيب أول تواصل',
      msg: `${hello} 🌿 ${fromUs(agentName)}.\nوصلنا عرض حضرتك: ${propTypeName} في ${areaName}${sizeText(lead)}، وشكراً على ثقتك.\nعلشان نبدأ صح محتاجين نتأكد من السعر المطلوب وبيانات ${unit}. يناسبك مكالمة سريعة إمتى؟`
    },
    {
      id: 'valuation',
      title: 'تحديد موعد معاينة وتقييم',
      msg: `${hello}، علشان نعرض ${unit} في ${areaName}${sizeText(lead)} صح، محتاجين نعاينها ونصورها ونقيّمها على الطبيعة.\nيناسب حضرتك نيجي إمتى؟`
    },
    {
      id: 'exclusive',
      title: 'عرض عقد البيع الحصري',
      msg: `${hello}، بعد المعاينة نقترح إن تسويق ${unit} يبقى حصري معانا، علشان نشتغل عليها بتركيز ونعرضها على المشترين المسجلين عندنا.\nالأتعاب والشروط بتتكتب واضحة قبل التعاقد. نرتب ميعاد نتكلم فيها؟`
    },
    {
      id: 'price',
      title: 'مراجعة السعر المطلوب',
      msg: `${hello}، حابين نراجع مع حضرتك السعر المطلوب لـ${unit} في ${areaName}، علشان السعر المناسب هو اللي بيجيب مشتري جاد أسرع.\nيناسبك نتكلم إمتى؟`
    },
    {
      id: 'buyers',
      title: 'إبلاغ بمشترين مهتمين',
      msg: `${hello}، عندنا مشترين مسجلين بيدوروا على ${propTypeName} في ${areaName}، وممكن تناسبهم ${unit}.\nمحتاجين بس نأكد التفاصيل والسعر قبل ما نعرضها. السعر زي ما هو؟`
    },
    {
      id: 'docs',
      title: 'طلب مستندات وصور',
      msg: `${hello}، علشان نكمل ملف ${unit}، محتاجين صور واضحة ليها ومستندات الملكية.\nتقدر تبعتهم هنا على واتساب، ولو في أي ورقة مش جاهزة قولنا ونساعدك.`
    },
    {
      id: 'followup',
      title: 'ما ردّش',
      msg: `${hello}، حاولنا نوصل لحضرتك بخصوص ${unit} ومحصلش نصيب.\nقولنا الوقت اللي يناسبك ونكلمك فيه، أو ابعتلنا هنا السعر والصور لو أسهل.`
    },
    {
      id: 'checkin',
      title: 'سكت من فترة',
      msg: `${hello}، بنطمن على حضرتك 🌿\nلسه ${unit} في ${areaName} متاحة للبيع؟ لو السعر أو أي تفصيلة اتغيرت قولنا، علشان نعرضها على المشترين بالمعلومة الصح.`
    },
    {
      id: 'thanks',
      title: 'شكر بعد البيع',
      msg: `${hello}، ألف مبروك، وشكراً على ثقتك في 1Line.\nلو عندك عقار تاني أو حد من معارفك محتاج يبيع أو يشتري، يشرفنا نخدمه بنفس الاهتمام.`
    },
    {
      id: 'decline',
      title: 'اعتذار مهذب عن الوحدة',
      msg: `${hello}، شكراً جداً على ثقتك في 1Line.\nبعد ما راجعنا ${unit} شايفين إننا مش هنقدر نسوقها بالشكل اللي يرضيك دلوقتي. ولو في أي عقار تاني، يشرفنا نخدمك.`
    }
  ];
}

/** The message to open by default: silence first, then the stage of the sale */
export function ownerMessageFor(lead = {}, ctx = {}, now = Date.now()) {
  const status = lead.status || 'new';
  const silence = silenceOf(lead, now);
  const stage = ({ new: 'intro', contacted: 'valuation', site_visit: 'exclusive', negotiating: 'buyers', closing: 'docs', closed: 'thanks' })[status] || 'checkin';
  const quiet = status === 'closed' ? '' : silence === 'no_answer' ? 'followup' : silence === 'quiet' ? 'checkin' : '';
  const all = ownerMessages(lead, ctx);
  return all.find((m) => m.id === (quiet || stage)) || all[0];
}
