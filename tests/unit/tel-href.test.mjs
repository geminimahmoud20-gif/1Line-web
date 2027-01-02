import test from 'node:test';
import assert from 'node:assert/strict';
import { telHref } from '../../src/utils/telHref.js';

test('an Egyptian mobile dials with one country code, however it was typed', () => {
  for (const typed of ['01500000000', '+20+201500000000', '00201500000000', '201500000000']) assert.equal(telHref(typed), 'tel:+201500000000');
});

test('other numbers dial as written, and a missing or masked one has no link', () => {
  assert.equal(telHref('+966 50 123 4567'), 'tel:+966501234567');
  assert.equal(telHref('093 1234567'), 'tel:0931234567');
  for (const none of ['', null, '010****0000', 'مفيش']) assert.equal(telHref(none), '');
});
