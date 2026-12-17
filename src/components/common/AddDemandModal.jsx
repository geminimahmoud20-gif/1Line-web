import { useState } from 'react';
import { X, Send, Building2, MapPin, DollarSign, Clock, ShieldCheck, User, CheckCircle, FileText, Zap } from 'lucide-react';
import PhoneInputField from '../PhoneInputField';
import { SUPPORTED_COUNTRIES } from '../../utils/phoneCountries';
import { getAreas } from '../../utils/areasData';
import { checkFormSpamProtection } from '../../utils/securityShield';
import AreaOptions from './AreaOptions';
import { nameProblem } from '../../utils/contactValidation';

const PROP_TYPE_OPTIONS = [
  { value: 'apartment', label_ar: 'شقة سكنية', label_en: 'Apartment' },
  { value: 'villa', label_ar: 'فيلا / تاون هاوس', label_en: 'Villa / Townhouse' },
  { value: 'land', label_ar: 'أرض استثمارية / بناء', label_en: 'Land / Plot' },
  { value: 'retail', label_ar: 'محل تجاري / فرنشايز', label_en: 'Commercial Retail Shop' },
  { value: 'office', label_ar: 'مكتب إداري / عيادة', label_en: 'Admin Office / Clinic' },
  { value: 'building', label_ar: 'عمارة / برج سكني', label_en: 'Entire Building' },
  { value: 'agri_land', label_ar: 'أرض زراعية', label_en: 'Farmland' },
  { value: 'farm', label_ar: 'مزرعة / حديقة فاكهة', label_en: 'Farm / Orchard' },
  { value: 'factory', label_ar: 'مصنع / ورشة', label_en: 'Factory / Workshop' },
  { value: 'warehouse', label_ar: 'مخزن / مستودع', label_en: 'Warehouse' },
  { value: 'industrial_land', label_ar: 'أرض صناعية', label_en: 'Industrial Land' }
];

const TIMEFRAME_OPTIONS = [
  { value: 'immediate', label_ar: 'شراء فوري كاش', label_en: 'Immediate Cash Purchase', urgency: 'high' },
  { value: 'within_1_month', label_ar: 'خلال شهر (جاهز للتعاقد)', label_en: 'Within 1 Month', urgency: 'high' },
  { value: 'within_3_months', label_ar: 'خلال 3 أشهر (تسهيلات أو كاش)', label_en: 'Within 3 Months', urgency: 'medium' },
  { value: 'flexible', label_ar: 'فرصة استثمارية مميزة', label_en: 'Flexible Investment Opportunity', urgency: 'low' }
];

export default function AddDemandModal({
  isOpen,
  onClose,
  lang = 'ar',
  onSubmitDemand,
  triggerToast
}) {
  const isAr = lang === 'ar';

  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    whatsapp: '',
    type: 'apartment',
    area: '', // the visitor picks it (a hidden 'east' default was saved under another area's name)
    budget: '',
    // Neutral defaults: most buyers are neither "ready cash this instant" nor "100% cash only" —
    // defaulting to the rarest, most eager option skewed every demand nobody actively changed this
    // dropdown for, both as data (what sellers/the team see as "urgent") and the request text itself.
    paymentMethod: 'flexible',
    timeframe: 'flexible',
    urgency: 'medium',
    minSize: '',
    notes: ''
  });

  const [phoneCountry, setPhoneCountry] = useState('+20');
  const [phoneError, setPhoneError] = useState('');
  // Almost everyone's WhatsApp is their phone number — asking for it a second time, in its own
  // field with its own country picker, is pure friction. Default to "same number" and only show
  // a separate WhatsApp field for the (rare) visitor who unchecks it.
  const [whatsappSameAsPhone, setWhatsappSameAsPhone] = useState(true);
  const [whatsappCountry, setWhatsappCountry] = useState('+20');
  const [whatsappError, setWhatsappError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedSuccess, setSubmittedSuccess] = useState(false);
  const [hpField, setHpField] = useState('');

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setPhoneError('');
    setWhatsappError('');

    // 🛡️ 1. Anti-Bot & Spam Rate-Limit Shield
    const spamCheck = checkFormSpamProtection(hpField, 'buyer_demand_modal');
    if (!spamCheck.allowed) {
      triggerToast?.(isAr ? spamCheck.message_ar : spamCheck.message_en, 'error');
      return;
    }

    // Validation of mandatory fields: Name, WhatsApp, Property Type, Area
    const nameErr = nameProblem(formData.name, isAr);
    if (nameErr) {
      triggerToast?.(nameErr, 'error');
      return;
    }

    if (!formData.type) {
      triggerToast?.(isAr ? 'يرجى اختيار نوع العقار المهتم به (إلزامي)' : 'Property type is required', 'error');
      return;
    }

    if (!formData.area) {
      triggerToast?.(isAr ? 'يرجى اختيار الموقع / المنطقة بسوهاج (إلزامي)' : 'Target area is required', 'error');
      return;
    }

    if (!formData.budget) {
      triggerToast?.(isAr ? 'يرجى تحديد الميزانية المقترحة' : 'Please enter your estimated budget', 'error');
      return;
    }

    // Phone validation
    const phoneCountryObj = SUPPORTED_COUNTRIES.find(c => c.code === phoneCountry);
    const isPhoneValid = phoneCountryObj ? phoneCountryObj.regex.test(formData.phone) : true;
    if (!formData.phone || !isPhoneValid) {
      setPhoneError(isAr ? 'يرجى كتابة رقم هاتف صحيح متوافق مع الدولة' : 'Invalid phone number for selected country');
      return;
    }

    // WhatsApp is mandatory, unless it's the same number already validated above
    if (!whatsappSameAsPhone) {
      const waValue = formData.whatsapp;
      if (!waValue || !waValue.trim()) {
        setWhatsappError(isAr ? 'رقم الواتساب إلزامي للتواصل وإرسال العروض' : 'WhatsApp number is required');
        return;
      }

      const waCountryObj = SUPPORTED_COUNTRIES.find(c => c.code === whatsappCountry);
      const isWaValid = waCountryObj ? waCountryObj.regex.test(waValue) : true;
      if (!isWaValid) {
        setWhatsappError(isAr ? 'صيغة رقم الواتساب غير صحيحة' : 'Invalid WhatsApp number format');
        return;
      }
    }

    setIsSubmitting(true);

    const fullPhone = `${phoneCountry}${formData.phone.replace(/^0+/, '')}`;
    const fullWhatsapp = (!whatsappSameAsPhone && formData.whatsapp) ? `${whatsappCountry}${formData.whatsapp.replace(/^0+/, '')}` : fullPhone;
    
    // Construct rich text for Arabic & English
    const allAreas = getAreas().filter(a => a.id !== 'all');
    const areaObj = allAreas.find(a => a.id === formData.area) || { name_ar: formData.area, name_en: formData.area };
    // Map area field names to match expected label_ar/label_en
    const areaMapped = { label_ar: areaObj.label_ar || areaObj.name_ar, label_en: areaObj.label_en || areaObj.name_en };
    const typeObj = PROP_TYPE_OPTIONS.find(t => t.value === formData.type) || PROP_TYPE_OPTIONS[0];
    const budgetNum = parseInt(String(formData.budget).replace(/,/g, '')) || 2500000;
    
    const textAr = `مطلوب ${typeObj.label_ar} في ${areaMapped.label_ar} بميزانية ${budgetNum.toLocaleString('en-US')} جنيه ${formData.paymentMethod === 'cash' ? 'كاش' : 'تسهيلات'}${formData.minSize ? ` بمساحة لا تقل عن ${formData.minSize} متر` : ''}. ${formData.notes ? `(${formData.notes})` : ''}`;
    const textEn = `Wanted: ${typeObj.label_en} in ${areaMapped.label_en} with a budget of ${budgetNum.toLocaleString('en-US')} EGP (${formData.paymentMethod})${formData.minSize ? `, min size ${formData.minSize} sqm` : ''}. ${formData.notes || ''}`;

    const newDemandPayload = {
      id: `dem-pub-${Date.now()}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 8)}`,
      clientName: formData.name.trim(),
      phone: fullPhone,
      whatsapp: fullWhatsapp,
      text_ar: textAr,
      text_en: textEn,
      area: formData.area,
      area_ar: areaObj.label_ar,
      area_en: areaObj.label_en,
      type: formData.type,
      budget: budgetNum,
      paymentMethod: formData.paymentMethod,
      timeframe: formData.timeframe,
      urgency: formData.timeframe === 'immediate' ? 'high' : formData.timeframe === 'within_1_month' ? 'high' : 'medium',
      minSize: formData.minSize,
      notes: formData.notes,
      timestamp: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      status: 'pending',
      source: 'public_web_demand_form'
    };

    try {
      if (onSubmitDemand) {
        await onSubmitDemand(newDemandPayload);
      }
      setIsSubmitting(false);
      setSubmittedSuccess(true);
    } catch (err) {
      console.error(err);
      setIsSubmitting(false);
      triggerToast?.(isAr ? 'حدث خطأ أثناء الإرسال، يرجى المحاولة ثانية' : 'Submission error, please try again', 'error');
    }
  };

  const handleResetAndClose = () => {
    setSubmittedSuccess(false);
    onClose();
  };

  return (
    <div className="track-modal-backdrop" onClick={handleResetAndClose} style={{ zIndex: 1200 }}>
      <div 
        className="track-modal-card" 
        onClick={(e) => e.stopPropagation()} 
        style={{ 
          maxWidth: '680px', 
          width: '95%', 
          maxHeight: '90vh', 
          overflowY: 'auto', 
          borderRadius: '20px', 
          border: '1px solid rgba(255, 202, 40, 0.35)', 
          boxShadow: '0 25px 50px -12px rgba(9, 35, 71, 0.5)' 
        }}
      >
        <button type="button" className="modal-close-btn" onClick={handleResetAndClose} aria-label="إغلاق">
          <X size={20} />
        </button>

        {submittedSuccess ? (
          <div style={{ padding: '30px 15px', textAlign: 'center', animation: 'fadeIn 0.4s ease' }}>
            <div style={{ 
              width: '70px', 
              height: '70px', 
              borderRadius: '50%', 
              background: 'rgba(16, 185, 129, 0.15)', 
              color: '#10b981', 
              display: 'flex', 
              alignItems: 'center', 
              justifyContent: 'center', 
              margin: '0 auto 20px', 
              border: '2px solid #10b981' 
            }}>
              <CheckCircle size={40} />
            </div>

            <h3 style={{ fontSize: '1.4rem', color: 'var(--text-primary)', marginBottom: '10px' }}>
              {isAr ? 'تم استلام طلبك العقاري بنجاح!' : 'Your Request Has Been Received!'}
            </h3>

            <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem', lineHeight: '1.7', maxWidth: '520px', margin: '0 auto 24px' }}>
              {isAr 
                ? 'شكراً لك! سيقوم فريق إدارة منصة 1Line بمراجعة مواصفات طلبك وتدقيقه، ثم نشره فوراً في قسم طلبات المشترين النشطة مع الحفاظ الكامل على خصوصية وأمان بياناتك الشخصية.'
                : 'Thank you! The 1Line team will review your demand specs and publish it to the active market demands with full identity protection.'}
            </p>

            <div style={{ 
              background: 'rgba(9, 35, 71, 0.6)', 
              border: '1px dashed var(--accent-gold)', 
              borderRadius: '12px', 
              padding: '16px', 
              margin: '0 auto 24px', 
              maxWidth: '480px', 
              textAlign: isAr ? 'right' : 'left' 
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--accent-gold)', fontWeight: 'bold', fontSize: '0.9rem', marginBottom: '8px' }}>
                <ShieldCheck size={16} />
                <span>{isAr ? 'حماية الخصوصية ومطابقة العروض' : 'Privacy Protection & Matching'}</span>
              </div>
              <p style={{ fontSize: '0.82rem', color: 'rgba(255,255,255,0.8)', margin: 0, lineHeight: '1.5' }}>
                {isAr 
                  ? 'لن يظهر اسمك أو رقم هاتفك للعامة. فقط عندما يتقدم مالك بعقار يطابق مواصفاتك سيقوم مستشارنا المعتمد بالتواصل معك مباشرة لإتمام المعاينة.'
                  : 'Your phone and identity remain strictly private. Our advisors will contact you once a verified matching unit is found.'}
              </p>
            </div>

            <button 
              type="button" 
              className="btn btn-primary" 
              onClick={handleResetAndClose}
              style={{ minWidth: '180px', margin: '0 auto' }}
            >
              <span>{isAr ? 'إغلاق ومتابعة التصفح' : 'Close & Continue'}</span>
            </button>
          </div>
        ) : (
          <>
            <div className="track-modal-header" style={{ marginBottom: '20px' }}>
              <div className="track-icon-wrap" style={{ background: 'linear-gradient(135deg, #0d48a1 0%, #0a3880 100%)', boxShadow: '0 4px 12px rgba(13, 72, 161, 0.3)' }}>
                <Zap size={22} className="text-gold" />
              </div>
              <h3 style={{ fontSize: '1.3rem', color: 'var(--text-primary)' }}>
                {isAr ? 'أضف طلبك العقاري للشراء أو الاستثمار' : 'Submit Your Property Acquisition Request'}
              </h3>
              <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                {isAr 
                  ? 'سجل مواصفات العقار المطلوب وميزانيتك لننشرها للبائعين والمطورين بسوهاج مع حماية كاملة لخصوصيتك.'
                  : 'Register your target property specifications to match with direct sellers in Sohag.'}
              </p>
            </div>

            <form onSubmit={handleSubmit} className="booking-form-wrap" style={{ gap: '16px' }}>
              {/* 🍯 Invisible Honeypot Anti-Bot Shield */}
              <div style={{ position: 'absolute', opacity: 0, zIndex: -1, pointerEvents: 'none', height: 0, overflow: 'hidden' }} aria-hidden="true">
                <input
                  type="text"
                  name="user_web_ref_field"
                  tabIndex="-1"
                  autoComplete="off"
                  value={hpField}
                  onChange={(e) => setHpField(e.target.value)}
                />
              </div>

              {/* Privacy Notice Banner */}
              <div style={{ 
                background: 'rgba(255, 202, 40, 0.12)', 
                border: '1px solid rgba(255, 202, 40, 0.35)', 
                borderRadius: '10px', 
                padding: '10px 14px', 
                display: 'flex', 
                alignItems: 'center', 
                gap: '10px', 
                fontSize: '0.8rem', 
                color: 'var(--brand-gold-warm, #f59e0b)' 
              }}>
                <ShieldCheck size={18} style={{ flexShrink: 0 }} />
                <span>
                  {isAr 
                    ? 'يخضع الطلب لمراجعة إدارة المنصة لضمان الجدية وتجنب العشوائية قبل النشر العام.' 
                    : 'All requests undergo admin review to verify authenticity before public listing.'}
                </span>
              </div>

              {/* Row 1: Property Type & Area */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>
                <div className="form-group-item">
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Building2 size={14} className="text-gold" />
                    <span>{isAr ? 'نوع العقار المطلوب' : 'Property Type'} *</span>
                  </label>
                  <select
                    value={formData.type}
                    onChange={(e) => setFormData({ ...formData, type: e.target.value })}
                    required
                  >
                    {PROP_TYPE_OPTIONS.map(opt => (
                      <option key={opt.value} value={opt.value}>
                        {isAr ? opt.label_ar : opt.label_en}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-group-item">
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <MapPin size={14} className="text-gold" />
                    <span>{isAr ? 'المنطقة المستهدفة' : 'Target Location / District'} *</span>
                  </label>
                  <select
                    value={formData.area}
                    onChange={(e) => setFormData({ ...formData, area: e.target.value })}
                    required
                  >
                    <option value="" disabled>{isAr ? 'اختار المنطقة' : 'Choose an area'}</option>
                    <AreaOptions areas={getAreas()} isAr={isAr} includeAll={false} />
                  </select>
                </div>
              </div>

              {/* Row 2: Budget & Payment Method */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>
                <div className="form-group-item">
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <DollarSign size={14} className="text-gold" />
                    <span>{isAr ? 'الميزانية المتاحة (جنيه مصري)' : 'Target Budget (EGP)'} *</span>
                  </label>
                  <input
                    type="number"
                    placeholder={isAr ? 'مثال: 3200000' : 'e.g. 3200000'}
                    value={formData.budget}
                    onChange={(e) => setFormData({ ...formData, budget: e.target.value })}
                    required
                    min="100000"
                    step="50000"
                  />
                </div>

                <div className="form-group-item">
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Clock size={14} className="text-gold" />
                    <span>{isAr ? 'طريقة السداد والتوقيت' : 'Payment & Readiness'} *</span>
                  </label>
                  <select
                    value={formData.timeframe}
                    onChange={(e) => setFormData({ ...formData, timeframe: e.target.value })}
                    required
                  >
                    {TIMEFRAME_OPTIONS.map(opt => (
                      <option key={opt.value} value={opt.value}>
                        {isAr ? opt.label_ar : opt.label_en}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Row 3: Min Size & Payment preference */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>
                <div className="form-group-item">
                  <label>{isAr ? 'المساحة المطلوبة التقريبية (م²)' : 'Min Area Size (Sqm)'}</label>
                  <input
                    type="number"
                    placeholder={isAr ? 'مثال: 150' : 'e.g. 150'}
                    value={formData.minSize}
                    onChange={(e) => setFormData({ ...formData, minSize: e.target.value })}
                  />
                </div>

                <div className="form-group-item">
                  <label>{isAr ? 'نظام السداد المفضل' : 'Payment Mode'}</label>
                  <select
                    value={formData.paymentMethod}
                    onChange={(e) => setFormData({ ...formData, paymentMethod: e.target.value })}
                  >
                    <option value="cash">{isAr ? 'كاش فوري (دفع كامل)' : '100% Full Cash'}</option>
                    <option value="installments">{isAr ? 'مقدم + أقساط مريحة' : 'Downpayment + Installments'}</option>
                    <option value="flexible">{isAr ? 'مرن حسب العرض والموقع' : 'Flexible based on deal'}</option>
                  </select>
                </div>
              </div>

              {/* Notes & Special specs */}
              <div className="form-group-item">
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <FileText size={14} className="text-gold" />
                  <span>{isAr ? 'شروط أو مواصفات خاصة (الدور، الواجهة، الشارع...)' : 'Specific Requirements / Notes'}</span>
                </label>
                <textarea
                  rows={2}
                  placeholder={isAr ? 'مثال: يفضل دور ثاني أو ثالث، واجهة بحرية، تشطيب سوبر لوكس أو نصف تشطيب...' : 'e.g. 2nd or 3rd floor preferred, sea/north facing, super lux finish...'}
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    background: 'var(--bg-input, rgba(255,255,255,0.05))',
                    border: '1px solid var(--border-light, rgba(255,255,255,0.15))',
                    color: 'var(--text-primary)',
                    fontSize: '0.88rem',
                    resize: 'none'
                  }}
                />
              </div>

              {/* Section Divider: Contact Info */}
              <div style={{ 
                borderTop: '1px solid var(--border-light, rgba(255,255,255,0.12))', 
                paddingTop: '14px', 
                marginTop: '4px' 
              }}>
                <h4 style={{ fontSize: '0.9rem', color: 'var(--text-primary)', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <User size={15} className="text-gold" />
                  <span>{isAr ? 'بيانات التواصل (خاصة ومحمية للإدارة فقط)' : 'Your Contact Details (Protected for Admin Only)'}</span>
                </h4>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>
                  <div className="form-group-item">
                    <label>{isAr ? 'الاسم بالكامل' : 'Your Full Name'} *</label>
                    <input
                      type="text"
                      placeholder={isAr ? 'الاسم الكريم' : 'Full Name'}
                      value={formData.name}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      required
                    />
                  </div>

                  <div className="form-group-item">
                    <PhoneInputField
                      label={isAr ? 'رقم الهاتف الأساسي *' : 'Primary Phone Number *'}
                      value={formData.phone}
                      onChange={(val) => setFormData({ ...formData, phone: val })}
                      country={phoneCountry}
                      onCountryChange={setPhoneCountry}
                      error={phoneError}
                      required
                    />
                  </div>
                </div>

                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '12px', fontSize: '0.85rem', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={whatsappSameAsPhone}
                    onChange={(e) => {
                      setWhatsappSameAsPhone(e.target.checked);
                      if (whatsappError) setWhatsappError('');
                    }}
                  />
                  <span>{isAr ? 'رقم الواتساب نفس رقم الهاتف اللي فوق' : 'My WhatsApp is the same as the phone number above'}</span>
                </label>

                {!whatsappSameAsPhone && (
                  <div style={{ marginTop: '10px' }}>
                    <PhoneInputField
                      label={isAr ? 'رقم الواتساب * (إلزامي لإرسال العروض والمطابقات)' : 'WhatsApp Number * (Required for Matches)'}
                      value={formData.whatsapp}
                      onChange={(val) => {
                        setFormData({ ...formData, whatsapp: val });
                        if (whatsappError) setWhatsappError('');
                      }}
                      country={whatsappCountry}
                      onCountryChange={setWhatsappCountry}
                      error={whatsappError}
                      required
                    />
                  </div>
                )}
              </div>

              {/* Submit Button */}
              <button 
                type="submit" 
                className="btn btn-primary btn-full" 
                disabled={isSubmitting}
                style={{ 
                  marginTop: '8px', 
                  padding: '14px', 
                  fontSize: '0.98rem', 
                  fontWeight: 'bold', 
                  display: 'flex', 
                  alignItems: 'center', 
                  justifyContent: 'center', 
                  gap: '8px' 
                }}
              >
                {isSubmitting ? (
                  <span>{isAr ? 'جاري إرسال الطلب للمراجعة...' : 'Submitting for Review...'}</span>
                ) : (
                  <>
                    <Send size={18} />
                    <span>{isAr ? 'إرسال الطلب لمراجعة الإدارة والنشر' : 'Submit Demand for Admin Review & Listing'}</span>
                  </>
                )}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
