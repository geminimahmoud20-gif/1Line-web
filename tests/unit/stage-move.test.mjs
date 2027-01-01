import test from 'node:test';
import assert from 'node:assert/strict';
import { outcomeChoices, moveBlock, outcomeFields, undoPatches, saveStageMove } from '../../src/utils/stageMove.js';
import { outcomeEntry } from '../../src/utils/stageGate.js';
import { isNewOverdue } from '../../src/utils/pipelineCards.js';

const created = new Date(Date.now() - 5 * 86400000).toISOString();
const fresh = () => ({ id: 'x', name: 'عميل تجربة', status: 'new', createdAt: created, version: 3 });
const entry = () => outcomeEntry('reached', { uid: 'u', name: 'موظف' });

/** The CRM's save, small: applies the patch and writes the stage's history the way PropertiesContext does */
function crm(lead, { refuse = false } = {}) {
  const db = { lead, tasks: new Map(), writes: [] };
  return {
    db,
    onUpdateLead: async (_id, { _undo, _logAction, ...patch }) => {
      if (refuse) return false;
      db.writes.push({ _undo, ...patch });
      const history = patch.status && !(_undo && patch.stageHistory)
        ? { stageHistory: [...(db.lead.stageHistory || [{ s: db.lead.status, at: created }]), { s: patch.status, at: new Date().toISOString() }] } : {};
      db.lead = { ...db.lead, ...patch, ...(!_undo && !db.lead.firstContactedAt ? { firstContactedAt: new Date().toISOString() } : {}), ...history };
      return true;
    },
    latest: () => db.lead,
    addTask: async (t) => { const id = `t${db.tasks.size}`; db.tasks.set(id, t); return id; },
    removeTask: async (id) => db.tasks.delete(id)
  };
}
const move = (c, lead, e) => saveStageMove({ ...c, lead, entry: e, tasks: [{ title: 'a' }, null, { title: 'b' }], updates: { ...outcomeFields(lead, e), status: 'contacted', statusUpdatedAt: new Date().toISOString() } });

test('a move with nothing logged is stopped, for a manager too, and offers the outcomes that open the stage', () => {
  for (const isManager of [true, false]) assert.equal(moveBlock(fresh(), 'contacted', { isManager }).code, 'outcome');
  assert.ok(outcomeChoices(fresh(), 'contacted').includes('reached'));
  assert.deepEqual(outcomeChoices(fresh(), 'inactive'), ['no_answer', 'callback']);
  for (const to of ['contacted', 'site_visit', 'negotiating', 'inactive']) {
    for (const id of outcomeChoices(fresh(), to)) {
      const lead = { ...fresh(), ...outcomeFields(fresh(), outcomeEntry(id)) };
      assert.equal(moveBlock(lead, to).code, '', `${id} → ${to}`);
    }
  }
});

test('a refused move creates no task and says so', async () => {
  const c = crm(fresh(), { refuse: true });
  assert.equal(await move(c, fresh(), entry()), null);
  assert.equal(c.db.tasks.size, 0);
});

test('undo leaves the client as it was: late again, no outcome, no contact, no tasks', async () => {
  const c = crm(fresh());
  const saved = await move(c, fresh(), entry());
  assert.equal(c.db.tasks.size, 2);
  assert.equal(isNewOverdue(c.db.lead), false);
  assert.equal(await saved.undo(), true);
  const l = c.db.lead;
  assert.equal(l.status, 'new');
  assert.deepEqual(l.outcomes, []);
  for (const k of ['lastOutcome', 'lastActivityAt', 'lastContactedAt', 'firstContactedAt', 'statusUpdatedAt']) assert.equal(l[k], null, k);
  assert.deepEqual(l.stageHistory.map((h) => h.s), ['new']);
  assert.equal(isNewOverdue(l), true);
  assert.equal(c.db.tasks.size, 0);
});

test('with no outcome left the stage goes back first: the server refuses a stage change on a client without one', () => {
  const e = entry();
  const now = { ...fresh(), status: 'contacted', outcomes: [e] };
  const [first, second] = undoPatches(fresh(), now, e);
  assert.equal(first.status, 'new');
  assert.equal('outcomes' in first, false);
  assert.deepEqual(second.outcomes, []);
  assert.equal('status' in second, false);
});

test('undo keeps an outcome a colleague logged meanwhile, and the ones from before', () => {
  const before = { ...fresh(), outcomes: [{ id: 'no_answer', at: created }], lastOutcome: 'no_answer' };
  const e = entry();
  const theirs = { id: 'callback', at: new Date(Date.now() + 1000).toISOString() };
  const [only, none] = undoPatches(before, { ...before, status: 'contacted', outcomes: [...before.outcomes, e, theirs], lastOutcome: 'callback' }, e);
  assert.equal(none, null);
  assert.deepEqual(only.outcomes.map((o) => o.id), ['no_answer', 'callback']);
  assert.equal('lastOutcome' in only, false);
  const [alone] = undoPatches(before, { ...before, status: 'contacted', outcomes: [...before.outcomes, e], lastOutcome: 'reached' }, e);
  assert.equal(alone.lastOutcome, 'no_answer');
});

test('undo takes back the price filled in for the move, but not one a colleague corrected since', () => {
  const before = { ...fresh(), status: 'negotiating', outcomes: [entry()], siteVisit: { at: 'x' } };
  const written = { status: 'closed', executedPrice: 3_000_000, gate3Passed: true, siteVisit: { at: 'x', completed: true }, _logAction: 'z' };
  const [same] = undoPatches(before, { ...before, ...written, siteVisit: { completed: true, at: 'x' } }, null, written); // the server returns the keys in another order
  assert.equal(same.executedPrice, null);
  assert.equal(same.gate3Passed, null);
  assert.deepEqual(same.siteVisit, { at: 'x' });
  assert.equal('_logAction' in same, false);
  const [changed] = undoPatches(before, { ...before, ...written, executedPrice: 3_100_000 }, null, written);
  assert.equal('executedPrice' in changed, false);
});

test('an older move is not undone once the client has moved again', async () => {
  const c = crm(fresh());
  const saved = await move(c, fresh(), entry());
  c.db.lead = { ...c.db.lead, status: 'site_visit' };
  const writes = c.db.writes.length;
  assert.equal(await saved.undo(), 'moved');
  assert.equal(c.db.writes.length, writes);
});
