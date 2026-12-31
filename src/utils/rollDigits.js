// The arithmetic behind components/ui/RollingText: which digits a figure passes through. tests/unit/roll-digits.test.mjs
const DIGIT = /\d/;

// Two texts lined up from the right (units under units): [{ from, to }], one per character of `to`
export const rollCells = (from, to) => [...to].map((ch, i) => {
  const old = from[from.length - (to.length - i)];
  return { to: ch, from: DIGIT.test(ch) ? (DIGIT.test(old || '') ? old : '0') : ch };
});

// The digits a cell passes through, top to bottom, and which way it travels
export const rollStrip = ({ from, to }) => {
  const [a, b] = [Number(from), Number(to)];
  const [lo, hi] = [Math.min(a, b), Math.max(a, b)];
  return { digits: Array.from({ length: hi - lo + 1 }, (_, k) => lo + k), up: b >= a };
};
