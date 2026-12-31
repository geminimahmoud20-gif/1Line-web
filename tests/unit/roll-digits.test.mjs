import test from 'node:test';
import assert from 'node:assert/strict';
import { rollCells, rollStrip } from '../../src/utils/rollDigits.js';

const ends = (from, to) => rollCells(from, to).map((c) => c.to).join('');

test('the cells always spell the final figure', () => {
  for (const [a, b] of [['', '1,250'], ['999', '1,000'], ['1,000', '7'], ['12%', '—'], ['—', '45%']]) assert.equal(ends(a, b), b);
});

test('digits line up from the right, and a new digit starts from zero', () => {
  assert.deepEqual(rollCells('95', '1,205').map((c) => c.from), ['0', ',', '0', '9', '5']);
});

test('a strip runs over every digit between the two, up or down', () => {
  assert.deepEqual(rollStrip({ from: '2', to: '5' }), { digits: [2, 3, 4, 5], up: true });
  assert.deepEqual(rollStrip({ from: '5', to: '3' }), { digits: [3, 4, 5], up: false });
});
