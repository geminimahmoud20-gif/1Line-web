import test from 'node:test';
import assert from 'node:assert/strict';
import { pipelineCurves } from '../../src/utils/pipelineCurves.js';

test('every input merges at the midpoint between finance and HR, at the higher (smaller y) of the two', () => {
  const curves = pipelineCurves({
    inputs: [
      { x: 10, top: 100, color: 'red' },
      { x: 90, top: 120, color: 'green' },
    ],
    finance: { x: 30, top: 200, color: 'orange' },
    hr: { x: 70, top: 180, color: 'blue' },
    sales: { x: 50, bottom: 320 },
  });
  assert.equal(curves.length, 4); // 2 inputs + finance + hr
  const mergeX = (30 + 70) / 2; // 50
  const mergeY = Math.min(200, 180); // 180 - the higher of the two (smaller y is higher on screen)
  assert.equal(curves[0].d, `M10,100 C10,${(100 + mergeY) / 2} ${mergeX},${(100 + mergeY) / 2} ${mergeX},${mergeY}`);
  assert.equal(curves[0].color, 'red');
  assert.equal(curves[1].color, 'green');
  assert.match(curves[1].d, new RegExp(`${mergeX},${mergeY}$`));
});

test('finance and HR each merge into the sales card\'s own bottom-centre, keeping their own colour', () => {
  const curves = pipelineCurves({
    inputs: [],
    finance: { x: 30, top: 200, color: 'orange' },
    hr: { x: 70, top: 180, color: 'blue' },
    sales: { x: 50, bottom: 320 },
  });
  assert.equal(curves.length, 2);
  assert.equal(curves[0].d, `M30,200 C30,${(200 + 320) / 2} 50,${(200 + 320) / 2} 50,320`);
  assert.equal(curves[0].color, 'orange');
  assert.equal(curves[1].d, `M70,180 C70,${(180 + 320) / 2} 50,${(180 + 320) / 2} 50,320`);
  assert.equal(curves[1].color, 'blue');
});

test('returns nothing until finance, HR and sales have all been measured', () => {
  assert.deepEqual(pipelineCurves({ inputs: [{ x: 1, top: 1, color: 'red' }] }), []);
  assert.deepEqual(pipelineCurves({ inputs: [], finance: { x: 1, top: 1, color: 'a' }, hr: { x: 2, top: 2, color: 'b' } }), []);
});
