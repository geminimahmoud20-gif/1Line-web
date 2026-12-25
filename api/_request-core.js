// =============================================================
//  The other requests a visitor can send besides a client file: a buyer's request (demands), a video viewing from
//  abroad (remote_inspections) and a swap (trade_ins). What each may hold, mirroring firestore.rules.
//  Pure: tests/unit/request-core.test.mjs.
// =============================================================
import { CONTACT_FIELDS } from '../src/utils/leadContactFields.js';
import { looksLikeFakeNumber } from '../src/utils/contactValidation.js';

const JSON_MAX = 24_000;
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const digits = (s) => String(s ?? '').replace(/\D/g, '');
const str = (max, min = 0) => (v) => (typeof v === 'string' && v.trim().length >= min ? v.trim().slice(0, max) : undefined);
const num = (max) => (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : undefined);
const oneOf = (list) => (v) => (list.includes(v) ? v : undefined);

const SHAPES = {
  remote_inspections: {
    required: ['name', 'country', 'coverage'],
    fields: {
      name: str(100, 2), country: str(40, 2), countryCode: str(8), preferredDate: str(20), preferredSlot: str(40), notes: str(1000),
      propertyId: str(80), propertyTitle: str(200), propertyArea: str(60), source: str(40), lang: str(4), submittedAt: str(40),
      coverage: (v) => (Array.isArray(v) && v.length >= 1 && v.length <= 3 && v.every((x) => typeof x === 'string' && x.length <= 40) ? v : undefined),
      vip: (v) => (typeof v === 'boolean' ? v : undefined)
    }
  },
  trade_ins: {
    required: ['name', 'offerType', 'offerGovernorate', 'wantType', 'diffMode'],
    fields: {
      name: str(100, 2), country: str(40), offerType: str(30, 2), offerGovernorate: str(30, 2), offerLocation: str(200), offerSize: num(1e6),
      offerValue: num(1e10), offerLegal: str(40), wantType: str(30, 2), wantArea: str(60), wantSize: num(1e6), wantNotes: str(500),
      diffMode: oneOf(['pay', 'receive', 'even']), diffAmount: num(1e10), notes: str(1000), source: str(40), lang: str(4), submittedAt: str(40)
    }
  }
};
export const REQUEST_KINDS = ['demands', ...Object.keys(SHAPES)];

// A buyer's request keeps the form's own fields; what only the team or the server may set is dropped
const DEMAND_STAFF_FIELDS = new Set(['id', 'status', 'createdAt', 'updatedAt', 'approvedAt', 'approvedBy', 'archivedAt', 'approval', 'assignedTo', 'ownerUid']);

function cleanDemand(input) {
  const out = {};
  for (const [k, v] of Object.entries(input)) {
    if (v === undefined || v === null || DEMAND_STAFF_FIELDS.has(k) || CONTACT_FIELDS.includes(k) || !/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(k)) continue;
    out[k] = typeof v === 'string' ? v.slice(0, k === 'description' ? 3000 : 2000) : v;
  }
  const name = String(input.name || input.clientName || '').trim();
  if (name.length < 2 || name.length > 100) return null;
  if (Object.keys(out).length > 56) return null;
  return { ...out, name, status: 'pending' };
}

/** { ok: true, record, contact } or { ok: false, error } */
export function sanitizeRequest(kind, input) {
  if (!REQUEST_KINDS.includes(kind) || !isObj(input)) return { ok: false, error: 'bad-request' };
  if (JSON.stringify(input).length > JSON_MAX) return { ok: false, error: 'too-large' };
  const contact = {};
  for (const k of ['phone', 'whatsapp']) {
    const v = String(input[k] ?? '').trim();
    const d = digits(v);
    if (v && v.length <= 25 && d.length >= 8 && !looksLikeFakeNumber(d)) contact[k] = v;
  }
  if (!contact.phone && !contact.whatsapp) return { ok: false, error: 'bad-phone' };
  const email = String(input.email ?? '').trim();
  if (email && email.length <= 120 && /^[^@\s]+@[^@\s]+$/.test(email)) contact.email = email;

  if (kind === 'demands') {
    const record = cleanDemand(input);
    return record ? { ok: true, record, contact } : { ok: false, error: 'bad-fields' };
  }
  const { fields, required } = SHAPES[kind];
  const record = {};
  for (const [k, check] of Object.entries(fields)) {
    const v = input[k] === undefined ? undefined : check(input[k]);
    if (v !== undefined) record[k] = v;
  }
  if (required.some((k) => record[k] === undefined)) return { ok: false, error: 'bad-fields' };
  return { ok: true, record: { ...record, status: 'new' }, contact };
}
