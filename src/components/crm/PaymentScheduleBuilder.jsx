import { useState } from 'react';
import { 
  Calculator, 
  FileText, 
  Printer, 
  Calendar, 
  DollarSign, 
  ShieldCheck,
  Loader2
} from 'lucide-react';
import { amountInArabicWords } from '../../utils/tafqeet';
import { issueReceipt } from '../../firebaseLazy';
import { BRAND } from '../../config/siteConfig';
import { RollingText } from '../ui';

export default function PaymentScheduleBuilder({
  properties = [],
  leads = [],
  lang = 'ar',
  // Receipts acknowledge money taken, so only finance (perm `fin`) and the super admin issue them
  canIssueReceipts = false,
  triggerToast = () => {}
}) {
  const isAr = lang === 'ar';

  const [selectedPropertyId, setSelectedPropertyId] = useState(properties[0]?.id || '');
  const [selectedLeadId, setSelectedLeadId] = useState(leads[0]?.id || '');
  
  // Custom Calculation Parameters
  // Starts at the picked unit's price (it used to start at a fixed 3,500,000 whatever the unit)
  const [customPrice, setCustomPrice] = useState(() => Number(properties[0]?.price) || 0);
  const [downPaymentPercent, setDownPaymentPercent] = useState(20);
  const [years, setYears] = useState(5);
  const [frequency, setFrequency] = useState('quarterly'); // 'monthly' | 'quarterly' | 'semi_annual' | 'annual'
  const [maintenancePercent, setMaintenancePercent] = useState(7);

  // E-Receipt Modal State
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [receiptDepositAmount, setReceiptDepositAmount] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState('cash'); // 'cash' | 'bank_transfer' | 'cheque' | 'vodafone_cash'
  // The number comes from the server when the receipt is issued and saved (services/receipts.js)
  const [issued, setIssued] = useState(null); // { number, at }
  const [issuing, setIssuing] = useState(false);

  const selectedProp = properties.find(p => p.id === selectedPropertyId) || properties[0] || {};
  const selectedLead = leads.find(l => l.id === selectedLeadId) || leads[0] || {};

  // Financial Calculations
  const totalPrice = customPrice || Number(selectedProp.price) || 0;
  const downPaymentAmount = Math.round((totalPrice * downPaymentPercent) / 100);
  const maintenanceAmount = Math.round((totalPrice * maintenancePercent) / 100);
  const remainingForInstallments = totalPrice - downPaymentAmount;

  const installmentsCount = 
    frequency === 'monthly' ? years * 12 :
    frequency === 'quarterly' ? years * 4 :
    frequency === 'semi_annual' ? years * 2 : years;

  const installmentAmount = Math.round(remainingForInstallments / installmentsCount);

  // Generate Table of Installment Dates
  const generateScheduleRows = () => {
    const rows = [];
    const startDate = new Date();
    
    // 1. Down Payment
    rows.push({
      number: 1,
      type: isAr ? 'دفعة التعاقد والمقدم' : 'Contract Down Payment',
      date: startDate.toLocaleDateString(isAr ? 'ar-EG-u-nu-latn' : 'en-US'),
      amount: downPaymentAmount,
      status: isAr ? 'مستحق فوراً' : 'Due Now'
    });

    // 2. Installments
    let stepMonths = 
      frequency === 'monthly' ? 1 :
      frequency === 'quarterly' ? 3 :
      frequency === 'semi_annual' ? 6 : 12;

    for (let i = 1; i <= Math.min(installmentsCount, 12); i++) {
      const installDate = new Date();
      installDate.setMonth(installDate.getMonth() + (i * stepMonths));
      
      rows.push({
        number: i + 1,
        type: isAr ? `القسط رقم (${i}) - ${frequency === 'quarterly' ? 'ربع سنوي' : 'شهري'}` : `Installment #${i}`,
        date: installDate.toLocaleDateString(isAr ? 'ar-EG-u-nu-latn' : 'en-US'),
        amount: installmentAmount,
        status: isAr ? 'مجدول' : 'Scheduled'
      });
    }

    return rows;
  };

  const scheduleRows = generateScheduleRows();

  const handlePrintReceipt = () => {
    window.print();
  };

  const openReceipt = () => {
    setIssued(null);
    setReceiptDepositAmount(0);
    setShowReceiptModal(true);
  };

  const RECEIPT_ERRORS = {
    forbidden: 'الإيصالات للإدارة المالية والمدير العام بس.',
    offline: 'رقم الإيصال بيتاخد من السيرفر، فلازم إنترنت علشان يطلع. جرّب لما النت يرجع.',
    error: 'الإيصال ماتسجلش. جرّب تاني.'
  };
  const handleIssueReceipt = async () => {
    if (!selectedLead.id || !selectedProp.id) { triggerToast('اختار العميل والوحدة الأول', 'error'); return; }
    if (!(receiptDepositAmount > 0)) { triggerToast('اكتب المبلغ اللي اتقبض', 'error'); return; }
    setIssuing(true);
    const res = await issueReceipt({
      leadId: selectedLead.id,
      leadName: selectedLead.name,
      propertyId: selectedProp.id,
      propertyTitle: selectedProp.title_ar || selectedProp.title_en,
      amount: receiptDepositAmount,
      totalPrice,
      method: paymentMethod
    });
    setIssuing(false);
    if (!res.ok) { triggerToast(RECEIPT_ERRORS[res.reason] || RECEIPT_ERRORS.error, 'error'); return; }
    setIssued({ number: res.number, at: new Date() });
    triggerToast(`اتسجل الإيصال رقم ${res.number}`, 'success');
  };

  return (
    <div className="payment-schedule-builder-card">
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: '20px',
        flexWrap: 'wrap',
        gap: '12px'
      }}>
        <div>
          <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: 0 }}>
            <Calculator size={22} className="text-gold" />
            {isAr ? 'مُولّد جداول السداد وإيصالات الحجز الإلكترونية' : 'Financial Schedule & E-Reservation Hub'}
          </h3>
          <p className="section-subtitle" style={{ margin: '4px 0 0' }}>
            {isAr ? 'هندسة خطط الأقساط المخصصة، حساب دفعات الصيانة والاستلام، وطباعة إيصالات الحجز' : 'Build custom installment plans and generate official verified reservation receipts'}
          </p>
        </div>

        {/* Generate Official Receipt Button */}
        {canIssueReceipts && (
        <button
          type="button"
          className="btn btn-primary"
          onClick={openReceipt}
          style={{ background: 'var(--gradient-gold)', display: 'flex', alignItems: 'center', gap: '6px' }}
        >
          <FileText size={16} />
          <span>{isAr ? 'إصدار إيصال حجز' : 'Issue reservation receipt'}</span>
        </button>
        )}
      </div>

      {/* Plan Customizer Form */}
      <div style={{
        // Theme tokens: the old rgba(15,23,42,.6) slab rendered as flat grey (#6C727E) in light mode,
        // leaving the gold heading at 1.06:1 contrast
        background: 'var(--crm-subtle)',
        border: '1px solid var(--crm-line)',
        borderRadius: 'var(--radius-md)',
        padding: '20px',
        marginBottom: '24px'
      }}>
        <h4 style={{ fontSize: 'var(--crm-text-base)', marginBottom: '16px', color: 'var(--crm-accent-text)' }}>
          {isAr ? 'تخصيص معايير الخطة المالية للوحدة' : 'Payment Plan Parameters'}
        </h4>

        <div className="cms-form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px' }}>
          {/* Select Property */}
          <div className="form-group-item">
            <label htmlFor="psb-field-1">{isAr ? 'العقار المستهدف:' : 'Property:'}</label>
            <select id="psb-field-1"
              value={selectedPropertyId}
              onChange={(e) => {
                setSelectedPropertyId(e.target.value);
                const p = properties.find(x => x.id === e.target.value);
                if (p?.price) setCustomPrice(p.price);
              }}
              style={{ fontWeight: 'bold' }}
            >
              {properties.map(p => (
                <option key={p.id} value={p.id}>
                  {isAr ? p.title_ar : p.title_en} ({p.price?.toLocaleString('en-US')} ج.م)
                </option>
              ))}
            </select>
          </div>

          {/* Select Lead / Client */}
          <div className="form-group-item">
            <label htmlFor="psb-field-2">{isAr ? 'العميل المستهدف للإيصال:' : 'Client:'}</label>
            <select id="psb-field-2"
              value={selectedLeadId}
              onChange={(e) => setSelectedLeadId(e.target.value)}
              style={{ fontWeight: 'bold' }}
            >
              {leads.map(l => (
                <option key={l.id} value={l.id}>
                  {l.name} ({l.phone || 'بدون هاتف'})
                </option>
              ))}
            </select>
          </div>

          {/* Custom Price */}
          <div className="form-group-item">
            <label htmlFor="psb-field-3">{isAr ? 'السعر الإجمالي المتفق عليه (ج.م):' : 'Total Price (EGP):'}</label>
            <input id="psb-field-3"
              type="number"
              value={customPrice}
              onChange={(e) => setCustomPrice(parseInt(e.target.value) || 0)}
            />
          </div>

          {/* Down Payment % */}
          <div className="form-group-item">
            <label htmlFor="psb-field-4">{isAr ? `المقدم (${downPaymentPercent}%):` : `Down Payment (${downPaymentPercent}%):`}</label>
            <select id="psb-field-4"
              value={downPaymentPercent}
              onChange={(e) => setDownPaymentPercent(parseInt(e.target.value))}
            >
              <option value="10">10% ({((totalPrice * 0.1)).toLocaleString('en-US')} ج.م)</option>
              <option value="15">15% ({((totalPrice * 0.15)).toLocaleString('en-US')} ج.م)</option>
              <option value="20">20% ({((totalPrice * 0.2)).toLocaleString('en-US')} ج.م)</option>
              <option value="25">25% ({((totalPrice * 0.25)).toLocaleString('en-US')} ج.م)</option>
              <option value="30">30% ({((totalPrice * 0.3)).toLocaleString('en-US')} ج.م)</option>
              <option value="40">40% ({((totalPrice * 0.4)).toLocaleString('en-US')} ج.م)</option>
              <option value="50">50% ({((totalPrice * 0.5)).toLocaleString('en-US')} ج.م)</option>
            </select>
          </div>

          {/* Years */}
          <div className="form-group-item">
            <label htmlFor="psb-field-5">{isAr ? 'مدة التقسيط:' : 'Installment Years:'}</label>
            <select id="psb-field-5"
              value={years}
              onChange={(e) => setYears(parseInt(e.target.value))}
            >
              <option value="1">سنة واحدة (1 Yr)</option>
              <option value="2">{isAr ? 'سنتين' : '2 years'}</option>
              <option value="3">{isAr ? '3 سنين' : '3 years'}</option>
              <option value="4">{isAr ? '4 سنين' : '4 years'}</option>
              <option value="5">{isAr ? '5 سنين' : '5 years'}</option>
              <option value="6">{isAr ? '6 سنين' : '6 years'}</option>
              <option value="7">{isAr ? '7 سنين' : '7 years'}</option>
            </select>
          </div>

          {/* Frequency */}
          <div className="form-group-item">
            <label htmlFor="psb-field-6">{isAr ? 'دورية سداد الأقساط:' : 'Payment Frequency:'}</label>
            <select id="psb-field-6"
              value={frequency}
              onChange={(e) => setFrequency(e.target.value)}
            >
              <option value="quarterly">ربع سنوي (كل 3 شهور - الأكثر طلباً)</option>
              <option value="monthly">شهرياً (كل شهر)</option>
              <option value="semi_annual">نصف سنوي (كل 6 شهور)</option>
              <option value="annual">سنوي (كل سنة)</option>
            </select>
          </div>

          {/* Maintenance Deposit % */}
          <div className="form-group-item">
            <label htmlFor="psb-field-7">{isAr ? `وديعة الصيانة (${maintenancePercent}%):` : `Maintenance (${maintenancePercent}%):`}</label>
            <select id="psb-field-7"
              value={maintenancePercent}
              onChange={(e) => setMaintenancePercent(parseInt(e.target.value))}
            >
              <option value="5">5% ({((totalPrice * 0.05)).toLocaleString('en-US')} ج.م)</option>
              <option value="7">7% ({((totalPrice * 0.07)).toLocaleString('en-US')} ج.م)</option>
              <option value="8">8% ({((totalPrice * 0.08)).toLocaleString('en-US')} ج.م)</option>
              <option value="10">10% ({((totalPrice * 0.1)).toLocaleString('en-US')} ج.م)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Financial Breakdown KPIs */}
      <div className="crm-stats-grid" style={{ marginBottom: '24px' }}>
        <div className="crm-stat-card">
          <div className="crm-stat-icon" style={{ background: 'var(--crm-positive-soft)', color: 'var(--crm-positive)' }}>
            <DollarSign size={20} />
          </div>
          <div className="crm-stat-info">
            <span className="crm-stat-num"><RollingText text={downPaymentAmount.toLocaleString('en-US')} /></span>
            <span className="crm-stat-lbl">{isAr ? 'مقدم التعاقد المطلوب (ج.م)' : 'Required Down Payment'}</span>
          </div>
        </div>

        <div className="crm-stat-card">
          <div className="crm-stat-icon" style={{ background: 'var(--crm-accent-soft)', color: 'var(--crm-accent-text)' }}>
            <Calendar size={20} />
          </div>
          <div className="crm-stat-info">
            <span className="crm-stat-num"><RollingText text={installmentAmount.toLocaleString('en-US')} /></span>
            <span className="crm-stat-lbl">
              {isAr ? `قيمة القسط (${frequency === 'quarterly' ? 'الربع سنوي' : 'الشهري'})` : 'Installment Value'}
            </span>
          </div>
        </div>

        <div className="crm-stat-card">
          <div className="crm-stat-icon" style={{ background: 'var(--cyan-bg)', color: 'var(--cyan)' }}>
            <ShieldCheck size={20} />
          </div>
          <div className="crm-stat-info">
            <span className="crm-stat-num"><RollingText text={maintenanceAmount.toLocaleString('en-US')} /></span>
            <span className="crm-stat-lbl">{isAr ? 'وديعة الصيانة عند الاستلام (ج.م)' : 'Maintenance Deposit'}</span>
          </div>
        </div>
      </div>

      {/* Schedule Table Preview */}
      <div className="admin-table-wrapper">
        <h4 style={{ margin: '0 0 14px 0', fontSize: 'var(--crm-text-md)' }}>
          {isAr ? 'جدول الدفعات المقترح:' : 'Proposed payment schedule:'}
        </h4>
        <table className="admin-data-table">
          <thead>
            <tr>
              <th>#</th>
              <th>{isAr ? 'نوع الدفعة' : 'Payment Type'}</th>
              <th>{isAr ? 'تاريخ الاستحقاق' : 'Due Date'}</th>
              <th>{isAr ? 'المبلغ المستحق (ج.م)' : 'Amount (EGP)'}</th>
              <th>{isAr ? 'حالة السداد' : 'Status'}</th>
            </tr>
          </thead>
          <tbody>
            {scheduleRows.map((row) => (
              <tr key={row.number}>
                <td style={{ fontWeight: 'bold' }}>{row.number}</td>
                <td><strong>{row.type}</strong></td>
                <td>{row.date}</td>
                <td><strong style={{ color: 'var(--crm-positive)' }}>{row.amount.toLocaleString('en-US')} ج.م</strong></td>
                <td>
                  <span className="badge" style={{
                    background: row.number === 1 ? 'var(--crm-positive-soft)' : 'rgba(255,255,255,0.05)',
                    color: row.number === 1 ? 'var(--crm-positive)' : 'var(--crm-muted)'
                  }}>
                    {row.status}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 📜 E-RESERVATION OFFICIAL RECEIPT MODAL */}
      {canIssueReceipts && showReceiptModal && (
        <div className="track-modal-backdrop" onClick={() => setShowReceiptModal(false)}>
          <div className="property-form-modal-card animate-fadeIn" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '680px' }}>
            <div className="modal-form-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <ShieldCheck size={22} className="text-gold" />
                <h3 style={{ margin: 0 }}>
                  {isAr ? 'إيصال استلام جدية حجز (ساري بعد التوقيع والختم)' : 'Reservation deposit receipt (valid once signed and stamped)'}
                </h3>
              </div>
              <button type="button" className="drawer-close-btn" onClick={() => setShowReceiptModal(false)}>✕</button>
            </div>

            {/* Receipt Parameters Controls */}
            <div style={{ display: 'flex', gap: '14px', padding: '12px 16px 0', flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: '160px' }}>
                <label htmlFor="psb-field-8" style={{ fontSize: 'var(--crm-text-xs)', color: 'var(--crm-muted)', display: 'block', marginBottom: '4px' }}>
                  {isAr ? 'مبلغ جدية الحجز (ج.م):' : 'Deposit (EGP):'}
                </label>
                <input id="psb-field-8"
                  type="number"
                  inputMode="numeric"
                  min="1"
                  placeholder={isAr ? 'المبلغ اللي اتقبض' : 'Amount received'}
                  value={receiptDepositAmount || ''}
                  disabled={Boolean(issued)}
                  onChange={(e) => setReceiptDepositAmount(parseInt(e.target.value) || 0)}
                  style={{ width: '100%', padding: '6px 10px', borderRadius: '4px' }}
                />
              </div>
              <div style={{ flex: 1, minWidth: '160px' }}>
                <label htmlFor="psb-field-9" style={{ fontSize: 'var(--crm-text-xs)', color: 'var(--crm-muted)', display: 'block', marginBottom: '4px' }}>
                  {isAr ? 'طريقة السداد:' : 'Payment Method:'}
                </label>
                <select id="psb-field-9"
                  value={paymentMethod}
                  disabled={Boolean(issued)}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  style={{ width: '100%', padding: '6px 10px', borderRadius: '4px' }}
                >
                  <option value="cash">{isAr ? 'نقداً بخزينة الشركة' : 'Cash'}</option>
                  <option value="bank_transfer">{isAr ? 'تحويل بنكي رسمي' : 'Bank Transfer'}</option>
                  <option value="vodafone_cash">{isAr ? 'فودافون كاش / إنستاباي' : 'Vodafone Cash / InstaPay'}</option>
                </select>
              </div>
            </div>

            {/* Printable Receipt Paper Body */}
            <div id="printable-receipt-area" style={{
              background: 'var(--crm-card)',
              color: 'var(--crm-ink)',
              padding: '28px',
              borderRadius: 'var(--radius-sm)',
              margin: '16px',
              border: '2px solid var(--crm-line)',
              fontFamily: 'inherit'
            }}>
              {/* Receipt Header */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '2px solid var(--crm-warn)', paddingBottom: '14px', marginBottom: '18px' }}>
                <div>
                  <h2 style={{ margin: 0, color: 'var(--crm-ink)', fontSize: 'var(--crm-text-lg)' }}>{BRAND.name_ar}</h2>
                  <span style={{ fontSize: 'var(--crm-text-sm)', color: 'var(--crm-muted)' }}>{BRAND.legalName}</span>
                </div>
                <div style={{ textAlign: isAr ? 'left' : 'right' }}>
                  <span style={{ fontSize: 'var(--crm-text-xs)', fontWeight: 'bold', color: 'var(--crm-accent-text)', display: 'block' }}>رقم الإيصال:</span>
                  <strong dir="ltr" style={{ fontSize: 'var(--crm-text-base)', color: 'var(--crm-ink)' }}>{issued ? issued.number : 'بيتحدد لما تسجّله'}</strong>
                  <span style={{ fontSize: 'var(--crm-text-xs)', color: 'var(--crm-muted)', display: 'block' }}>التاريخ: {(issued?.at || new Date()).toLocaleDateString('ar-EG-u-nu-latn')}</span>
                </div>
              </div>

              {/* Receipt Details Box */}
              <div style={{ background: 'var(--crm-subtle)', padding: '16px', borderRadius: '6px', marginBottom: '16px', fontSize: 'var(--crm-text-base)', lineHeight: '1.8' }}>
                <p style={{ margin: 0 }}>
                  استلمنا من السيد / السيدة: <strong style={{ color: 'var(--crm-ink)', textDecoration: 'underline' }}>{selectedLead.name || '—'}</strong>
                </p>
                <p style={{ margin: 0 }}>
                  رقم الهاتف: <strong dir="ltr">{selectedLead.phone || selectedLead.whatsapp || '—'}</strong>
                </p>
                <p style={{ margin: 0 }}>
                  مبلغ وقدره: <strong style={{ color: 'var(--crm-positive)', fontSize: 'var(--crm-text-lg)' }}>{receiptDepositAmount.toLocaleString('en-US')} ج.م</strong> ({amountInArabicWords(receiptDepositAmount)}).
                </p>
                <p style={{ margin: 0 }}>
                  طريقة السداد: <strong>{paymentMethod === 'cash' ? 'نقداً بخزينة الشركة' : paymentMethod === 'bank_transfer' ? 'تحويل بنكي رسمي' : 'فودافون كاش / إنستاباي'}</strong>
                </p>
                <p style={{ margin: 0 }}>
                  وذلك كجدية حجز مبدئي للوحدة: <strong style={{ color: 'var(--crm-accent-text)' }}>{isAr ? selectedProp.title_ar : selectedProp.title_en}</strong>
                </p>
                <p style={{ margin: 0, fontSize: 'var(--crm-text-base)', color: 'var(--crm-muted)' }}>
                  بالموقع: {isAr ? selectedProp.locationName_ar : selectedProp.locationName_en} — بإجمالي سعر: {totalPrice.toLocaleString('en-US')} ج.م.
                </p>
              </div>

              {/* Signatures: the receipt counts once it is signed and stamped */}
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '16px', paddingTop: '16px', borderTop: '1px solid var(--crm-line-strong)', fontSize: 'var(--crm-text-sm)' }}>
                <div>توقيع المستلم: ..........................</div>
                <div>ختم وتوقيع الشركة: ..........................</div>
              </div>
            </div>

            {/* Receipt Modal Actions */}
            <div className="cms-modal-actions" style={{ padding: '0 16px 16px' }}>
              <button type="button" className="btn btn-outline" onClick={() => setShowReceiptModal(false)}>
                {isAr ? 'إغلاق' : 'Close'}
              </button>
              {issued ? (
                <button type="button" className="btn btn-primary" onClick={handlePrintReceipt} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Printer size={16} />
                  <span>{isAr ? 'طباعة الإيصال' : 'Print receipt'}</span>
                </button>
              ) : (
                <button type="button" className="btn btn-primary" onClick={handleIssueReceipt} disabled={issuing} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  {issuing ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
                  <span>{isAr ? 'سجّل الإيصال وخد رقم' : 'Save and number the receipt'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
