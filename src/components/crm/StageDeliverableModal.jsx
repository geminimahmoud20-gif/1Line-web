import { useState } from 'react';
import { AlertCircle, ArrowLeft, CheckCircle2, ShieldAlert, X } from 'lucide-react';

export default function StageDeliverableModal({
  isOpen,
  onClose,
  blockerInfo,
  lead,
  onOpenDeliverableAction,
  onCompleteDeliverable
}) {
  const [feedback, setFeedback] = useState('');
  const [offerAmount, setOfferAmount] = useState(() => String(lead?.writtenOffer?.amount || lead?.details?.budget || lead?.budget || lead?.propertyPrice || '').replace(/[^0-9]/g, ''));
  const [gate2Checked, setGate2Checked] = useState(Boolean(lead?.gate2Passed));
  const [executedPrice, setExecutedPrice] = useState(() => String(lead?.executedPrice || lead?.writtenOffer?.amount || lead?.details?.askingPrice || lead?.details?.budget || lead?.budget || lead?.propertyPrice || '').replace(/[^0-9]/g, ''));
  const [gate3Checked, setGate3Checked] = useState(Boolean(lead?.gate3Passed));
  const [errorMsg, setErrorMsg] = useState('');

  if (!isOpen || !blockerInfo) return null;

  const key = blockerInfo.deliverableKey;
  const isHighValue = key === 'founder_high_value_approval';
  const canQuickComplete = Boolean(onCompleteDeliverable) && [
    'site_visit_report',
    'gate2_and_written_offer',
    'gate3_and_executed_price',
    'seller_executed_price'
  ].includes(key);

  const handleQuickSubmit = (e) => {
    e.preventDefault();
    setErrorMsg('');
    const nowIso = new Date().toISOString();
    if (key === 'site_visit_report') {
      if (!feedback.trim()) {
        setErrorMsg('اكتب ملخص نتيجة المعاينة أو رأي العميل.');
        return;
      }
      onCompleteDeliverable(lead, key, {
        siteVisitReport: { date: nowIso.slice(0, 10), clientFeedback: feedback.trim(), completed: true },
        siteVisit: { ...(lead?.siteVisit || {}), completed: true, completedAt: nowIso },
        _logAction: `تقرير معاينة: ${feedback.trim()}`
      });
      onClose();
      return;
    }
    if (key === 'gate2_and_written_offer') {
      const amount = Number(String(offerAmount).replace(/[^0-9]/g, ''));
      if (!amount || amount <= 0) {
        setErrorMsg('أدخل قيمة عرض الشراء المكتوب.');
        return;
      }
      if (!gate2Checked) {
        setErrorMsg('يرجى تأكيد استيفاء بنود البوابة 2 (تأكيد السعر والتوفر ومذكرة العقار).');
        return;
      }
      onCompleteDeliverable(lead, key, {
        gate2Passed: true,
        writtenOffer: { amount, date: nowIso.slice(0, 10) },
        _logAction: `عرض شراء مكتوب (${amount.toLocaleString('en-US')} ج.م) + اعتماد البوابة 2`
      });
      onClose();
      return;
    }
    if (key === 'gate3_and_executed_price') {
      const price = Number(String(executedPrice).replace(/[^0-9]/g, ''));
      if (!price || price <= 0) {
        setErrorMsg('أدخل السعر المنفذ النهائي.');
        return;
      }
      if (!gate3Checked) {
        setErrorMsg('يرجى تأكيد استيفاء البوابة 3 القانونية وتوقيع العقد.');
        return;
      }
      onCompleteDeliverable(lead, key, {
        gate2Passed: true,
        writtenOffer: lead?.writtenOffer || { amount: price, date: nowIso.slice(0, 10) },
        gate3Passed: true,
        executedPrice: price,
        _logAction: `توقيع العقد والبوابة 3 · السعر المنفذ ${price.toLocaleString('en-US')} ج.م`
      });
      onClose();
      return;
    }
    if (key === 'seller_executed_price') {
      const price = Number(String(executedPrice).replace(/[^0-9]/g, ''));
      if (!price || price <= 0) {
        setErrorMsg('أدخل السعر المنفذ النهائي للبيع.');
        return;
      }
      onCompleteDeliverable(lead, key, {
        executedPrice: price,
        _logAction: `تسجيل السعر المنفذ للبيع: ${price.toLocaleString('en-US')} ج.م`
      });
      onClose();
    }
  };

  return (
    <div className="crm-modal-overlay" style={{
      position: 'fixed',
      inset: 0,
      backgroundColor: 'rgba(0, 0, 0, 0.75)',
      backdropFilter: 'blur(4px)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 'var(--ui-z-modal, 9999)',
      padding: '16px'
    }}>
      <div className="crm-modal-card" style={{
        backgroundColor: 'var(--crm-card)',
        color: 'var(--crm-ink)',
        borderRadius: '16px',
        border: '1px solid var(--crm-line)',
        width: '100%',
        maxWidth: '520px',
        boxShadow: 'var(--crm-shadow, 0 25px 50px -12px rgba(0, 0, 0, 0.5))',
        overflow: 'hidden'
      }}>
        {/* Header */}
        <div style={{
          padding: '20px 24px',
          borderBottom: '1px solid var(--crm-line)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          backgroundColor: isHighValue ? 'var(--crm-danger-soft)' : 'var(--crm-warn-soft)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            {isHighValue ? (
              <ShieldAlert size={24} style={{ color: 'var(--crm-danger)' }} />
            ) : (
              <AlertCircle size={24} style={{ color: 'var(--crm-warn)' }} />
            )}
            <div>
              <h3 style={{ margin: 0, fontSize: 'var(--crm-text-lg)', fontWeight: 'bold' }}>
                {isHighValue ? 'اعتماد المؤسس إلزامي (صفقة كبرى)' : 'المخرج الإلزامي للمرحلة مطلوب'}
              </h3>
              <p style={{ margin: 0, fontSize: 'var(--crm-text-xs)', color: 'var(--crm-muted)' }}>
                قواعد تشغيل 1Line OS — لا انتقال بدون مخرج موثّق
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--crm-muted)',
              cursor: 'pointer',
              padding: '4px'
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Content */}
        <form onSubmit={handleQuickSubmit}>
          <div style={{ padding: '24px' }}>
            <div style={{
              backgroundColor: 'var(--crm-subtle)',
              borderRadius: '12px',
              padding: '16px',
              border: '1px solid var(--crm-line)',
              marginBottom: '16px'
            }}>
              <div style={{ fontSize: 'var(--crm-text-sm)', fontWeight: 'bold', marginBottom: '8px', color: 'var(--crm-warn)' }}>
                ⚠️ سبب إيقاف الانتقال:
              </div>
              <p style={{ margin: 0, fontSize: 'var(--crm-text-sm)', lineHeight: 1.6 }}>
                {blockerInfo.missingDeliverable}
              </p>
            </div>

            {canQuickComplete && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '12px' }}>
                {key === 'site_visit_report' && (
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: 'var(--crm-text-sm)' }}>
                    <span>ملخص المعاينة ورأي العميل</span>
                    <textarea
                      rows={3}
                      value={feedback}
                      onChange={(e) => setFeedback(e.target.value)}
                      placeholder="مثال: العميل عاين الوحدة وأعجب بالموقع وطلب التفاوض على السعر..."
                      style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--crm-line)', background: 'var(--crm-bg)', color: 'var(--crm-ink)' }}
                    />
                  </label>
                )}

                {key === 'gate2_and_written_offer' && (
                  <>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: 'var(--crm-text-sm)' }}>
                      <span>قيمة عرض الشراء المكتوب (ج.م)</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        dir="ltr"
                        value={offerAmount}
                        onChange={(e) => setOfferAmount(e.target.value.replace(/[^0-9]/g, ''))}
                        placeholder="2500000"
                        style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--crm-line)', background: 'var(--crm-bg)', color: 'var(--crm-ink)' }}
                      />
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: 'var(--crm-text-sm)', cursor: 'pointer' }}>
                      <input type="checkbox" checked={gate2Checked} onChange={(e) => setGate2Checked(e.target.checked)} />
                      <span>تم استيفاء بنود البوابة 2 (تأكيد السعر والتوفر ومذكرة العقار)</span>
                    </label>
                  </>
                )}

                {(key === 'gate3_and_executed_price' || key === 'seller_executed_price') && (
                  <>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: 'var(--crm-text-sm)' }}>
                      <span>السعر المنفذ النهائي (ج.م)</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        dir="ltr"
                        value={executedPrice}
                        onChange={(e) => setExecutedPrice(e.target.value.replace(/[^0-9]/g, ''))}
                        placeholder="2400000"
                        style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid var(--crm-line)', background: 'var(--crm-bg)', color: 'var(--crm-ink)' }}
                      />
                    </label>
                    {key === 'gate3_and_executed_price' && (
                      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: 'var(--crm-text-sm)', cursor: 'pointer' }}>
                        <input type="checkbox" checked={gate3Checked} onChange={(e) => setGate3Checked(e.target.checked)} />
                        <span>تم توقيع العقد واستيفاء البوابة 3 القانونية</span>
                      </label>
                    )}
                  </>
                )}

                {errorMsg && (
                  <p style={{ margin: 0, color: 'var(--crm-danger)', fontSize: 'var(--crm-text-xs)' }}>{errorMsg}</p>
                )}
              </div>
            )}

            <div style={{ fontSize: 'var(--crm-text-xs)', color: 'var(--crm-muted)', lineHeight: 1.5 }}>
              <strong>تعليمات الدليل الرسمي:</strong> لضمان عدم ضياع الصفقات بين التأهيل والمعاينة، يفرض النظام استيفاء متطلبات كل مرحلة بدقة لإنشاء مهمة التسليم الآلية للقسم التالي.
            </div>
          </div>

          {/* Footer Actions */}
          <div style={{
            padding: '16px 24px',
            borderTop: '1px solid var(--crm-line)',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: '12px',
            backgroundColor: 'var(--crm-subtle)'
          }}>
            <button
              type="button"
              onClick={onClose}
              className="crm-btn crm-btn-ghost"
            >
              إلغاء الأمر
            </button>
            {canQuickComplete ? (
              <button type="submit" className="crm-btn crm-btn-primary" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                <CheckCircle2 size={16} />
                <span>حفظ المخرج ونقل المرحلة</span>
              </button>
            ) : onOpenDeliverableAction && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenDeliverableAction(lead, key);
                }}
                className="crm-btn crm-btn-primary"
                style={{
                  background: isHighValue ? 'var(--crm-danger)' : 'var(--crm-accent)',
                  color: 'var(--crm-on-dark)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px'
                }}
              >
                <span>استكمال المخرج الآن</span>
                <ArrowLeft size={16} />
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
