// =============================================================
//  WhatsApp messages for a buyer client (someone looking to buy or rent a unit).
//  Symmetric to utils/ownerMessages.js: one richer list for the client file and the pipeline card,
//  with a default that follows what this client did (signed up only, asked to talk, asked about a unit,
//  went quiet…) and the stage of the deal. Nothing here promises a price, a date or a unit we may not have.
//  Pure: tests/unit/buyer-messages.test.mjs
// =============================================================
import { parseMoney, isAccountLead, WANTED_CONTACT } from './crmLeadViews.js';
import { helloTo, fromUs, silenceOf } from './messageContext.js';

const budgetText = (lead) => {
  const n = parseMoney(lead?.budget) || parseMoney(lead?.details?.budget);
  return n > 0 ? ` بميزانية حوالي ${n.toLocaleString('en-US')} ج.م` : '';
};

/**
 * [{ id, title, msg }]. ctx: { areaName, propTypeName, agentName }.
 * A sign-up with no request gets only the messages that fit someone who has asked for nothing yet.
 */
export function buyerMessages(lead = {}, { areaName = 'سوهاج', propTypeName = 'عقار', agentName = '' } = {}) {
  const hello = helloTo(lead);
  const us = fromUs(agentName);
  const unit = String(lead.propertyTitle || '').trim();
  const about = /عن «([^»]+)»/.exec(String(lead.notes || ''))?.[1] || unit;
  const all = [
    {
      id: 'welcome',
      title: 'ترحيب بحساب جديد',
      msg: `${hello} 🌿 نورت 1Line.\n${us}، وحبينا نرحب بحضرتك بعد ما فتحت حسابك على موقعنا.\nلو بتدور على شقة أو أرض أو محل، ابعتلنا المنطقة والميزانية التقريبية بس، وإحنا نرشحلك المناسب من غير لف.\nولو لسه بتتفرج، خد راحتك خالص، وإحنا موجودين وقت ما تحتاج.`
    },
    {
      id: 'wish',
      title: 'سجّل علشان يكلمنا',
      msg: `${hello}، ${us}.\nوصلني إن حضرتك حبيت تكلمنا${about ? ` بخصوص «${about}»` : ''}، وإحنا تحت أمرك.\nتحب نبعتلك التفاصيل هنا على واتساب، ولا نكلمك في وقت يناسبك؟`
    },
    {
      id: 'discover',
      title: 'نعرف محتاج إيه',
      msg: `${hello}، علشان ما نبعتش لحضرتك حاجات مش مناسبة، محتاجين نعرف ٣ حاجات بس:\n١) شقة ولا أرض ولا محل؟\n٢) أنهي منطقة؟\n٣) الميزانية التقريبية كام؟\nرد بسطر واحد وإحنا نرشحلك على أساسه.`
    },
    {
      id: 'unit',
      title: 'سأل عن وحدة معينة',
      msg: `${hello}، ${us}.\nبخصوص ${unit ? `«${unit}»` : `الوحدة اللي سألت عنها`}: نقدر نبعتلك السعر وطريقة السداد وصور أكتر، ونرتب معاينة على الطبيعة لو حابب.\nتحب نبدأ بإيه؟`
    },
    {
      id: 'intro',
      title: 'ترحيب بطلب جديد',
      msg: `${hello}، ${us}.\nطلبك وصلنا: ${propTypeName} في ${areaName}${budgetText(lead)}.\n${lead.type === 'investor'
        ? 'علشان نرشحلك الأنسب: الأهم عند حضرتك عائد إيجار شهري ولا زيادة سعر على المدى؟ وناوي على المبلغ لمدة قد إيه؟'
        : 'علشان نرشحلك الأنسب: الشرا للسكن ولا للاستثمار؟ ومحتاج تستلم إمتى؟'}`
    },
    {
      id: 'shortlist',
      title: 'ترشيحات مناسبة',
      msg: `${hello}، راجعنا طلبك (${propTypeName} في ${areaName}${budgetText(lead)}) وعندنا ترشيحات حابين نعرضها على حضرتك.\nنبعتهالك هنا على واتساب ولا نشرحها في مكالمة ٥ دقايق؟`
    },
    {
      id: 'confirm',
      title: 'تأكيد المعاينة',
      msg: `${hello}، ${us}.\nبخصوص المعاينة اللي طلبتها${unit ? ` لـ«${unit}»` : ` في ${areaName}`}: محتاجين نأكد اليوم والساعة المناسبين ليك، ونبعتلك اللوكيشن. يناسبك إمتى؟`
    },
    {
      id: 'reschedule',
      title: 'اقتراح ميعاد تاني للمعاينة',
      msg: `${hello}، لو ميعاد المعاينة مش مناسب ولا يهمك. تحب نخليها بكرة ولا آخر الأسبوع، الصبح ولا بعد العصر؟`
    },
    {
      id: 'viewing',
      title: 'دعوة لمعاينة',
      msg: `${hello}، الصور لوحدها ما بتكفيش، والمعاينة على الطبيعة بتفرق جداً.\nيناسب حضرتك نعاين ${propTypeName} في ${areaName} آخر الأسبوع ده، الصبح ولا بعد العصر؟`
    },
    {
      id: 'negotiate',
      title: 'متابعة بعد المعاينة',
      msg: `${hello}، يا رب المعاينة تكون عجبتك.\nقولنا بصراحة: إيه أكتر حاجة شدتك، وإيه اللي مقلقك؟ ولو السعر أو السداد محتاج كلام، إحنا نتكلم مع المالك بالنيابة عنك.`
    },
    {
      id: 'financing',
      title: 'طريقة السداد',
      msg: `${hello}، لو طريقة السداد هي اللي موقفة القرار، قولنا المقدم المناسب ليك والقسط اللي يريحك، وإحنا نشوف مين من أصحاب الوحدات في ${areaName} يقبل بيه. وأي اتفاق بيتكتب في العقد.`
    },
    {
      id: 'closing',
      title: 'خطوات التعاقد',
      msg: `${hello}، مبروك الاختيار مقدماً.\nعلشان نثبت الاتفاق محتاجين نراجع الأوراق ونحدد ميعاد التوقيع. يناسب حضرتك إمتى؟ ونجهز لك قايمة المطلوب.`
    },
    {
      id: 'thanks',
      title: 'شكر بعد الصفقة',
      msg: `${hello}، ألف مبروك، وشكراً على ثقتك في 1Line.\nلو احتجت أي حاجة بعد الاستلام إحنا موجودين. ولو حد من معارفك بيدور على عقار، يشرفنا نخدمه بنفس الاهتمام.`
    },
    {
      id: 'followup',
      title: 'ما ردّش',
      msg: `${hello}، حاولنا نوصل لحضرتك ومحصلش نصيب، وما حبيناش نزعجك بمكالمات كتير.\nلو لسه مهتم، ابعتلنا «أيوه» بس، أو قولنا الوقت اللي يناسبك ونكلمك فيه.`
    },
    {
      id: 'checkin',
      title: 'سكت من فترة',
      // Someone with no request is not told we will «update» one
      msg: isAccountLead(lead)
        ? `${hello}، بنطمن على حضرتك 🌿\nلو بتفكر في شقة أو أرض أو محل، قولنا المنطقة والميزانية التقريبية وإحنا نرشحلك المناسب. ولو مش دلوقتي، مفيش أي مشكلة.`
        : `${hello}، بنطمن على حضرتك 🌿\nلسه بتدور على ${propTypeName} في ${areaName}، ولا الخطة اتغيرت؟ لو الميزانية أو المنطقة اختلفت قولنا، ونحدث طلبك ونرشحلك على الجديد.`
    },
    {
      id: 'reengage',
      title: 'إحياء عميل قديم',
      msg: `${hello}، ${us}.\nفات وقت على آخر كلام بينا، والمعروض بيتغير. لو لسه فكرة الشرا عندك، ابعتلنا ميزانيتك الحالية ونشوفلك إيه المتاح دلوقتي، من غير أي التزام.`
    }
  ];
  if (!isAccountLead(lead)) {
    return all.filter((m) => !['welcome', 'wish', 'discover'].includes(m.id) && (m.id !== 'unit' || unit)
      && (!['confirm', 'reschedule'].includes(m.id) || askedViewing(lead)));
  }
  return all.filter((m) => ['welcome', 'wish', 'discover', 'followup', 'checkin'].includes(m.id));
}

const askedViewing = (lead) => ['viewing_request', 'visit'].includes(lead.type) || Boolean(lead.details?.visitDate || lead.viewingPropertyId);
const cairoDay = (now) => new Date(now).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });

/** Which message fits this client now */
export function buyerScenario(lead = {}, now = Date.now()) {
  const status = lead.status || 'new';
  if (status === 'closed') return 'thanks';
  const silence = silenceOf(lead, now);
  if (status === 'lost' || status === 'inactive') return isAccountLead(lead) ? 'checkin' : 'reengage';
  if (silence === 'no_answer') return 'followup';
  if (status === 'closing') return 'closing';
  if (status === 'negotiating') return 'negotiate';
  if (silence === 'quiet') return 'checkin';
  if (isAccountLead(lead)) {
    if (lead.firstContactedAt || lead.lastContactedAt || status !== 'new') return 'discover';
    return WANTED_CONTACT.test(String(lead.notes || '')) || Number(lead.requestCount) > 1 || lead.lastWhatsAppAt ? 'wish' : 'welcome';
  }
  // A viewing still ahead is confirmed before anything else
  const visit = String(lead.siteVisit?.visitDate || lead.details?.visitDate || '');
  if ((status === 'new' || status === 'contacted') && askedViewing(lead) && (!visit || visit >= cairoDay(now))) return 'confirm';
  if (status === 'site_visit') return 'viewing';
  if (status === 'contacted') return 'shortlist';
  if (status === 'new') return String(lead.propertyTitle || '').trim() ? 'unit' : 'intro';
  return 'followup';
}

export function buyerMessageFor(lead = {}, ctx = {}, now = Date.now()) {
  const all = buyerMessages(lead, ctx);
  return all.find((m) => m.id === buyerScenario(lead, now)) || all[0];
}
