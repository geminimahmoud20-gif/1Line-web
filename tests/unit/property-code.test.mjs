import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unitDisplayCode, nextUnitCode } from '../../src/utils/propertyCode.js';

test('unitDisplayCode: shows the recorded unitCode when there is one', () => {
  assert.equal(unitDisplayCode({ id: 'prop-1766230591234', unitCode: 'P-42' }), 'P-42');
});

test('unitDisplayCode: a listing from before unitCode existed falls back to a short id', () => {
  assert.equal(unitDisplayCode({ id: 'prop-1766230591234' }), 'PROP-176');
  assert.equal(unitDisplayCode({}), '');
  assert.equal(unitDisplayCode(null), '');
});

test('nextUnitCode: starts at 1 with no existing codes', () => {
  assert.equal(nextUnitCode([]), 'P-1');
  assert.equal(nextUnitCode([{ id: 'p1' }, { id: 'p2' }]), 'P-1');
});

test('nextUnitCode: continues from the highest P-n in use, ignoring other formats', () => {
  const properties = [
    { id: 'p1', unitCode: 'P-3' },
    { id: 'p2', unitCode: 'P-11' },
    { id: 'p3', unitCode: 'P-7' },
    { id: 'p4', unitCode: 'SH-101' }, // hand-entered import code, not our sequence
    { id: 'p5' } // no code yet
  ];
  assert.equal(nextUnitCode(properties), 'P-12');
});
