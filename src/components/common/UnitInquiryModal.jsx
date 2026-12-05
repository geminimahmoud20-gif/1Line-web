import { useState } from 'react';
import { MessageCircle, Phone, X, AlertCircle } from 'lucide-react';
import { normalizeBookingPhone, phoneProblem, nameProblem } from '../../utils/contactValidation';
import { checkFormSpamProtection } from '../../utils/securityShield';
import { saveLead } from '../../firebaseLazy';

/**
 * Shown right before a WhatsApp/call button on a property page actually opens WhatsApp or dials —
 * so the visitor's interest in THIS unit becomes a real CRM lead immediately, instead of only the
 * silent "contact_intents" row (utils/contactIntent.js) that needs a staff member to notice it in
 * the Inbox before anyone follows up. On success it proceeds to `proceedUrl` itself.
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
  const [hpField, setHpField] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  if (!isOpen || !property) return null;

  const L = (ar, en) => (isAr ? ar : en);
  const isWhatsApp = channel === 'whatsapp';
  const title = isAr ? (property.title_ar || property.title_en || property.id) : (property.title_en || property.title_ar || property.id);

  const proceed = () => {
    if (!proceedUrl) return;
    if (isWhatsApp) window.open(proceedUrl, '_blank', 'noopener,noreferrer');
    else window.location.href = proceedUrl;
  };

  const handleSubmit = async (e) => {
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

    const fullPhone = normalizeBookingPhone(phone);
    const pErr = phoneProblem(fullPhone || phone, null, isAr);
    if (!fullPhone || pErr) {
      setErr(pErr || L('يرجى كتابة رقم هاتف صالح', 'Enter a valid phone number'));
      return;
    }

    setBusy(true);
    try {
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

      if (typeof onSubmitInquiry === 'function') {
        await onSubmitInquiry(record);
      } else {
        await saveLead(record);
      }

      if (triggerToast) {
        triggerToast(
          isAr ? 'تم تسجيل استفسارك بنجاح، وهنتابعه فوراً معك.' : 'Your inquiry was received — we will follow up right away.',
          'success'
        );
      }
      proceed();
      onClose?.();
    } catch {
      setErr(L('تعذر تسجيل الاستفسار الآن، حاول مرة أخرى.', 'Could not submit your inquiry now, please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      style={{
        position: 'fixed', inset: 0, zIndex: 9999,
        backgroundColor: 'rgba(11, 28, 54, 0.75)', backdropFilter: 'blur(6px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px'
      }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
    >
      <div style={{
        backgroundColor: '#FFFFFF', borderRadius: '16px', width: '100%', maxWidth: '420px',
        maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 20px 40px rgba(0,0,0,0.3)',
        border: '1px solid #E2E8F0', position: 'relative', padding: '22px'
      }}>
        <button
          type="button"
          onClick={onClose}
          style={{
            position: 'absolute', top: '16px', insetInlineEnd: '16px',
            width: '32px', height: '32px', borderRadius: '50%', backgroundColor: '#F1F5F9',
            border: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'pointer', color: '#64748B'
          }}
          aria-label={L('إغلاق', 'Close')}
        >
          <X size={18} />
        </button>

        <form onSubmit={handleSubmit} noValidate>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
            <div style={{
              width: '38px', height: '38px', borderRadius: '10px',
              backgroundColor: isWhatsApp ? 'rgba(22,163,74,0.12)' : 'rgba(11,27,50,0.1)',
              color: isWhatsApp ? '#16A34A' : '#0B1C36',
              display: 'flex', alignItems: 'center', justifyContent: 'center'
            }}>
              {isWhatsApp ? <MessageCircle size={20} /> : <Phone size={20} />}
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800, color: '#0B1C36' }}>
                {isWhatsApp ? L('استفسار عن الوحدة عبر واتساب', 'Ask about this unit on WhatsApp') : L('استفسار عن الوحدة بمكالمة', 'Ask about this unit by phone')}
              </h3>
              <span style={{ fontSize: '0.78rem', color: '#64748B' }}>
                {title} · {String(property.id).toUpperCase()}
              </span>
            </div>
          </div>

          <p style={{ fontSize: '0.82rem', color: '#475569', lineHeight: 1.6, margin: '12px 0 14px' }}>
            {isWhatsApp
              ? L('اكتب بياناتك وهنفتحلك واتساب على طول للاستفسار عن الوحدة.', 'Leave your details and we\'ll open WhatsApp for you right away.')
              : L('اكتب بياناتك وهنبدأ المكالمة على طول، وفريقنا هيتواصل معك لو الخط مشغول.', 'Leave your details and we\'ll start the call right away.')}
          </p>

          <input
            type="text"
            value={hpField}
            onChange={(e) => setHpField(e.target.value)}
            tabIndex={-1}
            autoComplete="off"
            style={{ position: 'absolute', opacity: 0, height: 0, width: 0, pointerEvents: 'none' }}
            aria-hidden="true"
          />

          <div style={{ marginBottom: '12px' }}>
            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
              {L('الاسم بالكامل *', 'Full name *')}
            </label>
            <input
              type="text"
              maxLength={70}
              placeholder={L('اسمك الكريم', 'Your name')}
              value={name}
              onChange={(e) => setName(e.target.value)}
              style={{
                width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #CBD5E1',
                fontSize: '0.9rem', color: '#0B1C36', outline: 'none', boxSizing: 'border-box'
              }}
              required
            />
          </div>

          <div style={{ marginBottom: '14px' }}>
            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
              {L('رقم الواتساب / الهاتف *', 'WhatsApp / Phone *')}
            </label>
            <input
              type="tel"
              dir="ltr"
              placeholder="01012345678"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              style={{
                width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #CBD5E1',
                fontSize: '0.9rem', color: '#0B1C36', outline: 'none', boxSizing: 'border-box'
              }}
              required
            />
          </div>

          {err && (
            <div style={{
              backgroundColor: '#FEF2F2', border: '1px solid #FCA5A5', borderRadius: '8px',
              padding: '8px 12px', marginBottom: '14px', display: 'flex', alignItems: 'center',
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
              {busy
                ? L('جارٍ الإرسال...', 'Submitting...')
                : (isWhatsApp ? L('تسجيل الاستفسار والانتقال لواتساب', 'Submit & open WhatsApp') : L('تسجيل الاستفسار والاتصال الآن', 'Submit & call now'))}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
}
