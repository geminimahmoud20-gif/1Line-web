import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Tag,
  X,
  Send,
  ShieldCheck,
  AlertCircle
} from 'lucide-react';
import { normalizeBookingPhone, phoneProblem, nameProblem } from '../../utils/contactValidation';
import { checkFormSpamProtection } from '../../utils/securityShield';
import { saveLead } from '../../firebaseLazy';
import { unitDisplayCode } from '../../utils/propertyCode';
import SubmissionSuccess from '../common/SubmissionSuccess';

const money = (n) => (n ? Number(n).toLocaleString('en-US') : '0');
// Enforced in JS, not just as the HTML `min`/`step` hints: a real offer is at least half a million,
// in steps of 50,000 (so 550,000 is fine, 525,000 is not).
const MIN_OFFER = 500000;
const OFFER_STEP = 50000;

export default function SubmitOfferModal({
  isOpen = false,
  onClose,
  property,
  isAr = true,
  onSubmitOffer,
  triggerToast
}) {
  const [proposedPrice, setProposedPrice] = useState('');
  const [selectedDiscount, setSelectedDiscount] = useState(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [paymentPreference, setPaymentPreference] = useState('cash'); // 'cash' | 'installments' | 'financing'
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [success, setSuccess] = useState(false);
  const [hp, setHp] = useState('');
  const nameRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    const t = setTimeout(() => nameRef.current?.focus(), 60);
    return () => { window.removeEventListener('keydown', onKey); clearTimeout(t); };
  }, [isOpen, onClose]);

  if (!isOpen || !property) return null;

  const L = (ar, en) => (isAr ? ar : en);
  const listPrice = Number(property.price) || 0;
  const code = unitDisplayCode(property);
  const propTitle = isAr
    ? (property.title_ar || property.title_en || property.id)
    : (property.title_en || property.title_ar || property.id);

  // Quick discount calculation chips — rounded to the nearest valid step, so picking one never
  // produces a price the form would then reject as "not a multiple of 50,000".
  const roundToStep = (n) => Math.round(n / OFFER_STEP) * OFFER_STEP;
  const quickDiscounts = [
    { pct: 5, label: L('خصم 5%', '-5% Discount'), price: roundToStep(listPrice * 0.95) },
    { pct: 10, label: L('خصم 10%', '-10% Discount'), price: roundToStep(listPrice * 0.90) },
    { pct: 15, label: L('خصم 15%', '-15% Discount'), price: roundToStep(listPrice * 0.85) }
  ];

  const handleSelectDiscount = (discount) => {
    setSelectedDiscount(discount.pct);
    setProposedPrice(discount.price);
  };

  const handleCustomPriceChange = (val) => {
    setSelectedDiscount(null);
    setProposedPrice(val ? Number(val) : '');
  };

  const handleBackdropMouseDown = (e) => {
    if (e.target === e.currentTarget) onClose();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setErr('');

    const spam = checkFormSpamProtection(hp, 'property_price_offer');
    if (!spam.allowed) {
      setErr(isAr ? spam.message_ar : spam.message_en);
      return;
    }

    const nErr = nameProblem(name, isAr);
    if (nErr) {
      setErr(nErr);
      return;
    }

    const fullPhone = normalizeBookingPhone(phone);
    const pErr = phoneProblem(fullPhone || phone, null, isAr);
    if (!fullPhone || pErr) {
      setErr(pErr || L('يرجى كتابة رقم هاتف صالح', 'Enter a valid phone number'));
      return;
    }

    const offerAmount = Number(proposedPrice);
    if (!offerAmount || offerAmount < MIN_OFFER) {
      setErr(L(`أقل سعر مقترح مقبول هو ${money(MIN_OFFER)} ج.م`, `The minimum proposed price is ${money(MIN_OFFER)} EGP`));
      return;
    }
    if (offerAmount % OFFER_STEP !== 0) {
      setErr(L(`السعر المقترح لازم يكون من مضاعفات ${money(OFFER_STEP)} ج.م`, `The proposed price must be a multiple of ${money(OFFER_STEP)} EGP`));
      return;
    }

    setBusy(true);
    try {
      const paymentLabelAr = {
        cash: 'دفع كاش فوري',
        installments: 'مقدم وتسهيلات على أقساط',
        financing: 'تمويل عقاري بنكي'
      }[paymentPreference] || paymentPreference;

      const record = {
        name: name.trim(),
        phone: fullPhone,
        whatsapp: fullPhone,
        propertyId: property.id,
        propertyTitle: propTitle,
        propertyPrice: listPrice,
        offeredPrice: offerAmount,
        area: property.areaKey || '',
        propertyType: property.type || 'residential',
        type: 'price_offer',
        source: 'عرض سعر تفاوضي (Modal)',
        notes: `عرض سعر تفاوضي على وحدة (${propTitle} - كود ${code}) | سعر المالك المعروض: ${money(listPrice)} ج.م | السعر المقترح من المشتري: ${money(offerAmount)} ج.م | طريقة الدفع: ${paymentLabelAr}${notes.trim() ? ` | ملاحظة: ${notes.trim()}` : ''}`,
        createdAt: new Date().toISOString()
      };

      if (typeof onSubmitOffer === 'function') {
        await onSubmitOffer(record);
      } else {
        await saveLead(record);
      }

      setSuccess(true);
      if (triggerToast) {
        triggerToast(
          isAr
            ? 'تم استلام عرض السعر المقترح بنجاح! سيتواصل معك مستشارنا للتفاوض مع المالك.'
            : 'Offer received! Our advisor will negotiate on your behalf.',
          'success'
        );
      }
    } catch {
      setErr(L('تعذر إرسال العرض حالياً، حاول مرة أخرى أو تواصل مباشرة عبر واتساب.', 'Could not submit offer now, please contact us on WhatsApp.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="track-modal-backdrop" onMouseDown={handleBackdropMouseDown} style={{ zIndex: 12000 }} role="presentation">
      <div className="lx-modal" role="dialog" aria-modal="true" aria-labelledby="offer-title" dir={isAr ? 'rtl' : 'ltr'}>
        <button type="button" className="lx-modal-close" onClick={onClose} aria-label={L('إغلاق', 'Close')}>
          <X size={18} />
        </button>

        {success ? (
          <SubmissionSuccess
            lang={isAr ? 'ar' : 'en'}
            title_ar="تم استلام عرضك المقترح بنجاح!"
            title_en="Your counter-offer was received!"
            intro_ar={`تم تسجيل عرضك بقيمة (${money(proposedPrice)} ج.م) بنجاح. سيتواصل معك مستشار وان لاين للتنسيق وعرض المقترح على مالك العقار مباشرة.`}
            intro_en={`Your offer of (${money(proposedPrice)} EGP) was recorded. Our advisor will reach out to coordinate with the seller.`}
            whatsappText={isAr
              ? `مرحباً 1Line، قدمت عرض سعر تفاوضي بقيمة ${money(proposedPrice)} ج.م على عقار كود (${code}: ${propTitle}) وأود المتابعة معكم.`
              : `Hello 1Line, I submitted a counter-offer of ${money(proposedPrice)} EGP on property (${code}).`}
            whatsappLabel_ar="متابعة العرض فوراً عبر واتساب"
            whatsappLabel_en="Follow up via WhatsApp now"
          />
        ) : (
          <>
            <header className="lx-modal-head">
              <span className="lx-modal-icon"><Tag size={20} aria-hidden="true" /></span>
              <div>
                <h3 id="offer-title">{L('قدّم عرض سعر تفاوضي', 'Submit a counter-offer')}</h3>
                <p>
                  {isAr ? (
                    <>العقار <bdi dir="ltr">[{code}]</bdi> — {propTitle}</>
                  ) : (
                    <><bdi dir="ltr">[{code}]</bdi> — {propTitle}</>
                  )}
                </p>
              </div>
            </header>

            <div className="lx-callout">
              <ShieldCheck size={18} aria-hidden="true" />
              <p>
                {L(
                  'يقوم مستشار 1Line بنقل عرضك الرسمي للمالك والتفاوض نيابة عنك للوصول لأفضل سعر شراء ممكن، بسرية تامة.',
                  'Our 1Line advisor negotiates with the seller on your behalf, in complete confidentiality.'
                )}
              </p>
            </div>

            <form onSubmit={handleSubmit} className="lx-form" noValidate>
              <input
                type="text"
                name="user_offer_ref_hp"
                value={hp}
                onChange={(e) => setHp(e.target.value)}
                tabIndex="-1"
                autoComplete="off"
                aria-hidden="true"
                style={{ position: 'absolute', opacity: 0, zIndex: -1, pointerEvents: 'none', height: 0 }}
              />

              <div className="lx-field">
                <span>{L('سعر المالك المطلوب', 'Owner asking price')}</span>
                <strong style={{ fontSize: '1.05rem' }}>{money(listPrice)} {L('ج.م', 'EGP')}</strong>
              </div>

              {listPrice > 0 && (
                <fieldset className="lx-field">
                  <legend>{L('اختر نسبة الخصم المقترحة أو اكتب سعرك:', 'Select a discount or enter your price:')}</legend>
                  <div className="lx-segmented">
                    {quickDiscounts.map((d) => (
                      <button
                        key={d.pct}
                        type="button"
                        aria-pressed={selectedDiscount === d.pct}
                        className={selectedDiscount === d.pct ? 'is-active' : ''}
                        onClick={() => handleSelectDiscount(d)}
                      >
                        <div>{d.label}</div>
                        <div style={{ fontSize: '0.78rem', opacity: 0.85 }}>{money(d.price)} {L('ج.م', 'EGP')}</div>
                      </button>
                    ))}
                  </div>
                </fieldset>
              )}

              <label className="lx-field">
                <span>{L('السعر المقترح من طرفك (ج.م) *', 'Your proposed price (EGP) *')}</span>
                <input
                  type="number"
                  min={MIN_OFFER}
                  step={OFFER_STEP}
                  dir="ltr"
                  placeholder={L('مثال: 9,000,000', 'e.g. 9000000')}
                  value={proposedPrice}
                  onChange={(e) => handleCustomPriceChange(e.target.value)}
                  required
                />
              </label>

              <label className="lx-field">
                <span>{L('الاسم بالكامل *', 'Full name *')}</span>
                <input
                  ref={nameRef}
                  type="text"
                  autoComplete="name"
                  maxLength={70}
                  placeholder={L('اسمك الكريم', 'Your name')}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </label>

              <label className="lx-field">
                <span>{L('رقم الواتساب / الهاتف *', 'WhatsApp / Phone *')}</span>
                <input
                  type="tel"
                  dir="ltr"
                  placeholder="01012345678"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  required
                />
              </label>

              <fieldset className="lx-field">
                <legend>{L('طريقة السداد المقترحة:', 'Preferred payment:')}</legend>
                <div className="lx-segmented">
                  {[
                    { id: 'cash', ar: 'كاش فوري', en: 'Immediate cash' },
                    { id: 'installments', ar: 'أقساط', en: 'Installments' },
                    { id: 'financing', ar: 'تمويل بنكي', en: 'Mortgage' }
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      aria-pressed={paymentPreference === m.id}
                      className={paymentPreference === m.id ? 'is-active' : ''}
                      onClick={() => setPaymentPreference(m.id)}
                    >
                      {isAr ? m.ar : m.en}
                    </button>
                  ))}
                </div>
              </fieldset>

              <label className="lx-field">
                <span>{L('ملاحظة إضافية للمالك (اختياري)', 'Note for seller (optional)')}</span>
                <input
                  type="text"
                  maxLength={180}
                  placeholder={L('مثال: متاح للتوقيع هذا الأسبوع...', 'e.g. Ready to sign this week...')}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </label>

              {err && (
                <p className="lx-form-note" role="alert" style={{ color: 'var(--danger, #b91c1c)', display: 'flex', alignItems: 'center', gap: '6px', justifyContent: 'center' }}>
                  <AlertCircle size={16} aria-hidden="true" />
                  <span>{err}</span>
                </p>
              )}

              <button type="submit" className="lx-btn lx-btn-primary lx-btn-block" disabled={busy} aria-busy={busy}>
                <Send size={16} aria-hidden="true" />
                <span>{busy ? L('جارٍ إرسال العرض...', 'Submitting...') : L('إرسال عرض السعر للمستشار للتفاوض 🤝', 'Submit counter-offer 🤝')}</span>
              </button>

              <p className="lx-form-note">
                {L('بإرسال العرض توافق على تواصلنا معك بخصوصه وفق ', 'By submitting you agree to be contacted about it under our ')}
                <Link to="/privacy" onClick={onClose}>{L('سياسة الخصوصية', 'privacy policy')}</Link>.
              </p>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
