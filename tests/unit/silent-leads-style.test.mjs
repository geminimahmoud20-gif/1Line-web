import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// A redesign of the tasks panel once dropped every rule of this list, and it showed as bare browser buttons
test('every class of the silent clients list has a rule in its own stylesheet', () => {
  const read = (f) => readFileSync(new URL(`../../src/components/crm/${f}`, import.meta.url), 'utf8');
  const jsx = read('SilentLeads.jsx');
  const css = read('silent-leads.css');
  assert.match(jsx, /import '\.\/silent-leads\.css'/);
  const used = new Set(jsx.match(/\btk-[a-z_-]+/g));
  assert.ok(used.size > 10);
  const bare = [...used].filter((c) => !new RegExp(`\\.${c}(?![a-z_-])`).test(css) && c !== 'tk-quick--flat' && c !== 'tk-link');
  assert.deepEqual(bare, []);
});
