import { useId, useState } from 'react';
import { AlertCircle, FolderOpen, ShieldAlert } from 'lucide-react';
import { parseMoney } from '../../utils/crmLeadViews';
import { shortMoney } from '../../utils/pipelineCards';
import { Button, Input, Modal, Textarea } from '../ui';
import { cx } from '../ui/cx';
import './stage-deliverable.css';

const TITLES = {
  founder_high_value_approval: 'الصفقة دي محتاجة اعتماد المؤسس',
  site_visit_report: 'اكتب تقرير المعاينة الأول',
  gate2_and_written_offer: 'سجّل عرض الشراء المكتوب',
  gate3_and_executed_price: 'سجّل العقد والسعر النهائي',
  seller_executed_price: 'سجّل سعر البيع النهائي'
};
const digits = (v) => v.replace(/[^0-9]/g, '');
const inWords = (v) => (Number(v) >= 1000 ? `${shortMoney(Number(v), true)} ج.م` : undefined);

function Confirm({ checked, onChange, error, children }) {
  return (
    <div>
      <label className="sdm__check">
        <input type="checkbox" checked={checked} aria-invalid={error ? true : undefined} onChange={(e) => onChange(e.target.checked)} />
        <span>{children}</span>
      </label>
      {error && <p className="sdm__error" role="alert">{error}</p>}
    </div>
  );
}

/** What a stage needs before a client can enter it: filled in here when it can be, else from the client's file */
export default function StageDeliverableModal({
  isOpen,
  onClose,
  blockerInfo,
  lead,
  onOpenDeliverableAction,
  onCompleteDeliverable
}) {
  const [feedback, setFeedback] = useState('');
  const [offerAmount, setOfferAmount] = useState(() => String(parseMoney(lead?.writtenOffer?.amount || lead?.details?.budget || lead?.budget || lead?.propertyPrice) || ''));
  const [gate2Checked, setGate2Checked] = useState(Boolean(lead?.gate2Passed));
  const [executedPrice, setExecutedPrice] = useState(() => String(parseMoney(lead?.executedPrice || lead?.writtenOffer?.amount || lead?.details?.askingPrice || lead?.details?.budget || lead?.budget || lead?.propertyPrice) || ''));
  const [gate3Checked, setGate3Checked] = useState(Boolean(lead?.gate3Passed));
  const [errorMsg, setErrorMsg] = useState('');

  const formId = useId();

  if (!isOpen || !blockerInfo) return null;

  const edit = (set, value) => { setErrorMsg(''); set(value); };

  const key = blockerInfo.deliverableKey;
  const isHighValue = key === 'founder_high_value_approval';
  const canQuickComplete = Boolean(onCompleteDeliverable) && [
    'site_visit_report',
    'gate2_and_written_offer',
    'gate3_and_executed_price',
    'seller_executed_price'
  ].includes(key);

  const unchecked = key === 'gate2_and_written_offer' ? !gate2Checked : key === 'gate3_and_executed_price' && !gate3Checked;
  const amountMissing = !(Math.round(parseMoney(key === 'gate2_and_written_offer' ? offerAmount : executedPrice)) > 0);
  const priceError = errorMsg && amountMissing ? errorMsg : '';
  const checkError = errorMsg && !amountMissing && unchecked ? errorMsg : '';

  const handleQuickSubmit = (e) => {
    e.preventDefault();
    setErrorMsg('');
    const nowIso = new Date().toISOString();
    if (key === 'site_visit_report') {
      if (!feedback.trim()) {
        setErrorMsg('اكتب ملخص نتيجة المعاينة أو رأي العميل.');
        return;
      }
      onClose(); // before: completing this one may open the next requirement
      onCompleteDeliverable(lead, key, {
        siteVisitReport: { date: nowIso.slice(0, 10), clientFeedback: feedback.trim(), completed: true },
        siteVisit: { ...(lead?.siteVisit || {}), completed: true, completedAt: nowIso },
        _logAction: `تقرير معاينة: ${feedback.trim()}`
      });
      return;
    }
    if (key === 'gate2_and_written_offer') {
      const amount = Math.round(parseMoney(offerAmount));
      if (!amount || amount <= 0) {
        setErrorMsg('أدخل قيمة عرض الشراء المكتوب.');
        return;
      }
      if (!gate2Checked) {
        setErrorMsg('يرجى تأكيد استيفاء بنود البوابة 2 (تأكيد السعر والتوفر ومذكرة العقار).');
        return;
      }
      onClose();
      onCompleteDeliverable(lead, key, {
        gate2Passed: true,
        writtenOffer: { amount, date: nowIso.slice(0, 10) },
        _logAction: `عرض شراء مكتوب (${amount.toLocaleString('en-US')} ج.م) + اعتماد البوابة 2`
      });
      return;
    }
    if (key === 'gate3_and_executed_price') {
      const price = Math.round(parseMoney(executedPrice));
      if (!price || price <= 0) {
        setErrorMsg('أدخل السعر المنفذ النهائي.');
        return;
      }
      if (!gate3Checked) {
        setErrorMsg('يرجى تأكيد استيفاء البوابة 3 القانونية وتوقيع العقد.');
        return;
      }
      onClose();
      onCompleteDeliverable(lead, key, {
        gate2Passed: true,
        writtenOffer: lead?.writtenOffer || { amount: price, date: nowIso.slice(0, 10) },
        gate3Passed: true,
        executedPrice: price,
        _logAction: `توقيع العقد والبوابة 3 · السعر المنفذ ${price.toLocaleString('en-US')} ج.م`
      });
      return;
    }
    if (key === 'seller_executed_price') {
      const price = Math.round(parseMoney(executedPrice));
      if (!price || price <= 0) {
        setErrorMsg('أدخل السعر المنفذ النهائي للبيع.');
        return;
      }
      onClose();
      onCompleteDeliverable(lead, key, {
        executedPrice: price,
        _logAction: `تسجيل السعر المنفذ للبيع: ${price.toLocaleString('en-US')} ج.م`
      });
    }
  };

  const canOpenFile = !canQuickComplete && Boolean(onOpenDeliverableAction);

  return (
    <Modal
      open
      onClose={onClose}
      title={TITLES[key] || 'ناقص خطوة قبل النقل'}
      description={lead?.name}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>إلغاء</Button>
          {canQuickComplete && <Button type="submit" form={formId}>احفظ وانقل المرحلة</Button>}
          {canOpenFile && <Button icon={<FolderOpen size={18} aria-hidden="true" />} onClick={() => { onClose(); onOpenDeliverableAction(lead, key); }}>افتح ملف العميل</Button>}
        </>
      )}
    >
      <form id={formId} className="sdm" onSubmit={handleQuickSubmit} noValidate>
        <p className={cx('sdm__why', isHighValue && 'is-high')}>
          {isHighValue ? <ShieldAlert size={18} aria-hidden="true" /> : <AlertCircle size={18} aria-hidden="true" />}
          <span>{blockerInfo.missingDeliverable}</span>
        </p>
        {canQuickComplete && key === 'site_visit_report' && (
          <Textarea label="ملخص المعاينة ورأي العميل" rows={3} value={feedback} error={errorMsg} placeholder="مثال: عجبه الموقع، وطلب يتفاوض على السعر" onChange={(e) => edit(setFeedback, e.target.value)} />
        )}
        {canQuickComplete && key === 'gate2_and_written_offer' && (
          <>
            <Input label="قيمة عرض الشراء المكتوب (ج.م)" inputMode="numeric" dir="ltr" value={offerAmount} error={priceError} hint={inWords(offerAmount)} placeholder="2500000" onChange={(e) => edit(setOfferAmount, digits(e.target.value))} />
            <Confirm checked={gate2Checked} onChange={(v) => edit(setGate2Checked, v)} error={checkError}>أكّدت السعر والتوفر ومذكرة العقار (البوابة 2)</Confirm>
          </>
        )}
        {canQuickComplete && (key === 'gate3_and_executed_price' || key === 'seller_executed_price') && (
          <>
            <Input label="السعر المنفذ النهائي (ج.م)" inputMode="numeric" dir="ltr" value={executedPrice} error={priceError} hint={inWords(executedPrice)} placeholder="2400000" onChange={(e) => edit(setExecutedPrice, digits(e.target.value))} />
            {key === 'gate3_and_executed_price' && <Confirm checked={gate3Checked} onChange={(v) => edit(setGate3Checked, v)} error={checkError}>العقد اتوقّع والبوابة 3 القانونية مستوفاة</Confirm>}
          </>
        )}
      </form>
    </Modal>
  );
}
