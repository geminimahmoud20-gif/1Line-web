import { useMemo, useState } from 'react';
import { ClipboardList, ChevronDown } from 'lucide-react';
import { Button } from '../../ui';
import { areaListLoaded } from '../../../utils/areasData';
import { isKnownArea, placeAreas } from '../../../utils/areaLookup';
import { KINDS, FAMILY_SIZES, purposesFor, cleanAnswers, kindOf } from '../../../utils/buyerMatch';
import { requestOf, isOutsidePlace, placeNameOf, missingInRequest, validateInstallmentPlan, validateCashBudget } from '../../../utils/buyerRequest';
import './lead-request.css';

const DELIVERY = [
  { id: '', ar: 'مش فارقة', en: 'Any' },
  { id: 'now', ar: 'مستعجل (جاهز)', en: 'Ready now' },
  { id: 'wait', ar: 'ممكن يستنى', en: 'Can wait' }
];

const formFromAnswers = (a) => ({
  kind: a.kind || '',
  areas: a.areas || [],
  anyArea: Boolean(a.anyArea),
  payment: a.payment === 'installments' ? 'installments' : 'cash',
  budget: a.budget || '',
  down: a.down || '',
  monthly: a.monthly || '',
  minSize: a.minSize || '',
  family: a.family || '',
  delivery: a.delivery || '',
  purpose: a.purpose || ''
});

/**
 * «طلب العميل»: what the client is looking for, written by the advisor (kind, areas, budget or down payment and
 * installment, size, rooms, handover, purpose). The matching reads it for the alerts, the matching screen and this
 * client's list, so the more of it is filled in, the closer the listings. Saved in details.matchAnswers.
 */
export default function LeadRequestEditor({ lead, areas: allAreas = [], isAr, onUpdateLead, triggerToast }) {
  const L = (ar, en) => (isAr ? ar : en);
  const { answers: current, removedAreas } = useMemo(() => requestOf(lead, allAreas), [lead, allAreas]);
  const gaps = missingInRequest(current);
  const [open, setOpen] = useState(gaps.length > 0);
  const [form, setForm] = useState(() => formFromAnswers(current));
  const [busy, setBusy] = useState(false);

  const areas = useMemo(() => placeAreas(allAreas), [allAreas]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const toggleArea = (id) => setForm((f) => ({ ...f, anyArea: false, areas: f.areas.includes(id) ? f.areas.filter((x) => x !== id) : [...f.areas, id].slice(0, 8) }));
  const kind = form.kind ? kindOf(form.kind) : null;
  const num = (v) => String(v || '').replace(/[^\d.]/g, '');

  const save = async () => {
    if (busy || !onUpdateLead) return;
    if (form.payment === 'installments') {
      const instCheck = validateInstallmentPlan({ down: form.down, monthly: form.monthly, isAr });
      if (!instCheck.ok) {
        triggerToast?.(instCheck.message, 'error');
        return;
      }
    } else {
      const cashCheck = validateCashBudget({ budget: form.budget, isAr });
      if (!cashCheck.ok) {
        triggerToast?.(cashCheck.message, 'error');
        return;
      }
    }
    setBusy(true);
    const clean = cleanAnswers({ ...form, areas: areaListLoaded(allAreas) ? form.areas.filter((id) => isKnownArea(id, allAreas) || isOutsidePlace(id, allAreas)) : form.areas, budget: num(form.budget), down: num(form.down), monthly: num(form.monthly), minSize: num(form.minSize), priorities: lead.details?.matchAnswers?.priorities || [] });
    // `advisor`: written by hand, so what is left empty is «not asked yet», not «any»
    await onUpdateLead(lead.id, { details: { ...(lead.details || {}), matchAnswers: { ...clean, advisor: true } }, lastActivityAt: new Date().toISOString() }, lead.version);
    setBusy(false);
    triggerToast?.(L('اتحفظ طلب العميل، والترشيحات اتحدّثت', 'Request saved; matches updated'), 'success');
  };

  return (
    <section className="lre" aria-labelledby="lre-title">
      <button type="button" className="lre__head" onClick={() => setOpen((v) => !v)} aria-expanded={open} id="lre-title">
        <ClipboardList size={16} aria-hidden="true" />
        <strong>{L('طلب العميل', 'Client request')}</strong>
        {gaps.length > 0
          ? <span className="lre__gap">{L(`ناقص: ${gaps.join('، ')}`, `Missing: ${gaps.length}`)}</span>
          : <span className="lre__ok">{L('مكتمل', 'Complete')}</span>}
        <ChevronDown size={16} aria-hidden="true" className={open ? 'is-open' : ''} />
      </button>
      {open && (
        <div className="lre__body">
          <p className="lre__hint">{L('اكتب اللي العميل قاله. كل ما الطلب أدق، الترشيحات أقرب والتنبيه بيوصل للعميل الصح.', 'The more exact the request, the closer the matches.')}</p>
          <label className="lre__field">
            <span>{L('نوع العقار', 'Kind')}</span>
            <select value={form.kind} onChange={set('kind')}>
              <option value="">{L('لسه مش محدد', 'Not set')}</option>
              {KINDS.map((k) => <option key={k.id} value={k.id}>{k.ar}</option>)}
            </select>
          </label>
          <fieldset className="lre__field">
            <legend>{L('المنطقة (اختار واحدة أو أكتر)', 'Areas')}</legend>
            {removedAreas.length > 0 && (
              <p className="lre__warn">{L('المنطقة اللي كانت متسجّلة اتشالت من القايمة، فمش بنحسبها. اسأله واختار منطقة من دول.', 'His saved area is no longer in the list, so it is not counted. Pick a current one.')}</p>
            )}
            <div className="lre__chips">
              <button type="button" className={form.anyArea ? 'is-on' : ''} aria-pressed={form.anyArea} onClick={() => setForm((f) => ({ ...f, anyArea: !f.anyArea, areas: [] }))}>{L('أي منطقة', 'Any area')}</button>
              {form.areas.filter((id) => isOutsidePlace(id, allAreas)).map((id) => (
                <button key={id} type="button" className="is-on" aria-pressed="true" onClick={() => toggleArea(id)}>{placeNameOf(id, allAreas, isAr)}</button>
              ))}
              {areas.map((a) => (
                <button key={a.id} type="button" className={form.areas.includes(a.id) ? 'is-on' : ''} aria-pressed={form.areas.includes(a.id)} onClick={() => toggleArea(a.id)}>
                  {isAr ? (a.name_ar || a.label_ar) : (a.name_en || a.name_ar)}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="lre__seg" role="group" aria-label={L('طريقة الدفع', 'Payment')}>
            <button type="button" className={form.payment === 'cash' ? 'is-on' : ''} aria-pressed={form.payment === 'cash'} onClick={() => setForm((f) => ({ ...f, payment: 'cash' }))}>{L('كاش', 'Cash')}</button>
            <button type="button" className={form.payment === 'installments' ? 'is-on' : ''} aria-pressed={form.payment === 'installments'} onClick={() => setForm((f) => ({ ...f, payment: 'installments' }))}>{L('تقسيط', 'Installments')}</button>
          </div>
          {form.payment === 'cash' ? (
            <label className="lre__field"><span>{L('الميزانية (≥ 1,000,000 بمعدل 100,000)', 'Budget (≥ 1M, step 100k)')}</span><input inputMode="numeric" value={form.budget} onChange={set('budget')} placeholder="1000000" /></label>
          ) : (
            <div className="lre__two">
              <label className="lre__field"><span>{L('أقصى مقدم (≥ 250,000)', 'Max down (≥ 250,000)')}</span><input inputMode="numeric" value={form.down} onChange={set('down')} placeholder="250000" /></label>
              <label className="lre__field"><span>{L('القسط الشهري (25,000 ومضاعفاتها)', 'Monthly (25k multiples)')}</span><input inputMode="numeric" value={form.monthly} onChange={set('monthly')} placeholder="25000" /></label>
            </div>
          )}
          <div className="lre__two">
            <label className="lre__field"><span>{L('أقل مساحة (م²)', 'Min size (m²)')}</span><input inputMode="numeric" value={form.minSize} onChange={set('minSize')} placeholder="100" /></label>
            {(!kind || kind.home) && (
              <label className="lre__field">
                <span>{L('عدد الأفراد', 'Family size')}</span>
                <select value={form.family} onChange={set('family')}>
                  <option value="">{L('مش محدد', 'Not set')}</option>
                  {FAMILY_SIZES.map((f) => <option key={f.id} value={f.id}>{f.ar}</option>)}
                </select>
              </label>
            )}
          </div>
          <div className="lre__two">
            <label className="lre__field">
              <span>{L('الاستلام', 'Handover')}</span>
              <select value={form.delivery} onChange={set('delivery')}>{DELIVERY.map((d) => <option key={d.id} value={d.id}>{d.ar}</option>)}</select>
            </label>
            <label className="lre__field">
              <span>{L('الغرض', 'Purpose')}</span>
              <select value={form.purpose} onChange={set('purpose')}>
                <option value="">{L('مش محدد', 'Not set')}</option>
                {purposesFor(form.kind || 'residential').map((p) => <option key={p.id} value={p.id}>{p.ar}</option>)}
              </select>
            </label>
          </div>
          <Button size="sm" onClick={save} disabled={busy || !onUpdateLead}>{busy ? L('بيحفظ…', 'Saving…') : L('احفظ الطلب', 'Save request')}</Button>
        </div>
      )}
    </section>
  );
}
