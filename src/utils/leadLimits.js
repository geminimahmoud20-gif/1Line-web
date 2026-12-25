// =============================================================
//  What a salesperson (not a lead manager) may not do to a client, checked before saving so the screen says why.
//  firestore.rules enforces the same two limits (withinSalesLimits): keep them together.
//   · archiving and restoring is the manager's
//   · a client nobody has can be taken for oneself; a client can be handed over or given back only by the one who has them
//  Pure, tests/unit/lead-limits.test.mjs.
// =============================================================
const text = (v) => (v === null || v === undefined ? '' : String(v));
const OWNER_FIELDS = ['ownerUid', 'ownerName', 'claimedBy'];
const deskOf = (l) => text(l.assignedTo) || 'Unassigned';

const unowned = (l) => OWNER_FIELDS.every((k) => !text(l[k]));

/** 'archive' | 'owner' when this change is not theirs to make, else null. me: { uid, name } */
export function leadChangeBlocked(lead, fields = {}, me = {}, isManager = false) {
  if (isManager || !lead) return null;
  const next = { ...lead, ...fields };
  if (Boolean(next.isArchived) !== Boolean(lead.isArchived)) return 'archive';
  const same = OWNER_FIELDS.every((k) => text(next[k]) === text(lead[k])) && deskOf(next) === deskOf(lead);
  if (same) return null;
  const uid = text(me.uid);
  if (unowned(lead)) return unowned(next) || (uid && text(next.ownerUid) === uid) ? null : 'owner';
  if (uid && text(lead.ownerUid) === uid) return null;
  // Records from before accounts were stored carry only the name
  if (!text(lead.ownerUid) && text(me.name) && text(lead.ownerName) === text(me.name)) return null;
  return 'owner';
}

export const LIMIT_MESSAGES = {
  archive: { ar: 'الأرشفة والاسترجاع من صلاحية المدير بس', en: 'Only a manager can archive or restore a client' },
  owner: { ar: 'تقدر تحوّل عملاءك إنت بس. العميل ده مع زميل، أو لسه محدش استلمه: استلمه الأول', en: 'You can only hand over your own clients. This one is with a colleague, or not taken yet: take it first' }
};
