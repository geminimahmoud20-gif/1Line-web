// A client's request from the site is accepted whatever stage the page names. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { asVisitorLead } from '../../src/utils/visitorLead.js';
import { sanitizePublicLead } from '../../api/_lead-core.js';
import { eligible } from '../../api/_assign-core.js';
import { waitingMs } from '../../src/utils/crmLeadViews.js';
import { foldIncomingLead } from '../../src/utils/dedupePlan.js';
import { siteLead, HOT_REQUESTS } from './_site-lead.mjs';

const savedAsNew = (r) => {
  assert.equal(r.ok, true, r.error);
  assert.equal(r.lead.status, 'new');
  assert.deepEqual(r.lead.stageHistory.map((h) => h.s), ['new']);
};

for (const hot of HOT_REQUESTS) {
  test(`${hot.type}: the server saves it, waiting for a first reply and for an owner`, () => {
    const r = sanitizePublicLead(siteLead(hot));
    savedAsNew(r);
    assert.equal(r.lead.type, hot.type);
    assert.equal(r.contact.phone, '+201097531864');
    const stored = { ...r.lead, createdAt: new Date(Date.now() - 60_000).toISOString() };
    assert.equal(eligible(stored), true, 'auto-assign takes it');
    assert.ok(waitingMs(stored) > 0, 'the reply clock runs');
  });
}

test('any later form from the same browser, folded into the booking there, is saved too', () => {
  const booking = siteLead({ ...HOT_REQUESTS[0], id: 'lead-1' });
  for (const later of [{ type: 'account' }, { type: 'buyer' }, HOT_REQUESTS[1]]) {
    const fold = foldIncomingLead(booking, siteLead({ ...later, id: 'lead-2' }));
    assert.notEqual(fold.lead.status, 'new', 'the browser copy keeps the further stage');
    savedAsNew(sanitizePublicLead(fold.lead));
  }
});

test('a stage nobody but the team may set is not taken from the form', () => {
  savedAsNew(sanitizePublicLead(siteLead({ status: 'closed', stageHistory: [{ s: 'closed', at: 'x' }] })));
});

test('asVisitorLead keeps when the request was made, and never trusts a bad time', () => {
  const now = '2026-12-24T22:00:00.000Z';
  assert.equal(asVisitorLead({ timestamp: '2026-12-20T10:00:00.000Z' }, now).stageHistory[0].at, '2026-12-20T10:00:00.000Z');
  assert.equal(asVisitorLead({ timestamp: { a: 1 } }, now).stageHistory[0].at, now);
  assert.equal(asVisitorLead({ timestamp: 'أمس' }, now).stageHistory[0].at, now);
});
