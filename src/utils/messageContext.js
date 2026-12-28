// =============================================================
//  What every WhatsApp message to a client is built from: how they are greeted, who is writing,
//  and how long the file has been quiet. Shared by utils/buyerMessages and utils/ownerMessages.
// =============================================================

// Words that only mean something with the one after them: «عبد الرحمن», «أم محمد», «د. محمود», «الحاج علي»
const WITH_NEXT = /^(عبد|أبو|ابو|أم|ام|(د|م|أ|ا)[./]?|دكتور|الدكتور|دكتورة|الدكتورة|مهندس|المهندس|استاذ|أستاذ|الأستاذ|الاستاذ|مدام|الحاج|حاج|الحاجة|حاجة|الحجة|الشيخ|شيخ|المستشار|مستشار|كابتن)$/;
// What the system writes when nobody gave a name («عميل واتساب»)
const NOT_A_NAME = /^(عميل|زائر|وسيط عقاري|صاحب عقار|بدون اسم)/;

/** What to call them: the first name, with a title or «عبد/أبو/أم» kept whole. '' when the file has no real name */
export function calledName(name) {
  const text = String(name || '').trim();
  if (!text || NOT_A_NAME.test(text)) return '';
  const words = text.split(/\s+/);
  let n = 1;
  while (n < words.length && WITH_NEXT.test(words[n - 1])) n += 1;
  return words.slice(0, n).join(' ');
}

export const helloTo = (lead) => {
  const name = calledName(lead?.name);
  return name ? `أهلاً بحضرتك يا ${name}` : 'أهلاً بحضرتك';
};

/** «أنا سارة من فريق 1Line». A login name taken from an e-mail is never sent to a client */
export const fromUs = (agentName) => (/[\u0621-\u064A]/.test(String(agentName || ''))
  ? `أنا ${String(agentName).trim()} من فريق 1Line العقاري في سوهاج`
  : 'معاك فريق 1Line العقاري في سوهاج');

const QUIET_MS = 7 * 86_400_000;
const ms = (v) => (typeof v?.toMillis === 'function' ? v.toMillis() : typeof v?.seconds === 'number' ? v.seconds * 1000 : Date.parse(v) || 0);

/** 'no_answer' | 'quiet' (nothing for a week after we last reached out) | '' */
export function silenceOf(lead = {}, now = Date.now()) {
  const outcomes = Array.isArray(lead.outcomes) ? lead.outcomes : [];
  const lastOutcome = outcomes[outcomes.length - 1];
  // They wrote to us after the call they missed: they are not silent
  if (lastOutcome?.id === 'no_answer' && !(ms(lead.lastWhatsAppAt) > ms(lastOutcome.at))) return 'no_answer';
  const last = Math.max(ms(lead.lastContactedAt), ms(lead.firstContactedAt), ms(lead.lastWhatsAppAt), ...outcomes.map((o) => ms(o?.at)));
  return last > 0 && now - last > QUIET_MS ? 'quiet' : '';
}
