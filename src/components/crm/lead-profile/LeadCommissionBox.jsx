import { useState } from 'react';
import { Coins, Plus, Undo2 } from 'lucide-react';
import { Badge, Button, Input, Meter, Select, useConfirm } from '../../ui';
import { leadCommission, defaultPctFor, LEGAL_FEE_PER_MILLION, SELLER_COMMISSION_PCT } from '../../../utils/commission';
import { buildPayment, cairoDay, collectionOf, PAY_METHODS } from '../../../utils/commissionCollected';
import useCommissionPayments from '../../../hooks/useCommissionPayments';
import { toLatinDigits } from '../../../utils/latinDigits';
import './lead-commission.css';

const money = (n) => Number(n || 0).toLocaleString('en-US');
const digits = (v) => toLatinDigits(String(v ?? '')).replace(/[^\d.]/g, '');
const whole = (v) => digits(v).replace(/\..*/, '').slice(0, 12);
const WHY = {
  offline: ['التحصيل بيتسجّل والنت شغال بس', 'Payments are recorded online only'],
  forbidden: ['حسابك مالوش صلاحية تسجيل التحصيل', 'Your account cannot record payments'],
  error: ['ماتسجّلش، جرّب تاني', 'Not saved, try again']
};

/** What was paid of this deal's commission: the bar, the payments, and the form for finance */
function Collected({ lead, isAr, canRecord, me, triggerToast }) {
  const L = (ar, en) => (isAr ? ar : en);
  const confirm = useConfirm();
  const { payments, ready, failed, busy, add, undo } = useCommissionPayments(true);
  const [form, setForm] = useState(null); // { id, amount, method, paidAt, note }
  const [error, setError] = useState('');
  const c = collectionOf(lead, payments);
  const field = (k) => (e) => { setError(''); setForm((f) => ({ ...f, [k]: k === 'amount' ? whole(e.target.value) : e.target.value })); };
  const start = () => setForm({ id: `com-${crypto.randomUUID()}`, amount: c.remaining ? String(c.remaining) : '', method: 'cash', paidAt: cairoDay(), note: '' });

  const save = async (e) => {
    e.preventDefault();
    if (busy) return;
    const { record, error: bad } = buildPayment({ lead, ...form, actor: me });
    if (bad) { setError(bad); return; }
    const res = await add(form.id, record);
    if (!res.ok) { setError(L(...(WHY[res.reason] || WHY.error))); return; }
    setForm(null);
    triggerToast?.(L(`اتسجّل تحصيل ${money(record.amount)} ج.م`, `Recorded ${money(record.amount)} EGP`), 'success');
  };
  const cancel = async (p) => {
    const ok = await confirm({
      title: L(`تلغي تحصيل ${money(p.amount)} ج.م؟`, `Void ${money(p.amount)} EGP?`),
      message: L('مش هيتحسب، وهيفضل ظاهر إنه اتلغى ومين لغاه.', 'It stops counting and stays on record as voided.'),
      confirmLabel: L('ألغيه', 'Void it'), tone: 'danger'
    });
    if (!ok) return;
    const res = await undo(p.id, me.name);
    if (!res.ok) triggerToast?.(L(...(WHY[res.reason] || WHY.error)), 'error');
  };

  if (failed) return <p className="crm-ld__hint">{L('ماقدرناش نجيب التحصيل دلوقتي.', 'Payments could not be loaded.')}</p>;
  if (!ready) return <p className="crm-ld__hint">{L('بنجيب التحصيل…', 'Loading payments…')}</p>;
  return (
    <section className="lcb-paid" aria-label={L('المتحصّل من العمولة', 'Commission collected')}>
      <div className="lcb-paid__head">
        <h4>{L('المتحصّل', 'Collected')}</h4>
        <Badge tone={{ none: 'neutral', part: 'warning', full: 'success', over: 'info' }[c.status]}>
          {{ none: L('التحصيل مش مسجّل', 'Nothing recorded'), part: L(`باقي ${money(c.remaining)} ج.م`, `${money(c.remaining)} EGP left`), full: L('اتحصّلت كلها', 'Fully collected'), over: L('أكتر من العمولة المحسوبة', 'Above the commission') }[c.status]}
        </Badge>
      </div>
      {c.payments.length > 0 && c.due > 0 && <Meter value={Math.min(100, Math.round((c.collected / c.due) * 100))} tone={c.status === 'part' ? 'warning' : 'success'} label={L(`${money(c.collected)} من ${money(c.due)} ج.م`, `${money(c.collected)} of ${money(c.due)} EGP`)} valueText={`${Math.round((c.collected / c.due) * 100)}%`} />}
      {c.payments.length > 0 && (
        <ul className="lcb-list">
          {c.payments.map((p) => (
            <li key={p.id}>
              <strong><bdi>{money(p.amount)} {L('ج.م', 'EGP')}</bdi></strong>
              <span>{[PAY_METHODS.find((m) => m.id === p.method)?.[isAr ? 'ar' : 'en'], new Date(p.paidAt).toLocaleDateString(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }), p.createdByName, p.note].filter(Boolean).join(' · ')}</span>
              {canRecord && <Button variant="ghost" size="sm" icon={<Undo2 size={14} aria-hidden="true" />} disabled={busy} onClick={() => cancel(p)}>{L('إلغاء', 'Void')}</Button>}
            </li>
          ))}
        </ul>
      )}
      {canRecord && !form && <Button variant="secondary" size="sm" icon={<Plus size={16} aria-hidden="true" />} onClick={start}>{L('سجّل تحصيل', 'Record a payment')}</Button>}
      {canRecord && form && (
        <form className="lcb-form" onSubmit={save}>
          <Input label={L('المبلغ (ج.م)', 'Amount (EGP)')} inputMode="numeric" required value={form.amount ? money(form.amount) : ''} onChange={field('amount')} hint={c.due > 0 && Number(form.amount) > c.remaining ? L('أكتر من الباقي', 'More than what is left') : undefined} />
          <Input label={L('يوم التحصيل', 'Paid on')} type="date" required max={cairoDay()} value={form.paidAt} onChange={field('paidAt')} />
          <Select label={L('الطريقة', 'Method')} value={form.method} onChange={field('method')} options={PAY_METHODS.map((m) => ({ value: m.id, label: isAr ? m.ar : m.en }))} />
          <Input label={L('ملاحظة (اختياري)', 'Note (optional)')} value={form.note} maxLength={300} onChange={field('note')} />
          {error && <p className="lcb-error" role="alert">{error}</p>}
          <div className="crm-ld__row">
            <Button type="submit" size="sm" disabled={busy}>{L('احفظ التحصيل', 'Save payment')}</Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => { setForm(null); setError(''); }}>{L('إلغاء', 'Cancel')}</Button>
          </div>
        </form>
      )}
    </section>
  );
}

/** Deal value and commission for one client; the team can set the agreed value and rate, finance records what was paid. */
export default function LeadCommissionBox({ lead, isAr, onUpdateLead, canSeeMoney = false, canRecordMoney = false, me = {}, triggerToast }) {
  const L = (ar, en) => (isAr ? ar : en);
  const c = leadCommission(lead);
  const sidePct = defaultPctFor(lead);
  // A won deal is worth the price in its contract: that is the figure to correct then
  const won = lead.status === 'closed';
  const key = won ? 'executedPrice' : 'dealValue';
  const saved = lead[key] ? String(lead[key]) : '';
  const [value, setValue] = useState(saved);
  const [pct, setPct] = useState(lead.commissionPct ? String(lead.commissionPct) : '');
  const dirty = value !== saved || pct !== (lead.commissionPct ? String(lead.commissionPct) : '');
  const pctNum = Number(pct);
  const pctBad = pct !== '' && !(pctNum > 0 && pctNum <= 20);

  const save = () => {
    if (pctBad) return;
    onUpdateLead(lead.id, { [key]: value ? Number(value) : null, commissionPct: pct ? pctNum : null }, lead.version);
  };

  return (
    <details className="crm-ld__block crm-ld__fold" open={won || undefined}>
      <summary className="crm-ld__fold-sum"><Coins size={16} aria-hidden="true" />{L('العمولة', 'Commission')}{c.gross ? <small className="crm-ld__fold-hint">{`${money(c.gross)} ${L('ج.م', 'EGP')}`}</small> : null}</summary>
      <dl className="crm-ld__facts">
        <div><dt>{won && lead.executedPrice ? L('السعر في العقد', 'Contract price') : L('قيمة الصفقة', 'Deal value')}</dt><dd>{c.value ? `${money(c.value)} ${L('ج.م', 'EGP')}` : '—'}</dd></div>
        <div><dt>{won ? L('العمولة المستحقة', 'Commission due') : L('العمولة لو اتقفلت', 'Commission if it closes')}</dt><dd>{c.commission ? `${money(c.commission)} ${L('ج.م', 'EGP')}` : '—'} <small>({c.pct}%)</small></dd></div>
        <div><dt>{L('المراجعة القانونية', 'Legal review')}</dt><dd>{c.legal ? `${money(c.legal)} ${L('ج.م', 'EGP')}` : '—'} <small>({L(`${LEGAL_FEE_PER_MILLION} ج لكل مليون`, `${LEGAL_FEE_PER_MILLION} per million`)})</small></dd></div>
        {!won && <div><dt>{L('المتوقع بالمرحلة', 'Weighted by stage')}</dt><dd>{c.weighted ? `${money(c.weighted)} ${L('ج.م', 'EGP')}` : '—'} <small>({Math.round(c.probability * 100)}%)</small></dd></div>}
      </dl>
      {canSeeMoney && <Collected lead={lead} isAr={isAr} canRecord={canRecordMoney} me={me} triggerToast={triggerToast} />}
      {onUpdateLead && (
        <div className="crm-ld__commission-edit">
          <Input
            label={won ? L('السعر في العقد', 'Contract price') : L('القيمة المتفق عليها', 'Agreed value')}
            hint={L('فاضي = السعر المطلوب أو الميزانية', 'Empty = asking price or budget')}
            inputMode="numeric"
            value={value ? money(value) : ''}
            onChange={(e) => setValue(whole(e.target.value))}
          />
          <Input
            label={L('نسبة العمولة %', 'Commission %')}
            hint={L(`فاضي = ${sidePct}% (${sidePct === SELLER_COMMISSION_PCT ? 'مالك' : 'مشتري'})`, `Empty = ${sidePct}%`)}
            error={pctBad ? L('من 0.1 لـ 20', '0.1 to 20') : undefined}
            inputMode="decimal"
            value={pct}
            onChange={(e) => setPct(digits(e.target.value).slice(0, 5))}
          />
          <Button size="sm" variant="secondary" disabled={!dirty || pctBad} onClick={save}>{L('احفظ', 'Save')}</Button>
        </div>
      )}
    </details>
  );
}
