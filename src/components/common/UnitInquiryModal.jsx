import { useState } from 'react';
import { MessageCircle, Phone, X, AlertCircle } from 'lucide-react';
import { nameProblem, phoneProblem } from '../../utils/contactValidation';
import { checkFormSpamProtection } from '../../utils/securityShield';
import PhoneInputField from '../PhoneInputField';
import { saveLead } from '../../firebaseLazy';

/**
 * Shown right before a WhatsApp/call button on a property page actually opens WhatsApp or dials —
 * so the visitor's interest in THIS unit becomes a real CRM lead immediately (routed and attributed
 * like any other lead via `onSubmitInquiry` = onAddNewLead), instead of only the silent
 * "contact_intents" row (utils/contactIntent.js) that needs a staff member to notice it in the Inbox
 * before anyone follows up. WhatsApp/the call is opened as soon as the form validates, so the tap's
 * user-gesture isn't lost waiting on the network — the lead save happens alongside it.
 */
export default function UnitInquiryModal({
  isOpen = false,
  onClose,
  property,
  isAr = true,
  channel = 'whatsapp', // 'whatsapp' | 'call'
  proceedUrl,
  onSubmitInquiry,
  triggerToast
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [country, setCountry] = useState('+20');
  const [phoneError, setPhoneError] = useState('');
  const [hpField, setHpField] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  if (!isOpen || !property) return null;

  const L = (ar, en) => (isAr ? ar : en);
  const isWhatsApp = channel === 'whatsapp';
  const title = isAr ? (property.title_ar || property.title_en || property.id) : (property.title_en || property.title_ar || property.id);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (busy) return;
    setErr('');

    const spam = checkFormSpamProtection(hpField, 'property_unit_inquiry_gate');
    if (!spam.allowed) {
      setErr(isAr ? spam.message_ar : spam.message_en);
      return;
    }

    const nErr = nameProblem(name, isAr);
    if (nErr) { setErr(nErr); return; }

    const cleanPhone = phone.trim().replace(/[\s\-()]/g, '');
    const pErr = phoneProblem(cleanPhone, country, isAr);
    if (pErr) { setPhoneError(pErr); return; }
    setPhoneError('');

    const normalizedPhone = cleanPhone.startsWith('0') ? cleanPhone.slice(1) : cleanPhone;
    const fullPhone = `${country}${normalizedPhone}`;

    // Open WhatsApp / start the call right away, inside this click's user gesture — waiting on the
    // lead save first risks a popup-blocked WhatsApp tab (and a slower reply for no reason).
    if (proceedUrl) {
      if (isWhatsApp) window.open(proceedUrl, '_blank', 'noopener,noreferrer');
      else window.location.href = proceedUrl;
    }
    onClose?.();

    const record = {
      name: name.trim(),
      phone: fullPhone,
      whatsapp: fullPhone,
      propertyId: property.id,
      propertyTitle: title,
      propertyPrice: property.price,
      area: property.areaKey || '',
      propertyType: property.type || 'residential',
      type: 'inquiry',
      source: isWhatsApp ? 'استفسار واتساب عن وحدة (صفحة العقار)' : 'استفسار مكالمة عن وحدة (صفحة العقار)',
      notes: `مهتم بالوحدة: ${title} (كود ${String(property.id).toUpperCase()}) وطلب الاستفسار عنها عبر ${isWhatsApp ? 'واتساب' : 'مكالمة'} من صفحة العقار.`,
      createdAt: new Date().toISOString()
    };

    setBusy(true);
    (typeof onSubmitInquiry === 'function' ? onSubmitInquiry(record) : saveLead(record))
      .then(() => {
        triggerToast?.(
          isAr ? 'تم تسجيل استفسارك بنجاح، وهنتابعه فوراً معك.' : 'Your inquiry was received — we will follow up right away.',
          'success'
        );
      })
      .catch(() => {
        triggerToast?.(
          isAr ? 'حصلت مشكلة في تسجيل الاستفسار، لكن احنا هنشوفه في واتساب على طول.' : 'Could not log the inquiry, but we will see it on WhatsApp.',
          'error'
        );
      })
      .finally(() => setBusy(false));
  };

  return (
    <div className="track-modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className="track-modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '420px' }}>
        <button type="button" className="modal-close-btn" onClick={onClose} aria-label={L('إغلاق', 'Close')}>
          <X size={18} />
        </button>

        <div className="track-modal-header text-center" style={{ marginBottom: '8px' }}>
          <div
            style={{
              width: '44px', height: '44px', margin: '0 auto 8px', borderRadius: '10px',
              backgroundColor: isWhatsApp ? 'rgba(22,163,74,0.12)' : 'rgba(11,27,50,0.1)',
              color: isWhatsApp ? '#16A34A' : '#0B1C36',
              display: 'flex', alignItems: 'center', justifyContent: 'center'
            }}
          >
            {isWhatsApp ? <MessageCircle size={22} /> : <Phone size={22} />}
          </div>
          <h3 style={{ margin: '4px 0', fontSize: '1.1rem', fontWeight: 800, color: 'var(--text-primary)' }}>
            {isWhatsApp ? L('استفسار عن الوحدة عبر واتساب', 'Ask about this unit on WhatsApp') : L('استفسار عن الوحدة بمكالمة', 'Ask about this unit by phone')}
          </h3>
          <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            {title} · {String(property.id).toUpperCase()}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="booking-form-wrap" noValidate>
          <div style={{ position: 'absolute', opacity: 0, zIndex: -1, pointerEvents: 'none', height: 0, overflow: 'hidden' }} aria-hidden="true">
            <input
              type="text"
              name="unit_inquiry_hp"
              tabIndex="-1"
              autoComplete="off"
              value={hpField}
              onChange={(e) => setHpField(e.target.value)}
            />
          </div>

          <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.6, margin: 0 }}>
            {isWhatsApp
              ? L('اكتب بياناتك وهنفتحلك واتساب على طول للاستفسار عن الوحدة.', 'Leave your details and we\'ll open WhatsApp for you right away.')
              : L('اكتب بياناتك وهنبدأ المكالمة على طول، وفريقنا هيتواصل معك لو الخط مشغول.', 'Leave your details and we\'ll start the call right away.')}
          </p>

          <div className="form-group-item">
            <label>{L('الاسم بالكامل *', 'Full name *')}</label>
            <input
              type="text"
              className="form-input-styled"
              maxLength={70}
              placeholder={L('اسمك الكريم', 'Your name')}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>

          <div className="form-group-item">
            <PhoneInputField
              label={L('رقم الواتساب / الهاتف *', 'WhatsApp / Phone *')}
              value={phone}
              onChange={(v) => { setPhone(v); if (phoneError) setPhoneError(''); }}
              country={country}
              onCountryChange={setCountry}
              error={phoneError}
              isAr={isAr}
              required
            />
          </div>

          {err && (
            <div style={{
              backgroundColor: '#FEF2F2', border: '1px solid #FCA5A5', borderRadius: '8px',
              padding: '8px 12px', display: 'flex', alignItems: 'center',
              gap: '8px', color: '#991B1B', fontSize: '0.8rem', fontWeight: 700
            }}>
              <AlertCircle size={16} />
              <span>{err}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            style={{
              width: '100%', padding: '12px 18px', borderRadius: '10px',
              backgroundColor: isWhatsApp ? '#16A34A' : '#0B1C36',
              color: isWhatsApp ? '#FFFFFF' : '#D4AF37',
              border: 'none', fontSize: '0.92rem', fontWeight: 800,
              cursor: busy ? 'not-allowed' : 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px'
            }}
          >
            {isWhatsApp ? <MessageCircle size={16} /> : <Phone size={16} />}
            <span>
              {isWhatsApp ? L('تسجيل الاستفسار والانتقال لواتساب', 'Submit & open WhatsApp') : L('تسجيل الاستفسار والاتصال الآن', 'Submit & call now')}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
}
