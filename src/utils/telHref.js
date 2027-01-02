// The `tel:` link for a client's number. An Egyptian mobile is rebuilt with its country code, which also undoes a
// doubled «+20»; any other number is dialled as written. '' when there is nothing safe to dial (empty or masked).
import { formatWhatsAppPhone } from './matchingEngine.js';

export function telHref(phone) {
  const raw = String(phone || '').trim();
  if (!raw || raw.includes('*')) return '';
  const full = formatWhatsAppPhone(raw);
  if (/^201\d{9}$/.test(full)) return `tel:+${full}`;
  const digits = raw.replace(/[^0-9+]/g, '');
  return digits ? `tel:${digits}` : '';
}
