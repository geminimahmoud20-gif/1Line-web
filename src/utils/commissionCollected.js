// =============================================================
//  Commission that was actually paid to the company, against what the deals are worth.
//    due        — the commission of a won deal (utils/commission.js)
//    collected  — payments recorded for it (Firestore `collections`: finance writes, finance viewers read)
//    remaining  — what is still owed. A won deal with no payment recorded is «not recorded», never «nothing paid»:
//                 deals from before this existed have none.
//  Each payment keeps the person and team who had the client when it was taken, so handing the client over later does
//  not move the credit. A wrong one is voided, never deleted. Reservation receipts (`receipts`) are the owner's money
//  passing through, not commission, and are not counted here.
//  Pure: tests/unit/commission-collected.test.mjs.
// =============================================================
import { leadCommission } from './commission.js';
import { parseMoney } from './crmLeadViews.js';

export const PAY_METHODS = [
  { id: 'cash', ar: 'كاش', en: 'Cash' },
  { id: 'bank', ar: 'تحويل بنكي', en: 'Bank transfer' },
  { id: 'wallet', ar: 'محفظة / إنستاباي', en: 'Wallet / InstaPay' },
  { id: 'cheque', ar: 'شيك', en: 'Cheque' }
];
export const MAX_PAYMENT = 100_000_000;

const text = (v, n) => String(v ?? '').trim().slice(0, n);
const sum = (list) => list.reduce((s, p) => s + p.amount, 0);

/** Today in Cairo, as the date field writes it */
export const cairoDay = (now = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date(now));

/** The payments that count: not voided, for a real amount */
export const livePayments = (payments = []) => (Array.isArray(payments) ? payments : []).filter((p) => p && p.type === 'commission' && !p.voidedAt && Number(p.amount) > 0);

/** The record to save, or { error } in the words the form shows */
export function buildPayment({ lead, amount, method, paidAt, note = '', actor = {} } = {}, now = Date.now()) {
  const value = Math.round(parseMoney(amount));
  if (!lead?.id) return { error: 'العميل مش محدد' };
  if (!(value > 0)) return { error: 'اكتب المبلغ اللي اتحصّل' };
  if (value > MAX_PAYMENT) return { error: 'المبلغ كبير جدًا، راجعه' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(paidAt || '')) || Number.isNaN(Date.parse(paidAt))) return { error: 'حدّد يوم التحصيل' };
  if (paidAt > cairoDay(now)) return { error: 'يوم التحصيل لسه مجاش' };
  if (!PAY_METHODS.some((m) => m.id === method)) return { error: 'اختار طريقة الدفع' };
  if (!actor.uid) return { error: 'سجّل الدخول تاني' };
  return {
    record: {
      type: 'commission',
      leadId: String(lead.id),
      leadName: text(lead.name, 120),
      amount: value,
      method,
      paidAt,
      note: text(note, 300),
      desk: text(lead.assignedTo, 80) || 'Unassigned',
      ownerUid: text(lead.ownerUid, 128),
      ownerName: text(lead.ownerName || lead.claimedBy, 80),
      createdBy: actor.uid,
      createdByName: text(actor.name, 80)
    }
  };
}

// Duplicates merged into this client keep their own payments: the kept file lists their ids (buildMergedLead)
const idsOf = (lead) => [lead?.id, ...(Array.isArray(lead?.mergedFrom) ? lead.mergedFrom : [])].filter(Boolean).map(String);

/** One client: { due, collected, remaining, status: 'none' | 'part' | 'full' | 'over', payments } (newest first) */
export function collectionOf(lead, payments = []) {
  const ids = idsOf(lead);
  const mine = livePayments(payments).filter((p) => ids.includes(String(p.leadId)));
  const due = leadCommission(lead).commission;
  const collected = sum(mine);
  const status = !mine.length ? 'none' : collected > due ? 'over' : collected === due ? 'full' : 'part';
  return { due, collected, remaining: Math.max(0, due - collected), status, payments: mine.sort((a, b) => String(b.paidAt).localeCompare(String(a.paidAt))) };
}

/**
 * All of it: { due, collected, thisMonth, remaining, unrecorded, byDesk: Map(desk → collected) }.
 * `unrecorded` counts won deals with a commission and no payment at all; their money is not in `remaining`, which only
 * adds up deals someone started recording.
 */
export function collectionSummary(leads = [], payments = [], { now = Date.now() } = {}) {
  const live = livePayments(payments);
  const month = cairoDay(now).slice(0, 7);
  const paidFor = new Map();
  live.forEach((p) => paidFor.set(String(p.leadId), (paidFor.get(String(p.leadId)) || 0) + p.amount));
  let due = 0;
  let remaining = 0;
  let unrecorded = 0;
  for (const l of leads) {
    if (!l || l.isArchived || l.status !== 'closed') continue;
    const c = leadCommission(l).commission;
    if (!c) continue;
    due += c;
    const got = idsOf(l).filter((id) => paidFor.has(id));
    const paid = got.reduce((s, id) => s + paidFor.get(id), 0);
    if (!got.length) unrecorded += 1;
    else remaining += Math.max(0, c - paid);
  }
  const byDesk = new Map();
  live.forEach((p) => byDesk.set(p.desk || 'Unassigned', (byDesk.get(p.desk || 'Unassigned') || 0) + p.amount));
  return { due, collected: sum(live), thisMonth: sum(live.filter((p) => String(p.paidAt).slice(0, 7) === month)), remaining, unrecorded, byDesk };
}
