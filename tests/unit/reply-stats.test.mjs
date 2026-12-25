import test from 'node:test';
import assert from 'node:assert/strict';
import { replyState, replyTally, rateText, shareText } from '../../src/utils/replyStats.js';

const NOW = Date.parse('2026-11-18T19:00:00Z'); // Wednesday 9 pm in Cairo: the end of a full office day
const MIN = 60_000;
const at = (minAgo) => new Date(NOW - minAgo * MIN).toISOString();
const lead = (o) => ({ status: 'new', createdAt: at(600), source: 'manual', ...o });

test('a client nobody answered counts as late once the promise has passed', () => {
  assert.equal(replyState(lead({}), NOW).state, 'waiting_late');
  assert.equal(replyState(lead({ createdAt: at(60) }), NOW).state, 'not_due');
  assert.equal(replyState(lead({ createdAt: at(60), source: 'ads' }), NOW).state, 'waiting_late', 'an ad client is promised 15 minutes');
  assert.equal(replyState(lead({ firstContactedAt: at(590) }), NOW).state, 'in_time');
  assert.equal(replyState(lead({ firstContactedAt: at(300) }), NOW).state, 'late');
});

test('what is not recorded is unknown, not late', () => {
  assert.equal(replyState(lead({ lastContactedAt: at(590) }), NOW).state, 'in_time', 'the first contact was no later than the last');
  assert.equal(replyState(lead({ lastContactedAt: at(5) }), NOW).state, 'unknown', 'the first may have been earlier');
  assert.equal(replyState(lead({ status: 'negotiating' }), NOW).state, 'unknown');
  assert.equal(replyState(lead({ firstContactedAt: at(700) }), NOW).state, 'unknown', 'contacted before being added');
});

test('2 answered in time and 8 never answered is 20%, not 100%', () => {
  const leads = [...Array(2)].map(() => lead({ firstContactedAt: at(590) })).concat([...Array(8)].map(() => lead({})));
  const t = replyTally(leads, NOW);
  assert.deepEqual([t.inTimePct, t.inTime, t.judged, t.replied, t.waitingLate], [20, 2, 10, 2, 8]);
});

test('a percentage always shows its count, and says when there is too little behind it', () => {
  assert.equal(rateText(9, 43), '21% (9 من 43)');
  assert.equal(rateText(1, 3), '33% (1 من 3 · بيانات قليلة)');
  assert.equal(rateText(0, 0), '—');
  assert.equal(shareText(9, 43, false), '9 of 43');
});
