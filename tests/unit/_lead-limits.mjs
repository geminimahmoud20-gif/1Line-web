// One list of cases for the screens' check (utils/leadLimits) and for firestore.rules, so the two never drift apart
export const ME = { uid: 'u-me', name: 'سارة' };
const DESK = 'Sales Team A';
const pool = { name: 'عميل تجربة', status: 'new', assignedTo: 'Unassigned' };
const team = { ...pool, assignedTo: DESK };
const mine = { ...team, ownerUid: 'u-me', ownerName: 'سارة', claimedBy: 'سارة' };
const theirs = { ...team, ownerUid: 'u-other', ownerName: 'كريم', claimedBy: 'كريم' };
const toOther = { ownerUid: 'u-other', ownerName: 'كريم', claimedBy: 'كريم', assignedTo: DESK };
const toMe = { ownerUid: 'u-me', ownerName: 'سارة', claimedBy: 'سارة' };
const toNobody = { ownerUid: null, ownerName: null, claimedBy: null };

export const LIMIT_CASES = [
  { name: 'archive their own client', lead: mine, change: { isArchived: true }, allowed: false },
  { name: 'archive a client nobody has', lead: pool, change: { isArchived: true }, allowed: false },
  { name: 'restore an archived client', lead: { ...mine, isArchived: true }, change: { isArchived: false }, allowed: false },
  { name: 'fold a client into another', lead: { ...mine, mergedInto: '' }, change: { mergedInto: 'x', isArchived: true }, allowed: false },
  { name: 'take a client nobody has', lead: pool, change: { ...toMe, assignedTo: DESK }, allowed: true },
  { name: 'take a client of the team for the team', lead: pool, change: { assignedTo: DESK }, allowed: true },
  { name: 'give a client nobody has to a colleague', lead: pool, change: toOther, allowed: false },
  { name: 'put a colleague\'s name on a client with no account', lead: pool, change: { claimedBy: 'كريم' }, allowed: false },
  { name: 'take a colleague\'s client', lead: theirs, change: toMe, allowed: false },
  { name: 'send a colleague\'s client back to the pool', lead: theirs, change: { assignedTo: 'Unassigned' }, allowed: false },
  { name: 'hand over their own client', lead: mine, change: toOther, allowed: true },
  { name: 'give back their own client', lead: mine, change: { ...toNobody, assignedTo: 'Unassigned' }, allowed: true },
  { name: 'hand over a client held by name only', lead: { ...mine, ownerUid: null }, change: toOther, allowed: true },
  { name: 'write notes on a colleague\'s client', lead: theirs, change: { notes: 'اتصل بيا', nextFollowUpAt: '2027-01-01', ...{ ownerUid: 'u-other' } }, allowed: true },
  { name: 'save a client whose owner fields are empty as they were', lead: team, change: { ...toNobody, notes: 'x' }, allowed: true }
];
