import test from 'node:test';
import assert from 'node:assert/strict';
import { officeElapsedMs, isOfficeOpen, OFFICE_DAY_MS } from '../../src/utils/officeTime.js';
import { OFFICE_HOURS, OFFICE_HOLIDAYS } from '../../src/config/siteConfig.js';
import { waitingMs, replyClockMs, isReplyLate, escalationLevel } from '../../src/utils/crmLeadViews.js';
import { replyState } from '../../src/utils/replyStats.js';

// December 2026: Cairo is UTC+2. The office opens 13:00–21:00, closed Friday (the 25th)
const at = (s, zone = '+02:00') => Date.parse(`${s}:00${zone}`);
const H = 3600_000;
const M = 60_000;

test('only office hours count: nights and Fridays are free', () => {
  assert.equal(OFFICE_DAY_MS, 8 * H);
  assert.equal(officeElapsedMs(at('2026-12-23T14:00'), at('2026-12-23T16:30')), 2.5 * H);
  assert.equal(officeElapsedMs(at('2026-12-22T23:00'), at('2026-12-23T12:59')), 0, 'overnight');
  assert.equal(officeElapsedMs(at('2026-12-22T20:50'), at('2026-12-23T13:05')), 15 * M, 'across a night');
  assert.equal(officeElapsedMs(at('2026-12-24T20:50'), at('2026-12-26T13:05')), 15 * M, 'across a Friday');
  assert.equal(officeElapsedMs(at('2026-12-25T10:00'), at('2026-12-25T23:00')), 0, 'all of it on Friday');
  assert.equal(officeElapsedMs(at('2026-12-01T00:00'), at('2026-12-29T00:00')), 24 * 8 * H, 'four weeks are 24 working days');
  assert.equal(officeElapsedMs(at('2026-12-23T16:00'), at('2026-12-23T14:00')), 0);
  assert.equal(officeElapsedMs(0, at('2026-12-23T14:00')), 0);
});

test('a holiday is free, and one that falls on a Friday is not taken off twice', () => {
  const from = at('2026-12-22T20:50');
  assert.equal(officeElapsedMs(from, at('2026-12-24T13:05'), ['2026-12-23']), 15 * M);
  assert.equal(officeElapsedMs(at('2026-12-23T14:00'), at('2026-12-23T18:00'), ['2026-12-23']), 0);
  assert.equal(officeElapsedMs(at('2026-12-24T20:50'), at('2026-12-26T13:05'), ['2026-12-25']), 15 * M);
});

test('the official holidays in the settings are real days, in order, and stop the clock', () => {
  for (const d of OFFICE_HOLIDAYS) assert.equal(new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10), d);
  assert.deepEqual(OFFICE_HOLIDAYS, [...new Set(OFFICE_HOLIDAYS)].sort());
  assert.equal(isOfficeOpen(at('2027-01-07T15:00')), false, 'Christmas, a Thursday');
  assert.equal(isOfficeOpen(at('2026-10-06T15:00', '+03:00')), true, 'in 2026 the 6 October holiday was moved');
  assert.equal(isOfficeOpen(at('2026-10-08T15:00', '+03:00')), false, 'to Thursday the 8th');
  assert.equal(officeElapsedMs(at('2027-01-06T20:50'), at('2027-01-09T13:05')), 15 * M, 'Wednesday night to Saturday');
});

test('open or closed right now', () => {
  const open = (s) => isOfficeOpen(at(s));
  assert.deepEqual(['2026-12-23T12:59', '2026-12-23T13:00', '2026-12-23T20:59', '2026-12-23T21:00', '2026-12-25T15:00'].map(open), [false, true, true, false, false]);
});

test('Cairo summer time is followed', () => {
  assert.equal(officeElapsedMs(at('2026-07-01T12:30', '+03:00'), at('2026-07-01T13:10', '+03:00')), 10 * M);
  assert.equal(officeElapsedMs(at('2026-07-01T20:30', '+03:00'), at('2026-07-01T22:00', '+03:00')), 30 * M);
});

test('it agrees with counting minute by minute', () => {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', hourCycle: 'h23' });
  const openAt = (t) => {
    const p = Object.fromEntries(fmt.formatToParts(t).map((x) => [x.type, x.value]));
    return !OFFICE_HOURS.closedDays.includes(p.weekday) && !OFFICE_HOLIDAYS.includes(`${p.year}-${p.month}-${p.day}`) && Number(p.hour) >= OFFICE_HOURS.open && Number(p.hour) < OFFICE_HOURS.close;
  };
  for (const start of [at('2026-04-20T09:17'), at('2026-10-26T18:43'), at('2026-12-24T19:01')]) { // both clock changes, a holiday, and Fridays
    let open = 0;
    for (let i = 0; i < 9 * 24 * 60; i += 1) {
      if (i % 997 === 0) assert.equal(officeElapsedMs(start, start + i * M), open * M, new Date(start + i * M).toISOString());
      if (openAt(start + i * M)) open += 1;
    }
  }
});

test('a client who writes on Thursday night is late on Saturday, not on Friday', () => {
  const ad = { status: 'new', source: 'ads', createdAt: new Date(at('2026-12-24T23:00')).toISOString() };
  const other = { ...ad, source: 'manual' };
  const friday = at('2026-12-25T18:00');
  assert.equal(isReplyLate(ad, friday), false);
  assert.equal(escalationLevel(ad, friday), 0);
  assert.equal(replyState(ad, friday).state, 'not_due');
  assert.equal(waitingMs(ad, friday), 19 * H, 'the badge still shows how long the client has really waited');
  assert.equal(replyClockMs(ad, at('2026-12-26T13:10')), 10 * M);
  assert.equal(isReplyLate(ad, at('2026-12-26T13:16')), true);
  assert.equal(isReplyLate(other, at('2026-12-26T14:59')), false);
  assert.equal(isReplyLate(other, at('2026-12-26T15:01')), true);
  assert.equal(escalationLevel(ad, at('2026-12-26T15:01')), 2, 'an ad client goes to the manager after two office hours');
  assert.equal(escalationLevel(other, at('2026-12-26T20:59')), 1);
  assert.equal(escalationLevel(other, at('2026-12-27T13:01')), 2, 'the rest after a working day');
});

test('a reply before the office opens is in time and counts as a reply', () => {
  const s = replyState({ status: 'contacted', source: 'ads', createdAt: at('2026-12-24T23:00'), firstContactedAt: at('2026-12-26T11:00') }, at('2026-12-26T18:00'));
  assert.deepEqual(s, { state: 'in_time', ms: 1 });
});
