import test from 'node:test';
import assert from 'node:assert/strict';
import { matchLeadForDownload, downloadLogEntry, downloadFollowUpTask } from '../../src/utils/downloadLeadLink.js';

const NOW = Date.parse('2026-11-13T10:00:00Z'); // noon in Cairo
const leads = [
  { id: 'lead-1', name: 'أحمد عبد العال', phone: '01000000000', ownerUid: 'u-seller', ownerName: 'منى' },
  { id: 'lead-2', name: 'سارة', whatsapp: '+20 111 222 3333' },
  { id: 'lead-3', name: 'آرشيف قديم', phone: '01000000000', isArchived: true }
];

test('matches a download to its lead by phone, in whatever shape each side has it', () => {
  const found = matchLeadForDownload({ clientPhone: '0100 000 0000' }, leads);
  assert.equal(found.id, 'lead-1');
  const viaWhatsapp = matchLeadForDownload({ clientPhone: '0111 222 3333' }, leads);
  assert.equal(viaWhatsapp.id, 'lead-2');
});

test('no match for an unknown phone, an empty one, or an archived lead holding the same number', () => {
  assert.equal(matchLeadForDownload({ clientPhone: '01099999999' }, leads), null);
  assert.equal(matchLeadForDownload({ clientPhone: '' }, leads), null);
  // lead-1 (not archived) still wins over lead-3's archived duplicate
  assert.equal(matchLeadForDownload({ clientPhone: '01000000000' }, leads).id, 'lead-1');
});

test('the log entry reads like the client\'s own activity log, in Arabic by default', () => {
  const entry = downloadLogEntry({ kind: 'property_brochure', itemTitle: 'فيلا الباز' }, { nowIso: '2026-11-13T10:00:00.000Z' });
  assert.equal(entry.timestamp, '2026-11-13T10:00:00.000Z');
  assert.match(entry.action, /بروشور الوحدة/);
  assert.match(entry.action, /فيلا الباز/);
});

test('a follow-up task only when the lead has an owner to hand it to', () => {
  const owned = leads[0];
  const unowned = leads[1];
  const download = { id: 'dl-1', kind: 'property_brochure', itemTitle: 'فيلا الباز' };
  assert.equal(downloadFollowUpTask({ lead: unowned, download, createdBy: 'u-admin', now: NOW }), null);
  const { id, task } = downloadFollowUpTask({ lead: owned, download, createdBy: 'u-admin', now: NOW });
  assert.equal(id, 'dl-lead-1-dl-1');
  assert.equal(task.assigneeUid, 'u-seller');
  assert.equal(task.leadId, 'lead-1');
  assert.equal(task.dueAt, '2026-11-13');
  assert.equal(task.createdBy, 'u-admin');
  assert.equal(task.status, 'open');
  assert.ok(!task.title.length || task.title.length <= 140);
  assert.ok(!JSON.stringify(task).includes('0100')); // no phone leaks into the task
  // temperature is never touched here — it stays for a person to judge, per the automation it rides on
  assert.ok(!('temperature' in task));
  // exactly the keys the crm_tasks rule allows
  assert.deepEqual(Object.keys(task).sort(), ['assigneeName', 'assigneeUid', 'createdAt', 'createdBy', 'createdByName', 'doneAt', 'doneBy', 'dueAt', 'kind', 'leadId', 'leadName', 'note', 'priority', 'status', 'title', 'updatedAt'].sort());
});

test('nothing without a lead id, a download id, or a creator', () => {
  const download = { id: 'dl-1', kind: 'property_brochure' };
  assert.equal(downloadFollowUpTask({ lead: {}, download, createdBy: 'u-admin' }), null);
  assert.equal(downloadFollowUpTask({ lead: leads[0], download: {}, createdBy: 'u-admin' }), null);
  assert.equal(downloadFollowUpTask({ lead: leads[0], download, createdBy: '' }), null);
});
