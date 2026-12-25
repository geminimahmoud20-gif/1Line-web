// The database id of a visitor's request: the same request always gets the same id, so sending it again after a lost
// answer finds the first copy instead of making a second client. Used by the page and by api/lead.js.
// What was asked is part of it: a booking and the account opened right after it can share a moment and a phone.
export async function requestDocId(lead, subtle = globalThis.crypto?.subtle) {
  const id = String(lead?.id ?? '').trim();
  const digits = String(lead?.phone || lead?.whatsapp || '').replace(/\D/g, '').slice(-9);
  if (!id || id.length > 200 || !digits || !subtle) return '';
  const key = JSON.stringify([id, digits, lead.type || '', lead.source || '', lead.notes || '']);
  const hash = new Uint8Array(await subtle.digest('SHA-256', new TextEncoder().encode(key)));
  return [...hash.slice(0, 10)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
