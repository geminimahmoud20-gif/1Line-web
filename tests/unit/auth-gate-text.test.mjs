import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gateText, isContactGate } from '../../src/utils/authGateText.js';

test('the screen says what the visitor asked for, not «activate an account»', () => {
  const wa = gateText('whatsapp', 'شقة $& الكورنيش');
  assert.equal(wa.button, 'كمّل على واتساب');
  assert.match(wa.body, /«شقة \$& الكورنيش»/);
  assert.match(gateText('call').button, /اتصل/);
  assert.ok(!gateText('call').body.includes('{t}'));
  for (const kind of ['whatsapp', 'call', 'favorite', 'compare', 'download', 'account', 'anything']) {
    for (const isAr of [true, false]) {
      const t = gateText(kind, 'X', isAr);
      for (const v of Object.values(t)) assert.ok(v && !v.includes('{t}') && !/تفعيل|Activat/.test(v), `${kind}: ${v}`);
    }
  }
  assert.deepEqual(['whatsapp', 'call', 'favorite'].map(isContactGate), [true, true, false]);
});
