// =============================================================
//  «حسابات المنصة»: who registered on the site, joined by phone with everything they did here
//  (requests, published demands, expat / trade-in requests, downloads, browsing saved with a request).
//  Pure; tests/unit/platform-accounts.test.mjs runs it.
//
//  Two sources say someone has an account: the server's list (api/client-account.js) and the CRM's own
//  records (a sign-up files a client). Neither is complete alone: an old account may never have been
//  mirrored to the server, and a sign-up's record may have been deleted or be older than the loaded list.
// =============================================================
import { phoneKey, toMs, leadCreatedMs, leadShowsAccount, isAccountLead, leadBudget, isOpenLead, phoneMatchesQuery } from './crmLeadViews.js';
import { normalizeArabicText } from './semanticSearchEngine.js';
import { downloadKindLabel } from './newLeadAlerts.js';
import { requestKind } from './clientFile.js';

const keysOf = (x) => [...new Set([phoneKey(x?.phone), phoneKey(x?.whatsapp), phoneKey(x?.altPhone)].filter(Boolean))];

/** Map of phone → account. Pass null (not loaded, or failed) to accountStatus when there is no list */
export function indexAccounts(accounts = []) {
  const map = new Map();
  for (const a of accounts || []) for (const k of keysOf(a)) if (!map.has(k)) map.set(k, a);
  return map;
}

/**
 * Does this client have an account? 'yes' | 'no' | 'unknown'.
 * 'no' needs the complete server list: a list that did not load, or was cut, proves nothing.
 */
export function accountStatus(record, index = null, { complete = true } = {}) {
  if (leadShowsAccount(record)) return 'yes';
  const keys = keysOf(record);
  if (index && keys.some((k) => index.has(k))) return 'yes';
  return index && complete && keys.length ? 'no' : 'unknown';
}

const parentLoaded = (l, ids) => Boolean(l.mergedInto) && ids.has(String(l.mergedInto));

/** Requests inside one record: merges count every form in requestCount, the sign-up included */
function requestsIn(l) {
  if (isAccountLead(l)) return 0;
  const n = Math.max(1, Number(l.requestCount) || 1);
  return n > 1 && leadShowsAccount(l) ? n - 1 : n;
}

/** The client's file to open: an open record, a real request, one somebody works on, then the newest */
const pickPrimary = (leads) => [...leads].sort((a, b) => (isOpenLead(b) - isOpenLead(a))
  || (isAccountLead(a) - isAccountLead(b))
  || (Boolean(b.ownerName || b.claimedBy) - Boolean(a.ownerName || a.claimedBy))
  || (leadCreatedMs(b) - leadCreatedMs(a)))[0] || null;

/**
 * One row per person with an account.
 * [{ key, accountId, name, phone, email, flag, registeredAt, leads, demands, intake, downloads, requests, primary, lastAt, events }]
 */
export function buildAccountRows({ accounts = [], leads = [], demands = [], intake = [], downloads = [] } = {}) {
  const rows = new Map(); // first phone key → row
  const byKey = new Map(); // any phone key → row
  const rowFor = (record) => {
    const keys = keysOf(record);
    if (!keys.length) return null;
    let row = keys.map((k) => byKey.get(k)).find(Boolean);
    if (!row) {
      row = { key: keys[0], accountId: '', name: '', phone: '', email: '', flag: '', registeredAt: 0, leads: [], demands: [], intake: [], downloads: [] };
      rows.set(row.key, row);
    }
    keys.forEach((k) => { if (!byKey.has(k)) byKey.set(k, row); });
    return row;
  };
  const fill = (row, r, name) => {
    row.name = row.name || String(name || '').trim();
    row.phone = row.phone || r.whatsapp || r.phone || '';
    row.email = row.email || r.email || '';
  };

  for (const a of accounts || []) {
    const row = rowFor(a);
    if (!row) continue;
    fill(row, a, a.name);
    row.flag = row.flag || a.countryFlag || '';
    row.accountId = row.accountId || String(a.id || '');
    // verifiedAt is when they registered; createdAt can be the later day an old account was copied to the server
    const at = toMs(a.verifiedAt) || toMs(a.createdAt);
    if (at && (!row.registeredAt || at < row.registeredAt)) row.registeredAt = at;
  }
  for (const l of leads) {
    if (!leadShowsAccount(l)) continue;
    const row = rowFor(l);
    if (!row) continue;
    fill(row, l, l.name);
    const at = isAccountLead(l) ? leadCreatedMs(l) : 0;
    if (!row.registeredAt && at) row.registeredAt = at;
  }

  // Everything else joins only people who are already in the list
  const join = (list, field) => {
    for (const x of list || []) {
      const row = keysOf(x).map((k) => byKey.get(k)).find(Boolean);
      if (row && !row[field].includes(x)) row[field].push(x);
    }
  };
  join(leads, 'leads');
  join(demands, 'demands');
  join(intake, 'intake');
  join((downloads || []).map((d) => ({ ...d, phone: d.clientPhone })), 'downloads');

  return [...rows.values()].map(finishRow).sort((a, b) => b.lastAt - a.lastAt);
}

function finishRow(row) {
  const ids = new Set(row.leads.map((l) => String(l.id)));
  const requests = row.leads.filter((l) => !parentLoaded(l, ids)).reduce((n, l) => n + requestsIn(l), 0) + row.intake.length;
  const events = accountEvents(row);
  return { ...row, requests, primary: pickPrimary(row.leads.filter((l) => !l.mergedInto || !parentLoaded(l, ids))), events, lastAt: events[0]?.at || 0 };
}

/**
 * The same row for one client's file, account or not. A record with no readable number (a role that sees no
 * phones) still gets its own request and browsing.
 */
export function personActivity(lead, { leads = [], demands = [], intake = [], downloads = [], index = null } = {}) {
  const account = index ? keysOf(lead).map((k) => index.get(k)).find(Boolean) : null;
  const seed = { id: account?.id || '', name: lead.name, phone: lead.phone, whatsapp: lead.whatsapp, verifiedAt: account?.verifiedAt, createdAt: account?.createdAt };
  const all = leads.some((l) => String(l.id) === String(lead.id)) ? leads : [lead, ...leads];
  const [row] = buildAccountRows({ accounts: [seed], leads: all.filter((l) => keysOf(l).some((k) => keysOf(lead).includes(k))), demands, intake, downloads });
  return row || finishRow({ key: '', accountId: '', name: lead.name || '', phone: '', email: '', flag: '', registeredAt: 0, leads: [lead], demands: [], intake: [], downloads: [] });
}

/** The same row with records fetched later (the client's whole history) added to it */
export function withMoreLeads(row, more = []) {
  const have = new Set(row.leads.map((l) => String(l.id)));
  const extra = more.filter((l) => l?.id && !have.has(String(l.id)));
  return extra.length ? finishRow({ ...row, leads: [...row.leads, ...extra] }) : row;
}

// Browsing worth showing; plain page views would drown the rest
const JOURNEY = {
  property_view: ['view', 'فتح عقار'],
  favorite_added: ['favorite', 'حفظ في المفضلة'],
  compare_added: ['compare', 'ضاف للمقارنة'],
  calculator_used: ['calculator', 'استخدم حاسبة التمويل'],
  whatsapp_click: ['whatsapp', 'ضغط واتساب'],
  brochure_request: ['download', 'طلب بروشور'],
  brochure_download: ['download', 'حمّل بروشور']
};
const INTAKE = { remote_inspections: 'طلب معاينة عن بُعد', trade_ins: 'طلب تبديل عقار' };
const money = (n) => (n > 0 ? `${Number(n).toLocaleString('en-US')} ج.م` : '');

/** What the client did on the platform, newest first: [{ id, at, kind, text, detail, leadId }] */
export function accountEvents(row) {
  const out = [];
  const add = (kind, at, text, detail = '', extra = {}) => { if (at) out.push({ id: `${kind}-${out.length}`, kind, at, text, detail: String(detail || '').trim(), ...extra }); };
  add('signup', row.registeredAt, 'سجّل حساب على المنصة');
  for (const l of row.leads) {
    if (!isAccountLead(l)) {
      // A sign-up that later became a request keeps the sign-up's date: the merged form carries the real one
      const absorbed = row.leads.some((o) => String(o.mergedInto || '') === String(l.id) && !isAccountLead(o));
      if (!(absorbed && /حساب/.test(String(l.source || '')))) {
        add('request', leadCreatedMs(l), requestKind(l), [l.propertyTitle || l.details?.propertyTitle, money(leadBudget(l))].filter(Boolean).join(' · '), { leadId: l.id });
      }
    }
    for (const e of Array.isArray(l.digitalJourney) ? l.digitalJourney : []) {
      const j = JOURNEY[e?.eventType];
      if (j) add(j[0], toMs(e.timestamp), j[1], e.metadata?.title || '');
    }
  }
  for (const d of row.demands) add('demand', toMs(d.createdAt) || toMs(d.timestamp), 'طلب عقار معلن', d.text_ar || '');
  for (const r of row.intake) add('request', toMs(r.createdAtIso) || toMs(r.createdAt) || toMs(r.submittedAt), INTAKE[r._kind] || 'طلب خدمة', r.propertyTitle || r.wantNotes || '');
  for (const d of row.downloads) add('download', toMs(d.createdAt), `حمّل ${downloadKindLabel(d.kind)}`, d.itemTitle);
  // Two records of one client can carry the same browsing
  const seen = new Set();
  return out.filter((e) => { const k = `${e.kind}|${e.at}|${e.detail}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => b.at - a.at);
}

const DAY = 86400000;
/** The list's views. `idle` = registered but the loaded records hold no request */
export const ACCOUNT_VIEWS = [
  { id: 'all', ar: 'كل الحسابات', test: () => true },
  { id: 'requests', ar: 'عندهم طلبات', test: (r) => r.requests > 0 || r.demands.length > 0 },
  { id: 'idle', ar: 'سجّلوا من غير طلب', test: (r) => r.requests === 0 && r.demands.length === 0 },
  { id: 'recent', ar: 'نشاط آخر 7 أيام', test: (r, now) => r.lastAt > 0 && now - r.lastAt <= 7 * DAY },
  { id: 'no_file', ar: 'من غير ملف في الـ CRM', test: (r) => !r.primary }
];

/** Rows for one view and a search by name or number */
export function filterAccountRows(rows, { view = 'all', query = '', now = Date.now() } = {}) {
  const v = ACCOUNT_VIEWS.find((x) => x.id === view) || ACCOUNT_VIEWS[0];
  const q = normalizeArabicText(query);
  const digits = q.replace(/\D/g, '');
  return rows.filter((r) => v.test(r, now) && (!q || normalizeArabicText(r.name).includes(q) || phoneMatchesQuery(r.phone, digits)));
}
