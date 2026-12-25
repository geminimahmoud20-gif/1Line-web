// =============================================================
//  Pure logic for api/whatsapp-webhook.js: messages customers send to the company WhatsApp number
//  arrive from Meta's WhatsApp Cloud API and become clients in the CRM by themselves, with the
//  real sender number. A message carrying a site reference («رقم المرجع: W-7K3Q», added by
//  src/utils/contactIntent.js) links the client to the page or unit the visitor tapped from.
//
//  A sender we already have (same phone) gets the message in their own file, whichever way they first came.
//  Anyone else becomes a new client, leads/wa-<number> (phone in lead_contacts like every other lead).
//  Each message is one document, leads/<client>/wa_messages/<id made from Meta's message id>, written together
//  with the client: Meta sends the same event again when it is unsure, and the second time changes nothing.
//  Tests: tests/unit/whatsapp-inbound.test.mjs
// =============================================================
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { looksLikeJokeWhatsAppName } from '../src/utils/contactValidation.js';

export const MAX_BODY_BYTES = 256 * 1024;
const REF_RE = /W-[2-9A-HJ-NP-Z]{4}/;

/** Meta's subscription check (GET): the challenge to echo back, or null when the token is wrong. */
export function verifyChallenge(params, verifyToken) {
  if (!verifyToken) return null;
  const mode = params.get('hub.mode');
  const token = params.get('hub.verify_token');
  const challenge = params.get('hub.challenge');
  if (mode !== 'subscribe' || !challenge || token !== verifyToken) return null;
  return /^[\w-]{1,200}$/.test(challenge) ? challenge : null;
}

/** X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(raw body, app secret) */
export function validSignature(rawBody, header, appSecret) {
  if (!appSecret || typeof header !== 'string' || !header.startsWith('sha256=')) return false;
  const expected = Buffer.from(createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex'), 'utf8');
  const got = Buffer.from(header.slice(7), 'utf8');
  return got.length === expected.length && timingSafeEqual(got, expected);
}

/** WhatsApp id (201012345678) → the CRM's phone form (01012345678); other countries keep "+". */
export function phoneFromWaId(waId) {
  const d = String(waId || '').replace(/\D/g, '');
  if (!/^\d{8,15}$/.test(d)) return '';
  if (/^201[0125]\d{8}$/.test(d)) return `0${d.slice(2)}`;
  return `+${d}`;
}

const textOf = (m) => {
  switch (m.type) {
    case 'text': return m.text?.body || '';
    case 'button': return m.button?.text || '';
    case 'interactive': return m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || '';
    case 'image': case 'video': case 'document': return m[m.type]?.caption || `[${m.type}]`;
    case 'audio': return '[رسالة صوتية]';
    case 'location': return '[موقع]';
    default: return `[${m.type || 'رسالة'}]`;
  }
};

/**
 * The customer messages in a webhook payload: [{ waId, phone, name, text, ref, id, at }].
 * Delivery statuses and other numbers' events (phoneNumberId set and different) are left out.
 */
export function inboundMessages(payload, { phoneNumberId = '' } = {}) {
  const out = [];
  if (payload?.object !== 'whatsapp_business_account') return out;
  for (const entry of payload.entry || []) {
    for (const change of entry?.changes || []) {
      const v = change?.value;
      if (change?.field !== 'messages' || !v || !Array.isArray(v.messages)) continue;
      if (phoneNumberId && v.metadata?.phone_number_id && String(v.metadata.phone_number_id) !== String(phoneNumberId)) continue;
      const names = new Map((v.contacts || []).map((c) => [String(c?.wa_id || ''), String(c?.profile?.name || '')]));
      for (const m of v.messages) {
        const waId = String(m?.from || '').replace(/\D/g, '');
        const phone = phoneFromWaId(waId);
        if (!phone) continue;
        const text = String(textOf(m)).slice(0, 4000);
        const sec = Number(m.timestamp);
        out.push({
          waId,
          phone,
          name: (names.get(waId) || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80),
          text,
          type: String(m.type || '').slice(0, 20),
          ref: (REF_RE.exec(text) || [''])[0],
          id: String(m.id || '').slice(0, 120),
          at: Number.isFinite(sec) && sec > 0 ? new Date(sec * 1000).toISOString() : new Date().toISOString()
        });
      }
    }
  }
  return out;
}

export const leadIdFor = (msg) => `wa-${msg.waId}`;

/** The message's own document id: the same for every delivery of the same message */
export const messageDocId = (msg) => createHash('sha256').update(msg.id || `${msg.waId}|${msg.at}|${msg.text}`).digest('hex').slice(0, 32);

const ENDED = ['closed', 'lost', 'inactive'];
const lastSeen = (l) => Math.max(...[l.lastActivityAt, l.lastWhatsAppAt, l.createdAt, l.timestamp].map((v) => Date.parse(v || '') || 0));
/**
 * Which of this person's records the message belongs to: { id, lead } or null. A broker's own profile first (never one
 * of their deals), then the open file last worked on, then the last ended one. Archived records are never used:
 * nobody would see the message there.
 */
export function pickClient(rows = []) {
  const rank = (l) => (l.type === 'broker' ? 2 : ENDED.includes(l.status) ? 0 : 1);
  const live = rows.filter((r) => r?.lead && !r.lead.isArchived && !r.lead.mergedInto);
  live.sort((a, b) => rank(b.lead) - rank(a.lead) || lastSeen(b.lead) - lastSeen(a.lead));
  return live[0] || null;
}

/** The team hears about a client who writes again only after a silence, not on every line they type */
export const QUIET_MS = 3 * 60 * 60 * 1000;
export const wakesTeam = (lead, msg) => Date.parse(msg.at) - (Date.parse(lead?.lastWhatsAppAt || '') || 0) > QUIET_MS;


// ── Firestore REST values ──
const s = (v) => ({ stringValue: String(v ?? '') });
const ts = (iso) => ({ timestampValue: iso });
const map = (obj) => ({ mapValue: { fields: obj } });

/**
 * The new client for a first message. `intent`: the contact_intents row for its reference, if any
 * (which page / unit the visitor tapped WhatsApp on).
 */
export function newLeadFields(msg, intent = null) {
  const propertyId = intent?.propertyId || '';
  const where = propertyId ? ` على وحدة #${propertyId.toUpperCase()}` : (intent?.path && intent.path !== '/' ? ` من صفحة ${intent.path}` : '');
  const notes = `رسالة واتساب${where}${msg.ref ? ` · رقم المرجع ${msg.ref}` : ''}:\n${msg.text}`.slice(0, 2000);
  const fields = {
    name: s(msg.name.length >= 2 && !looksLikeJokeWhatsAppName(msg.name) ? msg.name : 'عميل واتساب'),
    type: s('buyer'),
    status: s('new'),
    source: s(msg.ref ? 'whatsapp_site' : 'whatsapp'),
    assignedTo: s('Unassigned'),
    followUp: s('Pending Contact'),
    temperature: s(''),
    notes: s(notes),
    lastWhatsAppMessage: s(msg.text.slice(0, 1000)),
    lastWhatsAppAt: ts(msg.at),
    whatsappMessages: { integerValue: '1' },
    createdBy: s('whatsapp_webhook'),
    timestamp: s(msg.at),
    createdAt: ts(msg.at),
    updatedAt: ts(msg.at),
    lastActivityAt: s(msg.at),
    version: { integerValue: '1' },
    details: map({
      channel: s('whatsapp'),
      ...(propertyId ? { propertyCode: s(propertyId.toUpperCase()) } : {}),
      ...(intent?.path ? { path: s(intent.path) } : {})
    })
  };
  if (msg.ref) fields.contactRef = s(msg.ref);
  if (propertyId) fields.propertyId = s(propertyId);
  if (intent?.source && intent.source !== 'direct') fields.utmSource = s(intent.source);
  // A tap that came from an ad carries its campaign: the lead is credited to it like a form lead is
  if (intent?.campaign) {
    fields.utmCampaign = s(intent.campaign);
    fields.marketingAttribution = map({
      source: s(intent.source || 'direct'),
      medium: s(intent.medium || 'none'),
      campaign: s(intent.campaign),
      content: s(intent.content || ''),
      landingPage: s(intent.path || '/'),
      capturedAt: ts(msg.at)
    });
  }
  return fields;
}

/** The protected contact doc (lead_contacts/<same id>), like every lead's */
export const contactFields = (msg) => ({ phone: s(msg.phone), whatsapp: s(msg.phone), assignedTo: s('Unassigned') });

/** The message itself. No phone in it: that stays in lead_contacts */
export const messageFields = (msg) => ({
  dir: s('in'), text: s(msg.text), type: s(msg.type || 'text'), at: ts(msg.at), waMessageId: s(msg.id),
  ...(msg.ref ? { ref: s(msg.ref) } : {})
});

/** Fields a message updates on an existing client (plus whatsappMessages +1, a transform); a late one never hides a newer one */
export function followUpFields(msg, lead = {}) {
  if ((Date.parse(lead?.lastWhatsAppAt || '') || 0) > Date.parse(msg.at)) return {};
  return { lastWhatsAppMessage: s(msg.text.slice(0, 1000)), lastWhatsAppAt: ts(msg.at), lastActivityAt: s(msg.at), updatedAt: ts(msg.at) };
}

/** The contact_intents/<ref> update marking the tap as linked to this client */
export const intentLinkFields = (leadId, nowIso) => ({
  status: s('linked'), leadId: s(leadId), handledBy: s('whatsapp'), handledAt: ts(nowIso)
});

/** contact_intents REST document → { propertyId, path, source } */
export function intentFromDoc(docJson) {
  const f = docJson?.fields || {};
  const v = (k) => String(f[k]?.stringValue || '');
  return { propertyId: v('propertyId'), path: v('path'), source: v('source'), medium: v('medium'), campaign: v('campaign'), content: v('content'), status: v('status') };
}

/**
 * Handles one POST. deps: { appSecret, phoneNumberId, readIntent(ref) → intent|null, linkIntent(ref, leadId) → bool,
 *   findClients(msg) → [{ id, lead }], throws when it could not look,
 *   route(fields) → { fields, team, unitAgent }                       the new client's team
 *   createLead(id, fields, contact, message) → 'created'|'exists'|false
 *   addMessage(id, fields, message) → 'saved'|'exists'|false }      `message`: { id, fields }
 * → { status, handled, events }. events: what the team should hear about afterwards, [{ kind: 'new'|'again', id, msg, … }].
 * 401 for an unsigned request, 503 when a message could not be stored (Meta sends it again later), else 200.
 */
export async function handleInbound(rawBody, signature, deps) {
  if (typeof rawBody !== 'string' || rawBody.length > MAX_BODY_BYTES) return { status: 413, handled: 0, events: [] };
  if (!validSignature(rawBody, signature, deps.appSecret)) return { status: 401, handled: 0, events: [] };
  let payload;
  try { payload = JSON.parse(rawBody); } catch { return { status: 200, handled: 0, events: [] }; }
  let handled = 0;
  let failed = false;
  const events = [];
  for (const msg of inboundMessages(payload, { phoneNumberId: deps.phoneNumberId })) {
    const message = { id: messageDocId(msg), fields: messageFields(msg) };
    const intent = msg.ref ? await deps.readIntent(msg.ref) : null;
    let rows;
    // Not knowing whether they are already a client is no reason to make a second one: Meta sends it again
    try { rows = await deps.findClients(msg); } catch (e) { console.error('whatsapp-webhook lookup failed:', e?.message || e); failed = true; continue; }
    const known = pickClient(rows);
    let id = known?.id || '';
    let done;
    if (known) {
      done = await deps.addMessage(id, followUpFields(msg, known.lead), message);
      if (done === 'saved' && wakesTeam(known.lead, msg)) events.push({ kind: 'again', id, lead: known.lead, msg });
    } else {
      // Their old wa-<number> record is archived: a new file, not a hidden message
      id = rows.some((r) => r.id === leadIdFor(msg)) ? `${leadIdFor(msg)}-${message.id.slice(0, 8)}` : leadIdFor(msg);
      const { fields, team, unitAgent } = await deps.route(newLeadFields(msg, intent));
      done = await deps.createLead(id, fields, { ...contactFields(msg), assignedTo: s(team) }, message);
      if (done === 'created') events.push({ kind: 'new', id, fields, team, unitAgent, msg });
      // Someone saved this client a moment ago (two messages together)
      else if (done === 'exists') done = await deps.addMessage(id, followUpFields(msg), message);
    }
    if (!done) { failed = true; continue; }
    if (intent && intent.status !== 'linked') await deps.linkIntent(msg.ref, id);
    handled++;
  }
  return { status: failed ? 503 : 200, handled, events };
}
