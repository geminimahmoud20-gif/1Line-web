// =============================================================
//  Why a client has no (or few) matching listings, in words the salesperson can act on: which of his
//  conditions leaves the listings out, how far the closest one is, and the nearest listings with what is off
//  in each. Same rules as the matching itself (buyerMatch hardFit, the 20% stretch). Pure:
//  tests/unit/match-gap.test.mjs.
// =============================================================
import { hardFit, isKind, kindOf } from './buyerMatch.js';
import { paymentTerms, hasInstallmentPlan } from './paymentTerms.js';
import { areaNameOf } from './areaLookup.js';
import { parseMoney } from './crmLeadViews.js';
import { isOutsidePlace, placeNameOf } from './buyerRequest.js';
import { BUDGET_STRETCH } from './matchingEngine.js';

const STRETCH = BUDGET_STRETCH - 1;
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const pct = (r) => Math.max(1, Math.round(r * 100));

/** How far a listing is from what the client can pay: { ratio (0 = within), text } */
function moneyGap(p, a) {
  const terms = paymentTerms(p);
  const plan = hasInstallmentPlan(terms) ? terms : null;
  const price = parseMoney(p.price);
  const budget = parseMoney(a.budget);
  const down = parseMoney(a.down);
  const monthly = parseMoney(a.monthly);
  if (a.payment !== 'cash') {
    if (!down && !monthly && !budget) return { ratio: 0, text: '' };
    if (!plan) return down && price && price <= down ? { ratio: 0, text: '' } : { ratio: 2, text: 'كاش بس، من غير تقسيط' };
    if (down || monthly) {
      const overDown = down ? plan.down / down - 1 : 0;
      const overMonth = monthly ? plan.monthly / monthly - 1 : 0;
      const text = [
        overDown > 0 ? `المقدم ${fmt(plan.down)} ج.م، أعلى من اللي معاه بـ${fmt(plan.down - down)}` : '',
        overMonth > 0 ? `القسط ${fmt(plan.monthly)} ج.م شهرياً، أعلى من اللي حدده بـ${fmt(plan.monthly - monthly)}` : ''
      ].filter(Boolean).join('، و');
      return { ratio: Math.max(0, overDown, overMonth), text };
    }
  }
  const total = a.payment === 'cash' ? (price || plan?.total || 0) : (plan?.total || price);
  if (!budget || !total || total <= budget) return { ratio: 0, text: '' };
  return { ratio: total / budget - 1, text: `أعلى من ميزانيته بـ${pct(total / budget - 1)}%` };
}

/**
 * @param request  requestOf(client): { answers, removedAreas }
 * @param listings the live listings; `skip`: ids already matched, `dismissed`: ids set aside for this client
 * @returns {{ loaded: boolean, reasons: string[], nearest: { property, why: string }[] }}
 */
export function explainGap({ request, listings = [], areas = [], skip = [], dismissed = [], limit = 3 }) {
  const a = request.answers;
  if (!listings.length) return { loaded: false, reasons: [], nearest: [] };
  const kind = a.kind ? `«${kindOf(a.kind).ar}»` : 'عقار';
  const skipIds = new Set([...skip, ...dismissed].map(String));
  const ofKind = listings.filter((p) => !a.kind || isKind(p, a.kind));
  const reasons = [];
  if (!ofKind.length) return { loaded: true, reasons: [`مفيش ${kind} منشور دلوقتي خالص.`], nearest: [] };

  const outside = (a.areas || []).filter((id) => isOutsidePlace(id, areas));
  if (outside.length) reasons.push(`طالب ${outside.map((id) => placeNameOf(id, areas)).join('، ')}، ومفيش عقارات عندنا هناك.`);

  const rows = ofKind.filter((p) => !skipIds.has(String(p.id))).map((property) => {
    const hard = hardFit(property, a, areas, { stretch: STRETCH });
    const fails = ['budget', 'area', 'size'].filter((k) => !hard[k]);
    return { property, fails, gap: moneyGap(property, a) };
  });
  const only = (k) => rows.filter((r) => r.fails.length === 1 && r.fails[0] === k);

  const overBudget = only('budget').sort((x, y) => x.gap.ratio - y.gap.ratio);
  if (overBudget.length) {
    const best = overBudget[0];
    const where = (a.areas || []).length ? ' في مناطقه' : '';
    if (a.payment === 'cash') {
      reasons.push(`أقرب ${kind}${where} بـ${fmt(parseMoney(best.property.price))} ج.م، ${best.gap.text}. بنرشّح لحد ${pct(STRETCH)}% زيادة بس.`);
    } else {
      reasons.push(`أقرب ${kind}${where}: ${best.gap.text}.`);
    }
  }
  const elsewhere = only('area');
  if (elsewhere.length) {
    const names = [...new Set(elsewhere.map((r) => areaNameOf(r.property.areaKey, areas) || r.property.locationName_ar || '').filter(Boolean))].slice(0, 3);
    reasons.push(`${elsewhere.length === 1 ? 'فيه عقار واحد' : `فيه ${elsewhere.length} عقارات`} على قد ميزانيته، بس في منطقة تانية${names.length ? `: ${names.join('، ')}` : ''}.`);
  }
  const small = only('size');
  if (small.length) reasons.push(`${small.length === 1 ? 'فيه عقار واحد' : `فيه ${small.length} عقارات`} مناسبة لطلبه بس أصغر من ${fmt(parseMoney(a.minSize))} م².`);
  const weak = rows.filter((r) => !r.fails.length);
  if (weak.length) reasons.push(`${weak.length === 1 ? 'فيه عقار واحد' : `فيه ${weak.length} عقارات`} جوه طلبه، بس التوافق أقل من 70%.`);
  if (dismissed.length) reasons.push(`${dismissed.length === 1 ? 'فيه عقار' : `فيه ${dismissed.length} عقارات`} متعلّم عليها «مش مناسب» للعميل ده.`);
  if (!reasons.length && rows.length) reasons.push(`مفيش ${kind} يجمع بين ميزانيته ومنطقته${parseMoney(a.minSize) ? ' والمساحة' : ''}.`);

  const nearest = rows
    .sort((x, y) => x.fails.length - y.fails.length || x.gap.ratio - y.gap.ratio)
    // Half as much again as he can pay is no longer «close»; the single closest one is always worth knowing
    .filter((r, i) => i === 0 || r.gap.ratio <= 0.5)
    .slice(0, limit)
    .map(({ property, fails, gap }) => ({
      property,
      why: [
        gap.text,
        fails.includes('area') ? 'في منطقة تانية' : '',
        fails.includes('size') ? `${property.size} م²، أصغر من المطلوب` : '',
        fails.length ? '' : 'التوافق أقل من 70%'
      ].filter(Boolean).join('، ')
    }));
  return { loaded: true, reasons, nearest };
}
