import test from 'node:test';
import assert from 'node:assert/strict';
import { announceNewLeads, announceIntake } from '../../src/utils/newLeadAlerts.js';

test('announceNewLeads waits for pending timestamp instead of permanently silencing the lead', () => {
  const now = Date.parse('2026-12-30T12:00:00Z');
  const messages = [];
  const toast = (msg) => messages.push(msg);

  // First snapshot: serverTimestamp not resolved yet
  announceNewLeads([{ id: 'pending-1', name: 'سلمى', _cloud: true, status: 'new' }], { now, toast });
  assert.equal(messages.length, 0);

  // Second snapshot: timestamp resolves now -> must alert!
  announceNewLeads([{ id: 'pending-1', name: 'سلمى', _cloud: true, status: 'new', createdAt: new Date(now - 5000).toISOString() }], { now, toast });
  assert.equal(messages.length, 1);
  assert.match(messages[0], /سلمى/);

  // Third snapshot: same lead -> must NOT re-alert
  announceNewLeads([{ id: 'pending-1', name: 'سلمى', _cloud: true, status: 'new', createdAt: new Date(now - 5000).toISOString() }], { now, toast });
  assert.equal(messages.length, 1);
});

test('announceNewLeads tolerates slight future clock skew (up to 5 minutes)', () => {
  const now = Date.parse('2026-12-30T12:00:00Z');
  const messages = [];
  const toast = (msg) => messages.push(msg);

  announceNewLeads([
    { id: 'skew-ok', name: 'كريم', _cloud: true, status: 'new', createdAt: new Date(now + 2 * 60_000).toISOString() },
    { id: 'skew-far', name: 'مستقبلي', _cloud: true, status: 'new', createdAt: new Date(now + 20 * 60_000).toISOString() }
  ], { now, toast });

  assert.equal(messages.length, 1);
  assert.match(messages[0], /كريم/);
});

test('announceIntake supports Firestore Timestamp objects in createdAt', () => {
  const now = Date.parse('2026-12-30T12:00:00Z');
  const messages = [];
  const toast = (msg) => messages.push(msg);

  announceIntake([
    { id: 'in-1', _kind: 'trade_ins', name: 'محمد', createdAt: { toMillis: () => now - 30_000 } }
  ], { now, toast });

  assert.equal(messages.length, 1);
  assert.match(messages[0], /محمد/);
});
