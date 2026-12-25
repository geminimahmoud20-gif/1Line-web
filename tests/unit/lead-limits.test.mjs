// What a salesperson may not do to a client. The same cases run against firestore.rules in tests/rules/lead-limits.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { leadChangeBlocked } from '../../src/utils/leadLimits.js';
import { LIMIT_CASES, ME } from './_lead-limits.mjs';

for (const c of LIMIT_CASES) {
  test(`${c.allowed ? 'may' : 'may not'}: ${c.name}`, () => {
    assert.equal(leadChangeBlocked(c.lead, c.change, ME, false) === null, c.allowed);
    assert.equal(leadChangeBlocked(c.lead, c.change, ME, true), null, 'a manager may');
  });
}
