import { useState, useRef, useEffect } from 'react';
import { X, FileText, Download, Send, Building2, User, Loader2 } from 'lucide-react';
import { trackEvent } from '../../utils/visitorTracker';
import { getDynamicPhone, openWhatsAppSafely } from '../../utils/founderCmsData';
import { BRAND } from '../../config/siteConfig';
import useBodyScrollLock from '../../hooks/useBodyScrollLock';
import './ContractStudioModal.app.css';

/**
 * ContractStudioModal Component
 * Enterprise Real Estate Reservation Agreement & Contract Generator for CRM admins.
 */
export default function ContractStudioModal({
  isOpen,
  onClose,
  leads = [],
  properties = [],
  lang = 'ar',
  triggerToast = () => {}
}) {
  const isAr = lang === 'ar';
  useBodyScrollLock(isOpen);
  const mouseDownOnBackdropRef = useRef(false);

  const [selectedLeadId, setSelectedLeadId] = useState('');
  const [selectedPropertyId, setSelectedPropertyId] = useState('');
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);

  const [formData, setFormData] = useState(() => ({
    // Starts empty: a contract must never go out with a sample buyer or unit.
    // Buyer phone comes from the lead, never the company hotline.
    buyerName: '',
    buyerPhone: '',
    buyerNationalId: '',
    buyerAddress: '',
    propertyTitle: '',
    propertyLocation: '',
    propertySize: 0,
    propertyPrice: 0,
    // What was actually paid and the transfer's own reference: typed in, never made up
    depositAmount: 0,
    paymentMethod: 'InstaPay (إنستاباي)',
    transactionRef: ''
  }));

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !isGeneratingPdf) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, isGeneratingPdf]);

  if (!isOpen) return null;

  // Auto-fill from selected Lead
  const handleLeadSelect = (e) => {
    const leadId = e.target.value;
    setSelectedLeadId(leadId);
    if (!leadId) return;

    const lead = leads.find((l) => l.id === leadId);
    if (lead) {
      setFormData((prev) => ({
        ...prev,
        buyerName: lead.name || prev.buyerName,
        buyerPhone: lead.phone || prev.buyerPhone,
        buyerNationalId: lead.nationalId || prev.buyerNationalId
      }));
    }
  };

  // Auto-fill from selected Property
  const handlePropertySelect = (e) => {
    const propId = e.target.value;
    setSelectedPropertyId(propId);
    if (!propId) return;

    const prop = properties.find((p) => p.id === propId);
    if (prop) {
      setFormData((prev) => ({
        ...prev,
        propertyTitle: isAr ? prop.title_ar : prop.title_en,
        propertyLocation: isAr ? prop.locationName_ar : prop.locationName_en,
        propertySize: prop.size || prev.propertySize,
        propertyPrice: prop.price || prev.propertyPrice
      }));
    }
  };

  const handleGeneratePdf = async () => {
    if (!formData.buyerName.trim() || !formData.propertyTitle.trim() || !formData.propertyPrice) {
      triggerToast(isAr ? 'اختار العميل والوحدة (أو اكتب الاسم والوحدة والسعر) قبل إصدار العقد' : 'Pick the client and the unit (or fill name, unit and price) first', 'error');
      return;
    }
    if (!(Number(formData.depositAmount) > 0)) {
      triggerToast(isAr ? 'اكتب مبلغ جدية الحجز اللي اتدفع' : 'Enter the deposit that was paid', 'error');
      return;
    }
    // Opened during the click so the popup blocker lets it through; the form is written into it
    const printWindow = window.open('', '_blank');
    setIsGeneratingPdf(true);
    try {
      const { generateReservationContractPdf } = await import('../../utils/contractPdfGenerator');
      await generateReservationContractPdf({
        buyerName: formData.buyerName,
        buyerPhone: formData.buyerPhone,
        buyerNationalId: formData.buyerNationalId,
        buyerAddress: formData.buyerAddress,
        property: {
          id: selectedPropertyId || 'PROP-CUSTOM',
          title_ar: formData.propertyTitle,
          title_en: formData.propertyTitle,
          locationName_ar: formData.propertyLocation,
          locationName_en: formData.propertyLocation,
          size: formData.propertySize,
          price: formData.propertyPrice
        },
        depositAmount: formData.depositAmount,
        paymentMethod: formData.paymentMethod,
        transactionRef: formData.transactionRef.trim()
      }, printWindow);

      triggerToast(isAr ? 'اتعمل نموذج الحجز. راجعه قانونياً قبل التوقيع' : 'Reservation form generated. Have it reviewed before signing.', 'success');
      trackEvent('crm_contract_pdf_generated', { buyerName: formData.buyerName, price: formData.propertyPrice });
    } catch (err) {
      console.error(err);
      try { printWindow?.close(); } catch { /* already closed */ }
      triggerToast(err?.message === 'popup-blocked'
        ? (isAr ? 'المتصفح منع فتح الاستمارة. اسمح بالنوافذ المنبثقة للموقع وجرّب تاني.' : 'The browser blocked the form. Allow pop-ups and try again.')
        : (isAr ? 'حدث خطأ أثناء إنشاء العقد' : 'Failed to generate agreement'), 'error');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const getRawWhatsappMessage = () => (
    `🏢 ${BRAND.name_ar}\n` +
    `مرحباً أستاذ / ${formData.buyerName}\n` +
    `تم إصدار استمارة وعقد حجز وحدتكم العقارية وسند الاستلام المبدئي:\n` +
    `• الوحدة: ${formData.propertyTitle}\n` +
    `• الموقع: ${formData.propertyLocation}\n` +
    `• إجمالي الثمن: ${(Number(formData.propertyPrice) || 0).toLocaleString('en-US')} ج.م\n` +
    `• مبلغ جدية الحجز: ${(Number(formData.depositAmount) || 0).toLocaleString('en-US')} ج.م (${formData.paymentMethod})\n` +
    (formData.transactionRef.trim() ? `• رقم العملية: ${formData.transactionRef.trim()}\n` : '') +
    `📞 للاستفسار والتواصل مع الإدارة القانونية: ${getDynamicPhone()}`
  );

  const handleSendWhatsApp = () => {
    if (!formData.buyerName.trim() || !formData.propertyTitle.trim()) {
      triggerToast(isAr ? 'يرجى إدخال اسم المشتري واسم الوحدة قبل إرسال العقد' : 'Please fill buyer name and property title', 'error');
      return;
    }
    openWhatsAppSafely(getRawWhatsappMessage(), formData.buyerPhone);
  };

  return (
    <div
      className="track-modal-backdrop"
      onMouseDown={(e) => { mouseDownOnBackdropRef.current = e.target === e.currentTarget; }}
      onClick={(e) => {
        if (e.target === e.currentTarget && mouseDownOnBackdropRef.current && !isGeneratingPdf) {
          onClose();
        }
      }}
    >
      <div
        className="deposit-modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="contract-studio-title"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '640px', width: '94%' }}
      >
        <button type="button" className="modal-close-btn" onClick={onClose} aria-label={isAr ? 'إغلاق' : 'Close'}>
          <X size={20} />
        </button>

        {/* Modal Header */}
        <div className="deposit-modal-header">
          <div className="deposit-icon-glow" style={{ background: 'var(--gradient-gold)' }}>
            <FileText size={24} style={{ color: 'var(--crm-ink)' }} />
          </div>
          <div>
            <h3 id="contract-studio-title">{isAr ? 'نماذج الحجز المبدئي' : 'Preliminary reservation forms'}</h3>
            <p>{isAr ? 'استمارة حجز مبدئي بالعربي تتطبع أو تتحفظ PDF للمراجعة والتوقيع. مش عقد نهائي، ويُفضَّل يراجعه محامي قبل التوقيع.' : 'A preliminary reservation form to review and sign. Not a final contract; have a lawyer review it.'}</p>
          </div>
        </div>

        <div className="deposit-modal-body" style={{ maxHeight: '70vh', overflowY: 'auto' }}>
          {/* Fast Auto-Fill Selectors Row */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '16px' }}>
            <div className="form-group-item">
              <label style={{ fontSize: 'var(--crm-text-sm)', fontWeight: 700 }}>{isAr ? 'اختر العميل (تعبئة تلقائية)' : 'Select Lead'}</label>
              <select 
                value={selectedLeadId} 
                onChange={handleLeadSelect}
                style={{ width: '100%', padding: '8px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--crm-line)', background: 'var(--crm-card)' }}
              >
                <option value="">{isAr ? '-- اختر عميل من الـ CRM --' : '-- Choose from CRM --'}</option>
                {leads.map((l) => (
                  <option key={l.id} value={l.id}>{l.name} ({l.phone})</option>
                ))}
              </select>
            </div>

            <div className="form-group-item">
              <label style={{ fontSize: 'var(--crm-text-sm)', fontWeight: 700 }}>{isAr ? 'اختر العقار (تعبئة تلقائية)' : 'Select Property'}</label>
              <select 
                value={selectedPropertyId} 
                onChange={handlePropertySelect}
                style={{ width: '100%', padding: '8px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--crm-line)', background: 'var(--crm-card)' }}
              >
                <option value="">{isAr ? '-- اختر عقار من الكتالوج --' : '-- Choose Property --'}</option>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>{isAr ? p.title_ar : p.title_en} ({p.price.toLocaleString('en-US')} ج.م)</option>
                ))}
              </select>
            </div>
          </div>

          {/* Detailed Form */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {/* Buyer Details */}
            <div style={{ background: 'var(--crm-subtle)', padding: '12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--crm-line)' }}>
              <strong style={{ fontSize: 'var(--crm-text-sm)', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px', color: 'var(--crm-ink)' }}>
                <User size={14} />
                <span>{isAr ? 'بيانات المشتري والحاجز' : 'Buyer Information'}</span>
              </strong>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <input
                  type="text"
                  placeholder={isAr ? 'اسم العميل بالكامل' : 'Full Name'}
                  value={formData.buyerName}
                  onChange={(e) => setFormData({ ...formData, buyerName: e.target.value })}
                  style={{ padding: '8px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--crm-line)' }}
                />

                <input
                  type="text"
                  placeholder={isAr ? 'رقم الهاتف / الواتساب' : 'Phone'}
                  value={formData.buyerPhone}
                  onChange={(e) => setFormData({ ...formData, buyerPhone: e.target.value })}
                  style={{ padding: '8px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--crm-line)' }}
                />

                <input
                  type="text"
                  placeholder={isAr ? 'الرقم القومي (14 رقم)' : 'National ID'}
                  value={formData.buyerNationalId}
                  onChange={(e) => setFormData({ ...formData, buyerNationalId: e.target.value })}
                  style={{ padding: '8px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--crm-line)' }}
                />

                <input
                  type="text"
                  placeholder={isAr ? 'محل الإقامة / العنوان' : 'Address'}
                  value={formData.buyerAddress}
                  onChange={(e) => setFormData({ ...formData, buyerAddress: e.target.value })}
                  style={{ padding: '8px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--crm-line)' }}
                />
              </div>
            </div>

            {/* Property & Financial Details */}
            <div style={{ background: 'var(--crm-subtle)', padding: '12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--crm-line)' }}>
              <strong style={{ fontSize: 'var(--crm-text-sm)', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px', color: 'var(--crm-ink)' }}>
                <Building2 size={14} />
                <span>{isAr ? 'بيانات الوحدة والماليات' : 'Property & Pricing'}</span>
              </strong>

              <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: '8px', marginBottom: '8px' }}>
                <input
                  type="text"
                  placeholder={isAr ? 'اسم ومواصفات الوحدة' : 'Property Title'}
                  value={formData.propertyTitle}
                  onChange={(e) => setFormData({ ...formData, propertyTitle: e.target.value })}
                  style={{ padding: '8px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--crm-line)' }}
                />

                <input
                  type="text"
                  placeholder={isAr ? 'المنطقة والمدينة' : 'Location'}
                  value={formData.propertyLocation}
                  onChange={(e) => setFormData({ ...formData, propertyLocation: e.target.value })}
                  style={{ padding: '8px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--crm-line)' }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
                <div>
                  <label style={{ fontSize: 'var(--crm-text-xs)', color: 'var(--crm-muted)' }}>{isAr ? 'إجمالي الثمن (ج.م)' : 'Total Price'}</label>
                  <input
                    type="number"
                    value={formData.propertyPrice}
                    onChange={(e) => setFormData({ ...formData, propertyPrice: parseInt(e.target.value) || 0 })}
                    style={{ width: '100%', padding: '8px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--crm-line)' }}
                  />
                </div>

                <div>
                  <label style={{ fontSize: 'var(--crm-text-xs)', color: 'var(--crm-muted)' }}>{isAr ? 'مبلغ جدية الحجز (ج.م)' : 'Deposit (EGP)'}</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    placeholder={isAr ? 'المبلغ اللي اتدفع' : 'Amount paid'}
                    value={formData.depositAmount || ''}
                    onChange={(e) => setFormData({ ...formData, depositAmount: parseInt(e.target.value) || 0 })}
                    style={{ width: '100%', padding: '8px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--crm-line)' }}
                  />
                </div>

                <div>
                  <label style={{ fontSize: 'var(--crm-text-xs)', color: 'var(--crm-muted)' }}>{isAr ? 'طريقة الدفع' : 'Payment Method'}</label>
                  <select
                    value={formData.paymentMethod}
                    onChange={(e) => setFormData({ ...formData, paymentMethod: e.target.value })}
                    style={{ width: '100%', padding: '8px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--crm-line)', background: 'var(--crm-card)' }}
                  >
                    <option value="InstaPay (إنستاباي)">InstaPay (إنستاباي)</option>
                    <option value="Vodafone Cash (فودافون كاش)">Vodafone Cash (فودافون كاش)</option>
                    <option value="تحويل بنكي رسمي">تحويل بنكي رسمي</option>
                    <option value="سداد نقدي بمقر الشركة">سداد نقدي بمقر الشركة</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="csm-txn-ref" style={{ fontSize: 'var(--crm-text-xs)', color: 'var(--crm-muted)' }}>{isAr ? 'رقم العملية (من إيصال التحويل، لو فيه)' : 'Transfer reference (if any)'}</label>
                  <input
                    id="csm-txn-ref"
                    dir="ltr"
                    value={formData.transactionRef}
                    onChange={(e) => setFormData({ ...formData, transactionRef: e.target.value.slice(0, 60) })}
                    style={{ width: '100%', padding: '8px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--crm-line)' }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '18px' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleGeneratePdf}
              disabled={isGeneratingPdf}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
            >
              {isGeneratingPdf ? (
                <>
                  <Loader2 size={16} className="spin-animation" />
                  <span>{isAr ? 'جاري تجهيز العقد...' : 'Generating PDF...'}</span>
                </>
              ) : (
                <>
                  <Download size={16} />
                  <span>{isAr ? 'اطبع / احفظ استمارة الحجز' : 'Print / save reservation form'}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleSendWhatsApp}
              className="btn"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', background: 'var(--crm-positive-solid)', color: 'var(--crm-on-dark)' }}
            >
              <Send size={15} />
              <span>{isAr ? 'إرسال بيانات العقد واتساب' : 'Send on WhatsApp'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
