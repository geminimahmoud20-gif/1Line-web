// Pure geometry for DecisionPipelineMap's connecting lines: given where each card already measured
// itself on screen (plain {x, top, bottom} points — no DOM here), works out the curve every input
// merges upward through, and the two that carry finance/HR up into the single sales output.
// Kept pure and separate from the component specifically so it's unit-testable without a browser
// or jsdom: tests/unit/pipeline-curves.test.mjs.

/** A smooth river-merge curve from (x1,y1) up to (x2,y2). */
const mergeCurve = (x1, y1, x2, y2) => `M${x1},${y1} C${x1},${(y1 + y2) / 2} ${x2},${(y1 + y2) / 2} ${x2},${y2}`;

/**
 * @param {{x:number, top:number, color:string}[]} inputs - every bottom-tier card (stock + each department)
 * @param {{x:number, top:number, color:string}} finance
 * @param {{x:number, top:number, color:string}} hr
 * @param {{x:number, bottom:number}} sales
 * @returns {{d:string, color:string}[]} one curve per input merging into the fuel row, then finance/HR merging into sales
 */
export function pipelineCurves({ inputs = [], finance, hr, sales }) {
  if (!finance || !hr || !sales) return [];
  const mergeX = (finance.x + hr.x) / 2;
  const fuelY = Math.min(finance.top, hr.top);
  const curves = inputs.map((inp) => ({ d: mergeCurve(inp.x, inp.top, mergeX, fuelY), color: inp.color }));
  curves.push({ d: mergeCurve(finance.x, finance.top, sales.x, sales.bottom), color: finance.color });
  curves.push({ d: mergeCurve(hr.x, hr.top, sales.x, sales.bottom), color: hr.color });
  return curves;
}
