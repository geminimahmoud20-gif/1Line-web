// =============================================================
//  What every WhatsApp message to a client is built from: how they are greeted, who is writing,
//  and how long the file has been quiet. Shared by utils/buyerMessages and utils/ownerMessages.
// =============================================================

/** First name, keeping «عبد الرحمن» / «أبو أحمد» / «أم محمد» whole. '' when the file has no name */
export function calledName(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  return words.slice(0, /^(عبد|أبو|ابو|أم|ام)$/.test(words[0]) ? 2 : 1).join(' ');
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
  if (outcomes[outcomes.length - 1]?.id === 'no_answer') return 'no_answer';
  const last = Math.max(ms(lead.lastContactedAt), ms(lead.firstContactedAt), ms(lead.lastWhatsAppAt), ...outcomes.map((o) => ms(o?.at)));
  return last > 0 && now - last > QUIET_MS ? 'quiet' : '';
}
