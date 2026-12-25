import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkStageChange } from '../../src/utils/stageGate.js';
import { dealValue } from '../../src/utils/commission.js';
import { handoverFields } from '../../api/_handover-core.js';

const at = '2026-12-25T10:00:00.000Z';
const lead = (over = {}) => ({ status: 'negotiating', stageHistory: [{ s: 'negotiating', at: '2026-12-20T10:00:00.000Z' }], outcomes: [{ id: 'agreed', at }], ...over });

test('a client who never gave a budget closes on the price in the contract', () => {
  assert.equal(checkStageChange(lead(), { status: 'closed' }).code, 'value');
  assert.equal(checkStageChange(lead(), { status: 'closed', executedPrice: 2000000 }).ok, true);
  assert.equal(checkStageChange(lead({ writtenOffer: { amount: 1900000 } }), { status: 'closed' }).ok, true);
});

test('a deal closed on a written offer earns commission on it, not zero', () => {
  assert.equal(dealValue({ status: 'closed', writtenOffer: { amount: 1900000 } }), 1900000);
  assert.equal(dealValue({ status: 'closed', executedPrice: 2000000, writtenOffer: { amount: 1900000 } }), 2000000);
  assert.equal(dealValue({ status: 'negotiating', writtenOffer: { amount: 1900000 }, budget: 2500000 }), 2500000);
});

test('when someone leaves, a booked viewing no longer promises the client that person', () => {
  const from = { uid: 'a', name: 'سارة', desk: 'A' };
  const booked = { status: 'site_visit', siteVisit: { visitDate: '2026-12-26', status: 'booked', agentName: 'سارة' } };
  assert.equal(handoverFields(booked, from, { uid: 'b', name: 'كريم', desk: 'A' }).siteVisit.agentName, 'كريم');
  assert.equal(handoverFields(booked, from, null).siteVisit.agentName, '');
  assert.equal(handoverFields({ ...booked, siteVisit: { ...booked.siteVisit, status: 'done' } }, from, null).siteVisit, undefined);
});
