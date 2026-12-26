// =============================================================
//  Writes «this request joins the client's open one» (the rules are in api/_merge-core.js): used by
//  api/assign.js (right after a form is saved) and api/merge-duplicates.js (the sweep that catches what slipped).
//  `fs` is a Firestore REST caller (method, path, body) → fetch Response. Any failure returns null and leaves
//  the record as a normal lead.
// =============================================================
import { findEarlier } from './_returning-core.js';
import { pickPrimary, mergeFields, toFirestore } from './_merge-core.js';

const fromValue = (v) => {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromValue);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, fromValue(x)]));
  return null;
};
export const plain = (doc) => Object.fromEntries(Object.entries(doc?.fields || {}).map(([k, v]) => [k, fromValue(v)]));

const MERGE_TRIES = 3;

/**
 * Writes the merge; returns the open lead's id, or null when there is nothing to merge into (or a write failed).
 * The open lead may be changing right now (it is being assigned): then it is read again and tried again.
 */
export async function mergeIntoOpen({ fs, id, lead, doc }) {
  try {
    const nowIso = new Date().toISOString();
    const patch = (docId, f, updateTime) => fs('PATCH', `leads/${encodeURIComponent(docId)}?${Object.keys(f).map((k) => `updateMask.fieldPaths=${k}`).join('&')}&currentDocument.updateTime=${encodeURIComponent(updateTime)}`, {
      // updatedAt as a time, so the CRM's totals see the change (utils/leadStatsSync)
      fields: Object.fromEntries(Object.entries(f).map(([k, v]) => [k, k === 'updatedAt' ? { timestampValue: v } : toFirestore(v)]))
    });
    // The open client first: if that fails nothing has changed. Then this record; if that fails the client has the
    // entry and the CRM's duplicate view still shows the leftover.
    let primary;
    let fields;
    for (let i = 1; ; i += 1) {
      primary = pickPrimary(await findEarlier({ fs, plain, lead, id }), lead, id);
      if (!primary) return null;
      fields = mergeFields(primary, lead, id, nowIso);
      const a = await patch(primary.id, fields.primary, primary.updateTime);
      if (a.ok) break;
      if (i === MERGE_TRIES || ![400, 409, 412].includes(a.status)) return null;
    }
    const b = await patch(id, fields.incoming, doc.updateTime);
    if (!b.ok) console.error('assign: merged record not archived', b.status);
    const log = await fs('POST', 'audit_logs', {
      fields: {
        actorId: { stringValue: 'system' }, actorUid: { stringValue: 'system' }, actorEmail: { stringValue: 'auto-merge' },
        action: { stringValue: 'LEAD_REQUEST_MERGED' }, type: { stringValue: 'LEAD_REQUEST_MERGED' }, actionType: { stringValue: 'LEAD_REQUEST_MERGED' },
        entityType: { stringValue: 'leads' }, targetCollection: { stringValue: 'leads' }, entityId: { stringValue: primary.id }, targetId: { stringValue: primary.id },
        createdAt: { stringValue: nowIso }, timestamp: { timestampValue: nowIso },
        details: { mapValue: { fields: { from: { stringValue: id } } } }
      }
    });
    if (!log.ok) console.error('assign: merge audit entry not written', log.status);
    return primary.id;
  } catch (e) {
    console.error('assign: merge failed:', e?.message || e);
    return null;
  }
}

