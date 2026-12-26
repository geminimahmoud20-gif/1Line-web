// =============================================================
//  A team member who stops working with us: their open clients and open tasks go to someone else, so nobody waits for
//  a person who is gone. Won and lost clients keep the name they were closed under (reports, commission).
//  Used by api/_team-core.js; `fs` is a Firestore REST caller. tests/rules/handover.test.mjs runs it on the emulator.
// =============================================================
import { logsOf } from '../src/utils/leadHistoryMerge.js';
import { toFirestore } from './_merge-core.js';
import { plain } from './_merge-run.js';
import { ownerFields } from './_assign-core.js';

const FINISHED = ['closed', 'lost'];
const PAGE = 200;
const AT_ONCE = 8;

const displayName = (m) => m?.name || (m?.email ? m.email.split('@')[0] : '') || m?.uid || '';

/** Is this client still being worked, so somebody must have it */
export const needsHandover = (lead) => Boolean(lead) && !lead.isArchived && !FINISHED.includes(lead.status);

/** The fields to write on the client. to: the colleague, or null for the queue of the team they were in */
export function handoverFields(lead, from, to, nowIso = new Date().toISOString()) {
  const desk = from.desk || lead.assignedTo || 'Unassigned';
  const owner = to
    ? { ...ownerFields(to, lead, nowIso), autoAssigned: false }
    : { ownerUid: null, ownerName: null, claimedBy: null, claimedAt: null, assignedAt: nowIso, autoAssigned: false, assignedTo: desk };
  // The name the client's viewing message carries («هيكون معاك»): the person who will really be there
  const sv = lead.siteVisit;
  const visit = sv && ['booked', 'confirmed'].includes(sv.status) && sv.agentName && sv.agentName === displayName(from)
    ? { siteVisit: { ...sv, agentName: to ? owner.ownerName : '' } } : {};
  const line = `نقل من ${displayName(from)} ${to ? `إلى ${owner.ownerName}` : 'لقايمة الفريق'}: الموظف ساب الشغل`;
  return {
    ...owner,
    ...visit,
    lastActivityAt: nowIso,
    updatedAt: nowIso,
    version: (Number(lead.version) || 0) + 1,
    activityLogs: [{ timestamp: nowIso, action: line, kind: 'assign', agent: 'النظام' }, ...logsOf(lead)].slice(0, 100)
  };
}

/** Every document of a collection where one field equals a value, page by page. Throws when a page cannot be read. */
async function* pages(fs, collectionId, field, value) {
  let after = null;
  for (;;) {
    const r = await fs('POST', ':runQuery', {
      structuredQuery: {
        from: [{ collectionId }],
        where: { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { stringValue: value } } },
        orderBy: [{ field: { fieldPath: '__name__' } }],
        ...(after ? { startAt: { values: [{ referenceValue: after }], before: false } } : {}),
        limit: PAGE
      }
    });
    if (!r.ok) throw new Error(`${collectionId} query ${r.status}`);
    const docs = (await r.json()).map((x) => x.document).filter(Boolean);
    if (docs.length) yield docs;
    if (docs.length < PAGE) return;
    after = docs[docs.length - 1].name;
  }
}

const inGroups = async (items, work) => {
  let done = 0;
  for (let i = 0; i < items.length; i += AT_ONCE) {
    done += (await Promise.all(items.slice(i, i + AT_ONCE).map(work))).filter(Boolean).length;
  }
  return done;
};

const update = (name, fields, currentDocument) => ({
  update: { name, fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, toFirestore(v)])) },
  updateMask: { fieldPaths: Object.keys(fields) },
  currentDocument
});

/** The client and the team on its contact record, together: the phone must follow the team */
async function writeLead(fs, name, fields, updateTime) {
  const contact = name.replace('/documents/leads/', '/documents/lead_contacts/');
  const lead = update(name, fields, { updateTime });
  // A time, not text, so the CRM's totals see the change (utils/leadStatsSync)
  lead.update.fields.updatedAt = { timestampValue: new Date().toISOString() };
  if (!lead.updateMask.fieldPaths.includes('updatedAt')) lead.updateMask.fieldPaths.push('updatedAt');
  const both = await fs('POST', ':commit', { writes: [lead, update(contact, { assignedTo: fields.assignedTo }, { exists: true })] });
  if (both.ok) return true;
  // An old record keeps its phone on itself and has no contact document
  const has = await fs('GET', `lead_contacts/${encodeURIComponent(name.split('/').pop())}`);
  if (has.status !== 404) return false;
  return (await fs('POST', ':commit', { writes: [lead] })).ok;
}

/** { leads, tasks, left }: how many moved, and how many could not be written (someone was editing them, or the quota) */
export async function handOver({ fs, from, to = null, tasksTo }) {
  const out = { leads: 0, tasks: 0, left: 0 };
  for await (const docs of pages(fs, 'leads', 'ownerUid', from.uid)) {
    const open = docs.map((d) => ({ d, lead: plain(d) })).filter((x) => needsHandover(x.lead));
    const moved = await inGroups(open, ({ d, lead }) => writeLead(fs, d.name, handoverFields(lead, from, to), d.updateTime));
    out.leads += moved;
    out.left += open.length - moved;
  }
  const next = to || tasksTo;
  for await (const docs of pages(fs, 'crm_tasks', 'assigneeUid', from.uid)) {
    const open = docs.filter((d) => (plain(d).status || 'open') === 'open');
    const moved = await inGroups(open, async (d) => (await fs('POST', ':commit', {
      writes: [update(d.name, { assigneeUid: next.uid, assigneeName: displayName(next), updatedAt: new Date().toISOString() }, { updateTime: d.updateTime })]
    })).ok);
    out.tasks += moved;
    out.left += open.length - moved;
  }
  return out;
}

/** Every client of a team that is removed, to another team's queue. Throws when they cannot be read. */
export async function moveTeamLeads(fs, fromDesk, toDesk) {
  let count = 0;
  for await (const docs of pages(fs, 'leads', 'assignedTo', fromDesk)) {
    count += await inGroups(docs, (d) => writeLead(fs, d.name, { assignedTo: toDesk }, d.updateTime));
  }
  return count;
}
