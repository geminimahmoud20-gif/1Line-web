import test from 'node:test';
import assert from 'node:assert/strict';
import { egyptMobile } from '../../src/utils/egyptMobile.js';
import { formatPhoneNumber } from '../../src/utils/crmNoteSanitizer.js';
import { formatWhatsAppPhone } from '../../src/utils/matchingEngine.js';
import { phoneKey, phoneMatchesQuery } from '../../src/utils/crmLeadViews.js';
import { toFullPhone } from '../../src/utils/contactValidation.js';

const SAME = ['01500000000', '1500000000', '201500000000', '+201500000000', '00201500000000', '+2001500000000', '+20+201500000000',
  '+2000201500000000', '+20 150 000 0000', '٠١٥٠٠٠٠٠٠٠٠'];

test('every way an Egyptian mobile was written is one number: shown, opened in WhatsApp and matched', () => {
  for (const v of SAME) {
    assert.equal(egyptMobile(v), '01500000000', v);
    assert.equal(formatPhoneNumber(v), '01500000000', v);
    assert.equal(formatWhatsAppPhone(v), '201500000000', v);
    assert.equal(phoneKey(v), '01500000000', v);
  }
});

test('a Gulf number, a landline and a masked number are left as they are', () => {
  for (const v of ['+966501234567', '0932300000', '0150•••0000', '015****0000', '', null]) assert.equal(egyptMobile(v), '', String(v));
  assert.equal(formatPhoneNumber('+966501234567'), '+966501234567');
  assert.equal(formatWhatsAppPhone('+966501234567'), '966501234567');
});

test('search finds a client stored with the code twice', () => {
  assert.equal(phoneMatchesQuery('+20+201500000000', '01500000000'), true);
  assert.equal(phoneMatchesQuery('+20+201500000000', '0150000'), true);
  assert.equal(phoneMatchesQuery('+20+201500000000', '0111'), false);
});

test('a number pasted with its code does not get a second one', () => {
  for (const v of ['01500000000', '201500000000', '+201500000000']) assert.equal(toFullPhone(v, '+20'), '+201500000000');
});
