import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../src/${p}`, import.meta.url), 'utf8');

// The light needs both halves: the hook says where the mouse is, the style sheet draws it on the same cards
test('the cards the light follows are the same in the hook and in the style sheet', () => {
  const cards = read('hooks/useScreenMotion.js').match(/const CARDS = '([^']+)'/)[1];
  const css = read('components/crm/crm-motion.css');
  const lists = [...css.matchAll(/:is\((\.ui-card, [^)]+)\)/g)].map((m) => m[1]);
  assert.ok(lists.length >= 4);
  for (const list of lists) assert.equal(list, cards);
});

test('nothing in the CRM motion plays on paper or for someone who asked for less motion', () => {
  const css = read('components/crm/crm-motion.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const outside = css.replace(/@keyframes[^\n]+/g, '').split('@media')[0];
  assert.doesNotMatch(outside, /animation|transition/);
  for (const [, query] of css.matchAll(/@media ([^{]+)\{/g)) assert.match(query, /screen.*prefers-reduced-motion: no-preference/);
});
