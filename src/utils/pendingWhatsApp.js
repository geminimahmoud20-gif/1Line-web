// WhatsApp chats opened from the board and not answered for yet. Opening a chat is not a contact, so the person is
// asked «بعتّ الرسالة؟» when they are back (components/crm/WhatsAppSentPrompt). Only the client's id and name and the
// task it would close, never the number. Pure apart from `storage` (injected in tests).
const KEY = 'oneline_pending_whatsapp';
const MAX_AGE = 45 * 60 * 1000;
const MAX = 5;
const defaultStorage = () => { try { return globalThis.localStorage; } catch { return null; } };

/** Chats opened in the last 45 minutes, oldest first: [{ id, name, at, task? }] */
export function readPendingWhatsApp(now = Date.now(), storage = defaultStorage()) {
  try {
    const v = JSON.parse(storage?.getItem(KEY) || '[]');
    return Array.isArray(v) ? v.filter((e) => e?.id && now - e.at >= 0 && now - e.at <= MAX_AGE) : [];
  } catch { return []; }
}

const write = (list, storage) => {
  try { if (list.length) storage?.setItem(KEY, JSON.stringify(list)); else storage?.removeItem(KEY); } catch { /* storage is optional */ }
};

export function markWhatsAppOpened(lead, task = null, now = Date.now(), storage = defaultStorage()) {
  if (!lead?.id) return;
  const id = String(lead.id);
  const entry = { id, name: String(lead.name || '').slice(0, 60), at: now, ...(task ? { task: { id: task.id, title: String(task.title || '').slice(0, 140) } } : {}) };
  write([...readPendingWhatsApp(now, storage).filter((e) => e.id !== id), entry].slice(-MAX), storage);
}

export function clearPendingWhatsApp(id, now = Date.now(), storage = defaultStorage()) {
  write(readPendingWhatsApp(now, storage).filter((e) => e.id !== String(id)), storage);
}
