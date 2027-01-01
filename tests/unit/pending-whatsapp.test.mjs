import test from 'node:test';
import assert from 'node:assert/strict';
import { firstContactPatch } from '../../src/utils/crmLeadViews.js';
import { MAX_AGE, clearPendingWhatsApp, dueWhatsAppTask, markWhatsAppOpened, readPendingWhatsApp, sentPatch, takePendingChat } from '../../src/utils/pendingWhatsApp.js';

const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
const NOW = Date.parse('2026-12-01T10:00:00Z');
const iso = (ms) => new Date(ms).toISOString();
const opened = (lead, about) => { const s = store(); markWhatsAppOpened(lead, about, NOW, s); return readPendingWhatsApp(NOW, s)[0]; };

test('each opened chat is asked about once, without the number, and forgotten after a working day', () => {
  const s = store();
  markWhatsAppOpened({ id: 1, name: 'عميل أ', phone: '01500000000' }, { task: { id: 't', title: 'رسالة' } }, 1000, s);
  markWhatsAppOpened({ id: 2, name: 'عميل ب' }, {}, 2000, s);
  markWhatsAppOpened({ id: 1, name: 'عميل أ' }, {}, 3000, s);
  assert.deepEqual(readPendingWhatsApp(4000, s).map((p) => p.id), ['2', '1']);
  assert.equal(JSON.stringify(readPendingWhatsApp(4000, s)).includes('0150'), false);
  clearPendingWhatsApp('2|chat', 4000, s);
  assert.deepEqual(readPendingWhatsApp(4000, s).map((p) => p.id), ['1']);
  assert.equal(readPendingWhatsApp(3000 + MAX_AGE, s).length, 1);
  assert.deepEqual(readPendingWhatsApp(3001 + MAX_AGE, s), []);
});

test('two units sent to one client are two questions, and neither line is lost', () => {
  const s = store();
  const lead = { id: 1, name: 'عميل' };
  markWhatsAppOpened(lead, { logs: ['إرسال [A]'] }, NOW, s);
  markWhatsAppOpened(lead, { logs: ['إرسال [B]'] }, NOW + 1, s);
  markWhatsAppOpened(lead, {}, NOW + 2, s);
  assert.equal(readPendingWhatsApp(NOW + 3, s).length, 3);
  assert.equal(takePendingChat(1, NOW + 3, s).key, '1|chat');
  assert.deepEqual(readPendingWhatsApp(NOW + 3, s).map((p) => p.logs[0]), ['إرسال [A]', 'إرسال [B]']);
});

test('«أيوه» adds to the history as it is now, and the contact time is when the chat opened, never an older one', () => {
  const entry = opened({ id: 1 }, { logs: ['إرسال [A]', 'إرسال [B]'], task: { id: 't', title: 'ابعتله' } });
  const lead = { id: 1, activityLogs: [{ timestamp: iso(NOW - 5), action: 'قديم' }] };
  const p = sentPatch(entry, lead, { name: 'بائع' }, NOW + 60_000);
  assert.deepEqual(p.activityLogs.map((l) => l.action), ['إرسال [A]', 'إرسال [B]', 'اتقفلت مهمة: ابعتله', 'قديم']);
  assert.equal(p.lastContactedAt, iso(NOW));
  assert.equal(sentPatch(entry, { ...lead, lastContactedAt: iso(NOW + 500) }, {}, NOW + 60_000).lastContactedAt, iso(NOW + 500));
  const plain = sentPatch(opened({ id: 1 }, {}), lead, {}, NOW);
  assert.equal(plain._logAction, 'اتبعتت رسالة واتساب');
  assert.equal('activityLogs' in plain, false);
});

test('a message to a buyer does not say the owner was contacted, and a campaign starts its wait', () => {
  assert.equal('lastContactedAt' in sentPatch(opened({ id: 'owner' }, { to: 'المشتري', contact: false, logs: ['x'] }), {}, {}, NOW), false);
  assert.equal(opened({ id: 'owner', name: 'المالك' }, { to: 'المشتري' }).name, 'المشتري');
  const p = sentPatch(opened({ id: 1 }, { contact: false, stamp: 'lastRetargeted', logs: ['حملة'] }), {}, {}, NOW + 5);
  assert.equal(p.lastRetargeted, iso(NOW));
  assert.equal('lastContactedAt' in p, false);
});

test('a viewing given a new time before the answer keeps it', () => {
  const sv = { visitDate: '2026-12-03', visitTime: '11:00', status: 'booked', taskId: 't' };
  const lead = { id: 1, name: 'عميل', siteVisit: sv };
  const entry = opened(lead, { viewing: { day: '2026-12-03', time: '11:00' }, step: 'sent' });
  const same = sentPatch(entry, lead, {}, NOW + 9);
  assert.equal(same.siteVisit.confirmSentAt, iso(NOW + 9));
  assert.equal(same.lastContactedAt, iso(NOW));
  const moved = sentPatch(entry, { ...lead, siteVisit: { ...sv, visitTime: '17:00' } }, {}, NOW + 9);
  assert.equal('siteVisit' in moved, false);
  assert.match(moved.activityLogs[0].action, /معاينة 2026-12-03/);
  // The message quoted an hour the booking had already left when it was opened
  const late = { ...lead, siteVisit: { ...sv, visitTime: '17:00' } };
  const stale = sentPatch(opened(late, { viewing: { day: '2026-12-03', time: '11:00' }, step: 'sent' }), late, {}, NOW + 9);
  assert.equal('siteVisit' in stale, false);
  assert.equal(stale.lastContactedAt, iso(NOW));
});

test('the first message to a new client, or to one waiting for an answer, counts as the reply to them', () => {
  const fresh = { id: 1, status: 'new', createdAt: iso(NOW - 9e5) };
  const waiting = { id: 1, lastContactedAt: iso(NOW - 9e8), lastInboundAt: iso(NOW - 9e5) };
  for (const lead of [fresh, waiting]) {
    const p = sentPatch(opened(lead, {}), lead, {}, NOW + 60_000);
    for (const field of Object.keys(firstContactPatch(lead, iso(NOW)) || { lastContactedAt: 1 })) assert.ok(p[field], field);
    assert.equal(p.lastContactedAt, iso(NOW));
  }
});

test('only an open WhatsApp task that is due is closed', () => {
  const t = (o) => ({ id: 'x', status: 'open', leadId: 1, kind: 'whatsapp', dueAt: '2026-12-01T09:00', ...o });
  assert.equal(dueWhatsAppTask([t({ kind: 'call' }), t({ dueAt: '2026-12-02' }), t({ status: 'done' }), t({ id: 'y' })], '1', '2026-12-01').id, 'y');
  assert.equal(dueWhatsAppTask([], 1, '2026-12-01'), null);
});
