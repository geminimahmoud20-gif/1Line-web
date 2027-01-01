import { useState, useRef, useEffect } from 'react';
import useTeamMembers from '../../hooks/useTeamMembers';
import { assignmentUpdates } from '../../utils/assignees';
import { UserPlus, Save } from 'lucide-react';
import { PROPERTY_TYPES } from '../../data/propertiesData';
import { getAreas } from '../../utils/areasData';
import { isValidPhoneNumber } from '../../utils/securityShield';
import DeskOptions from './DeskOptions';
import { DESK_BY_ROLE } from '../../utils/rbacRules';
import useBodyScrollLock from '../../hooks/useBodyScrollLock';
import AreaOptions from '../common/AreaOptions';
import { nameProblem, nameNote, phoneProblem } from '../../utils/contactValidation';
import { matchAnswersFromManualIntake } from '../../utils/buyerMatch';
import { validateInstallmentPlan } from '../../utils/buyerRequest';

export default function AddLeadModal({
  isOpen,
  onClose,
  onAddLead,
  leads = [],
  lang = 'ar',
  triggerToast,
  userRole = 'super_admin',
  initialType = 'buyer'
}) {
  // People on the team, for «المستشار المسؤول» by name
  const teamMembers = useTeamMembers();
  const isAr = lang === 'ar';
  // A broker's own registered profile (src/components/BrokerPortal.jsx): picking one here ties this
  // deal to his file (utils/brokerFile.js) without ever asking for his client's real name or phone.
  const brokers = leads.filter((l) => l && l.type === 'broker' && !l.isArchived);
  const [isBrokerDeal, setIsBrokerDeal] = useState(false);
  const [brokerId, setBrokerId] = useState('');
  const selectedBroker = brokers.find((b) => b.id === brokerId) || null;
  useBodyScrollLock(isOpen);
  const isSubmittingRef = useRef(false);
  const mouseDownOnBackdropRef = useRef(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !isSubmittingRef.current) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Lazy initialiser: the default follow-up date is computed once, not on every render
  const [formData, setFormData] = useState(() => ({
    name: '',
    phone: '',
    whatsapp: '',
    altPhone: '',
    cityOrExpat: 'سوهاج',
    type: initialType,
    status: 'new',
    temperature: '',
    budget: '',
    area: '', // nothing preselected: 'east' was saved even after the area was deleted
    propertyType: 'apartment',
    financing: 'cash',
    minSize: '',
    down: '',
    monthly: '',
    assignedTo: DESK_BY_ROLE[userRole] || 'Sales Advisor Team',
    source: 'اتصال مباشر / هاتف',
    nextActionNote: 'مكالمة هاتفية لتأكيد المواصفات والميزانية',
    nextFollowUpAt: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    notes: '',
    tags: []
  }));

  // The broker's own number carries the deal — never the real client's, which stays with him
  const effectivePhone = isBrokerDeal ? (selectedBroker?.phone || '') : formData.phone;
  const effectiveWhatsapp = isBrokerDeal ? (selectedBroker?.whatsapp || selectedBroker?.phone || '') : formData.whatsapp;

  if (!isOpen) return null;

  const AVAILABLE_TAGS = [
    { id: 'vip', name_ar: 'VIP كاش', name_en: 'VIP Cash' },
    { id: 'expat', name_ar: 'مغترب بالخليج', name_en: 'Gulf Expat' },
    { id: 'investor', name_ar: 'مستثمر تجاري', name_en: 'Commercial Investor' },
    { id: 'urgent', name_ar: 'مستعجل للشراء', name_en: 'Urgent Buyer' },
    { id: 'installment', name_ar: 'يفضل التقسيط', name_en: 'Installments Preferred' }
  ];

  const handleToggleTag = (tagText) => {
    const current = formData.tags || [];
    if (current.includes(tagText)) {
      setFormData({ ...formData, tags: current.filter(t => t !== tagText) });
    } else {
      setFormData({ ...formData, tags: [...current, tagText] });
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;

    const nameTrimmed = formData.name.trim();
    const whatsappTrimmed = (effectiveWhatsapp || effectivePhone || '').trim();

    if (isBrokerDeal) {
      if (!brokerId) {
        if (triggerToast) triggerToast(isAr ? 'اختار الوسيط صاحب الصفقة دي' : 'Choose the broker this deal belongs to', 'error');
        return;
      }
      // A deal brought by a broker: a short reference, never the real client's name
      if (nameTrimmed.length < 2 || nameTrimmed.length > 80) {
        if (triggerToast) triggerToast(isAr ? 'اكتب مرجع قصير للصفقة (من غير اسم العميل الحقيقي)' : 'Enter a short deal reference (not the client\'s real name)', 'error');
        return;
      }
    } else {
      // Same rule as the site's forms: first and family name, letters only
      const nameErr = nameProblem(nameTrimmed, isAr);
      if (nameErr) {
        if (triggerToast) triggerToast(nameErr, 'error');
        return;
      }
    }

    if (!whatsappTrimmed) {
      if (triggerToast) triggerToast(isAr ? 'الرجاء إدخال رقم الواتساب (إلزامي للتواصل وإرسال العروض)!' : 'WhatsApp number is required!', 'error');
      return;
    }

    const badPhone = [
      [effectivePhone, isAr ? 'رقم الهاتف الأساسي' : 'Primary phone'],
      [effectiveWhatsapp, isAr ? 'رقم الواتساب' : 'WhatsApp'],
      [formData.altPhone, isAr ? 'الرقم البديل' : 'Alternate phone']
    ].find(([value]) => value && value.trim() && !isValidPhoneNumber(value));
    if (badPhone) {
      if (triggerToast) triggerToast(`${badPhone[1]}: ${phoneProblem(badPhone[0], null, isAr)}`, 'error');
      return;
    }

    if (!formData.area) {
      if (triggerToast) triggerToast(isAr ? 'الرجاء تحديد الموقع / المنطقة بسوهاج (إلزامي)!' : 'Target Location/Area is required!', 'error');
      return;
    }

    if (!formData.propertyType) {
      if (triggerToast) triggerToast(isAr ? 'الرجاء تحديد العقارات المهتم بها / نوع العقار (إلزامي)!' : 'Interested Property Type is required!', 'error');
      return;
    }

    if (formData.financing === 'installments') {
      const instCheck = validateInstallmentPlan({ down: formData.down, monthly: formData.monthly, isAr });
      if (!instCheck.ok) {
        if (triggerToast) triggerToast(instCheck.message, 'error');
        return;
      }
    }

    try {
      isSubmittingRef.current = true;
      // Buyers and investors get a matchAnswers (the same shape the public «رشح لي عقاري» wizard and
      // the drawer's own «طلب العميل» editor write), so matching works right from creation instead of
      // waiting for someone to fill it in later from the Matching tab.
      const matchAnswers = matchAnswersFromManualIntake({
        type: formData.type,
        propertyType: formData.propertyType,
        area: formData.area,
        financing: formData.financing,
        budget: formData.budget,
        down: formData.down,
        monthly: formData.monthly,
        minSize: formData.minSize
      });
      const leadPayload = {
        name: nameTrimmed,
        phone: effectivePhone.trim() || whatsappTrimmed,
        whatsapp: whatsappTrimmed,
        altPhone: formData.altPhone,
        cityOrExpat: formData.cityOrExpat,
        type: formData.type,
        ...(isBrokerDeal && brokerId ? { brokerId } : {}),
        status: 'new',
        temperature: formData.temperature,
        // A desk, or a person by name with their desk (utils/assignees)
        ...assignmentUpdates({}, formData.assignedTo, teamMembers),
        financing: formData.financing,
        tags: formData.tags,
        notes: formData.notes,
        source: formData.source || 'اتصال مباشر / هاتف',
        nextActionNote: formData.nextActionNote || 'مكالمة متابعة أولية',
        nextFollowUpAt: formData.nextFollowUpAt,
        followUp: formData.nextActionNote || 'مكالمة متابعة أولية',
        timestamp: new Date().toISOString(),
        details: {
          budget: formData.budget,
          expectedPrice: formData.budget,
          area: formData.area,
          propertyType: formData.propertyType,
          ...(matchAnswers ? { matchAnswers } : {})
        }
      };

      if (onAddLead) {
        onAddLead(leadPayload);
      }

      if (triggerToast) {
        triggerToast(isAr ? `تم تسجيل العميل الجديد (${nameTrimmed}) بنجاح! 👤` : 'Lead added successfully!', 'success');
      }

      onClose();
    } finally {
      isSubmittingRef.current = false;
    }
  };

  return (
    <div
      className="track-modal-backdrop"
      onMouseDown={(e) => { mouseDownOnBackdropRef.current = e.target === e.currentTarget; }}
      onClick={(e) => {
        if (e.target === e.currentTarget && mouseDownOnBackdropRef.current && !isSubmittingRef.current) {
          onClose();
        }
      }}
    >
      <div
        className="property-form-modal-card animate-fadeIn"
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-lead-title"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '720px', width: '95%' }}
      >
        <div className="modal-form-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <UserPlus size={22} className="text-gold" />
            <div>
              <h3 id="add-lead-title" style={{ margin: 0 }}>
                {isAr ? 'إضافة عميل جديد يدوياً إلى قاعدة البيانات' : 'Register New Lead Manually'}
              </h3>
              <small style={{ color: 'var(--crm-muted)' }}>
                {isAr ? 'تسجيل بيانات العملاء القادمين عبر الاتصال المباشر أو زيارة المقر' : 'Add walk-in / direct call client to CRM'}
              </small>
            </div>
          </div>
          <button type="button" className="drawer-close-btn" onClick={onClose} aria-label={isAr ? 'إغلاق' : 'Close'}>✕</button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: '20px' }}>
          <div className="cms-form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '14px' }}>
            {/* Broker deal toggle: no real client name or phone — his own number carries the deal */}
            <div className="form-group-item" style={{ gridColumn: '1 / -1' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={isBrokerDeal}
                  onChange={(e) => {
                    setIsBrokerDeal(e.target.checked);
                    if (!e.target.checked) setBrokerId('');
                    // «Broker» stops being a valid classification here once this is checked
                    else if (formData.type === 'broker') setFormData((f) => ({ ...f, type: 'buyer' }));
                  }}
                />
                {isAr ? 'الصفقة دي جايه عن طريق وسيط (من غير اسم أو رقم العميل الحقيقي)' : 'This deal came through a broker (no real client name or phone)'}
              </label>
            </div>

            {isBrokerDeal && (
              <div className="form-group-item">
                <label>{isAr ? 'الوسيط صاحب الصفقة *' : 'The broker *'}</label>
                <select required value={brokerId} onChange={(e) => setBrokerId(e.target.value)}>
                  <option value="" disabled>{isAr ? 'اختار وسيط' : 'Choose a broker'}</option>
                  {brokers.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}{b.phone ? ` — ${b.phone}` : ''}</option>
                  ))}
                </select>
                {!brokers.length && (
                  <small role="note" style={{ color: 'var(--ui-warning)' }}>
                    {isAr ? 'مفيش وسطاء مسجلين لسه — سجّله الأول من بوابة الوسطاء' : 'No brokers registered yet — register one from the broker portal first'}
                  </small>
                )}
              </div>
            )}

            {/* Name (or, for a broker's deal, a reference that never names the real client) */}
            <div className="form-group-item">
              <label>{isBrokerDeal ? (isAr ? 'مرجع الصفقة *' : 'Deal reference *') : (isAr ? 'اسم العميل بالكامل *' : 'Full Name *')}</label>
              <input
                type="text"
                required
                placeholder={isBrokerDeal ? (isAr ? 'مثال: شقة اكتوبر' : 'e.g. October apartment') : (isAr ? 'مثال: أ. أحمد عبد العال' : 'e.g. Ahmed Ali')}
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              />
              {!isBrokerDeal && nameNote(formData.name, isAr) && <small role="note" style={{ color: 'var(--ui-warning)' }}>{nameNote(formData.name, isAr)}</small>}
            </div>

            {/* Primary Phone */}
            <div className="form-group-item">
              <label>{isAr ? 'رقم الهاتف الأساسي' : 'Primary Phone'}</label>
              <input
                type="tel"
                inputMode="tel"
                dir="ltr"
                autoComplete="off"
                maxLength={20}
                readOnly={isBrokerDeal}
                title={isBrokerDeal ? (isAr ? 'رقم الوسيط نفسه — العميل يفضل سري' : 'The broker\'s own number — the client stays confidential') : undefined}
                placeholder="010XXXXXXXX"
                value={effectivePhone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
              />
            </div>

            {/* WhatsApp */}
            <div className="form-group-item">
              <label>{isAr ? 'رقم الواتساب * (أو الهاتف):' : 'WhatsApp Number * (or Phone):'}</label>
              <input
                type="tel"
                inputMode="tel"
                dir="ltr"
                autoComplete="off"
                maxLength={20}
                required={!isBrokerDeal && !formData.phone?.trim()}
                readOnly={isBrokerDeal}
                placeholder="010XXXXXXXX"
                value={effectiveWhatsapp}
                onChange={(e) => setFormData({ ...formData, whatsapp: e.target.value })}
              />
            </div>

            {/* City / Expat */}
            <div className="form-group-item">
              <label>{isAr ? 'محل الإقامة / الاغتراب:' : 'City / Expat Location:'}</label>
              <input
                type="text"
                placeholder="مثال: سوهاج / السعودية"
                value={formData.cityOrExpat}
                onChange={(e) => setFormData({ ...formData, cityOrExpat: e.target.value })}
              />
            </div>

            {/* Type: with «via broker» checked, this is the deal the broker is bringing (buyer/seller/…),
                not the broker's own profile — that classification is reserved for his separate record
                (the one the «via broker» select above picks), so it's hidden here to avoid the mix-up. */}
            <div className="form-group-item">
              <label>{isAr ? 'تصنيف العميل:' : 'Lead Classification:'}</label>
              <select
                value={formData.type}
                onChange={(e) => setFormData({ ...formData, type: e.target.value })}
              >
                <option value="buyer">{isAr ? 'مشتري' : 'Buyer'}</option>
                <option value="seller">{isAr ? 'بائع / مالك' : 'Seller / owner'}</option>
                <option value="investor">{isAr ? 'مستثمر' : 'Investor'}</option>
                {!isBrokerDeal && <option value="broker">{isAr ? 'وسيط عقاري' : 'Broker'}</option>}
                <option value="request">{isAr ? 'طلب خاص' : 'Special request'}</option>
              </select>
              {isBrokerDeal && (
                <small role="note">
                  {isAr
                    ? 'ده نوع الصفقة اللي الوسيط جايبها (شراء/بيع/استثمار)، مش تصنيف الوسيط نفسه'
                    : "This is the deal's own type (buy/sell/invest), not the broker's classification"}
                </small>
              )}
            </div>

            {/* Area */}
            <div className="form-group-item">
              <label>{isAr ? 'الموقع / المنطقة بسوهاج * (إلزامي):' : 'Target Location / Area * (Required):'}</label>
              <select
                required
                value={formData.area}
                onChange={(e) => setFormData({ ...formData, area: e.target.value })}
              >
                <option value="" disabled>{isAr ? 'اختار المنطقة' : 'Choose an area'}</option>
                <AreaOptions areas={getAreas()} isAr={isAr} includeAll={false} />
              </select>
            </div>

            {/* Property Type */}
            <div className="form-group-item">
              <label>{isAr ? 'العقارات المهتم بها / نوع العقار * (إلزامي):' : 'Interested Property Type * (Required):'}</label>
              <select
                required
                value={formData.propertyType}
                onChange={(e) => setFormData({ ...formData, propertyType: e.target.value })}
              >
                {PROPERTY_TYPES.filter(t => t.id !== 'all').map(t => (
                  <option key={t.id} value={t.id}>{isAr ? t.name_ar : t.name_en}</option>
                ))}
              </select>
            </div>

            {/* Payment method */}
            <div className="form-group-item">
              <label>{isAr ? 'طريقة السداد:' : 'Payment method:'}</label>
              <select
                value={formData.financing}
                onChange={(e) => setFormData({ ...formData, financing: e.target.value })}
              >
                <option value="cash">{isAr ? 'كاش فوري' : 'Cash'}</option>
                <option value="installments">{isAr ? 'تقسيط على دفعات' : 'Installments'}</option>
                <option value="mortgage">{isAr ? 'تمويل عقاري' : 'Mortgage'}</option>
              </select>
            </div>

            {/* Budget (cash) or down payment + monthly installment */}
            {formData.financing === 'cash' ? (
              <div className="form-group-item">
                <label>{isAr ? 'الميزانية (≥ 1,000,000 بمعدل 100,000):' : 'Budget (≥ 1,000,000, step 100k):'}</label>
                <input
                  type="text"
                  placeholder="1,000,000"
                  value={formData.budget}
                  onChange={(e) => setFormData({ ...formData, budget: e.target.value })}
                />
              </div>
            ) : (
              <>
                <div className="form-group-item">
                  <label>{isAr ? 'أقصى مقدم (ج.م — لا يقل عن 250,000):' : 'Max down payment (EGP, min 250,000):'}</label>
                  <input
                    type="text"
                    placeholder="250,000"
                    value={formData.down}
                    onChange={(e) => setFormData({ ...formData, down: e.target.value })}
                  />
                </div>
                <div className="form-group-item">
                  <label>{isAr ? 'أقصى قسط شهري (25,000 ومضاعفاتها):' : 'Max monthly (25,000 & multiples):'}</label>
                  <input
                    type="text"
                    placeholder="25,000"
                    value={formData.monthly}
                    onChange={(e) => setFormData({ ...formData, monthly: e.target.value })}
                  />
                </div>
              </>
            )}

            {/* Minimum size the client needs — lets the matching engine fit units to a buyer/investor */}
            {(formData.type === 'buyer' || formData.type === 'investor') && (
              <div className="form-group-item">
                <label>{isAr ? 'أقل مساحة مطلوبة (م²):' : 'Min size needed (m²):'}</label>
                <input
                  type="text"
                  inputMode="numeric"
                  placeholder="مثال: 120"
                  value={formData.minSize}
                  onChange={(e) => setFormData({ ...formData, minSize: e.target.value })}
                />
              </div>
            )}

            {/* Temperature */}
            <div className="form-group-item">
              <label>{isAr ? 'درجة حرارة الشراء:' : 'Temperature:'}</label>
              <select
                value={formData.temperature}
                onChange={(e) => setFormData({ ...formData, temperature: e.target.value })}
              >
                <option value="">{isAr ? 'غير محددة' : 'Not set'}</option>
                <option value="hot">{isAr ? 'ساخن جداً' : 'Hot'}</option>
                <option value="warm">{isAr ? 'دافئ' : 'Warm'}</option>
                <option value="cold">{isAr ? 'بارد' : 'Cold'}</option>
              </select>
            </div>

            {/* Assigned Agent */}
            <div className="form-group-item">
              <label>{isAr ? 'المستشار المسؤول:' : 'Assigned Agent:'}</label>
              <select
                value={formData.assignedTo}
                onChange={(e) => setFormData({ ...formData, assignedTo: e.target.value })}
              >
                <DeskOptions role={userRole} current={formData.assignedTo} lang={lang} people={teamMembers} />
              </select>
            </div>

            {/* Lead Source */}
            <div className="form-group-item">
              <label>{isAr ? 'مصدر العميل:' : 'Lead Source:'}</label>
              <select
                value={formData.source}
                onChange={(e) => setFormData({ ...formData, source: e.target.value })}
              >
                <option value="اتصال مباشر / هاتف">{isAr ? 'اتصال مباشر / هاتف' : 'Direct Call'}</option>
                <option value="واتساب مباشر">{isAr ? 'واتساب مباشر' : 'Direct WhatsApp'}</option>
                <option value="إعلان فيسبوك / انستغرام">{isAr ? 'إعلان فيسبوك / انستغرام' : 'Social Media Ad'}</option>
                <option value="زيارة مقر الشركة">{isAr ? 'زيارة مقر الشركة' : 'Office Walk-in'}</option>
                <option value="ترشيح عميل سابق">{isAr ? 'ترشيح عميل سابق' : 'Referral'}</option>
                <option value="الموقع الإلكتروني">{isAr ? 'استمارة الموقع' : 'Website Form'}</option>
              </select>
            </div>

            {/* Next Action Note */}
            <div className="form-group-item" style={{ gridColumn: '1 / -1' }}>
              <label>{isAr ? 'الإجراء القادم المباشر (Next Action) *:' : 'Next Action *:'}</label>
              <input
                type="text"
                required
                placeholder={isAr ? 'مثال: مكالمة لتحديد موعد معاينة ميدانية' : 'e.g. Call to schedule viewing'}
                value={formData.nextActionNote}
                onChange={(e) => setFormData({ ...formData, nextActionNote: e.target.value })}
              />
            </div>

            {/* Next Action Date */}
            <div className="form-group-item">
              <label>{isAr ? 'تاريخ المتابعة القادمة:' : 'Follow-up Date:'}</label>
              <input
                type="date"
                min={new Date().toISOString().split('T')[0]}
                value={formData.nextFollowUpAt}
                onChange={(e) => setFormData({ ...formData, nextFollowUpAt: e.target.value })}
              />
            </div>
          </div>

          {/* Tags */}
          <div style={{ marginTop: '14px' }}>
            <label style={{ fontSize: 'var(--crm-text-sm)', fontWeight: 'bold', display: 'block', marginBottom: '6px' }}>
              {isAr ? 'الوسوم وتصنيف العميل:' : 'Tags:'}
            </label>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {AVAILABLE_TAGS.map(tagObj => {
                const isSelected = (formData.tags || []).includes(tagObj.name_ar);
                return (
                  <button
                    key={tagObj.id}
                    type="button"
                    onClick={() => handleToggleTag(tagObj.name_ar)}
                    style={{
                      background: isSelected ? 'var(--crm-accent-soft)' : 'rgba(255,255,255,0.04)',
                      color: isSelected ? 'var(--crm-accent-text)' : 'var(--crm-muted)',
                      border: isSelected ? '1px solid var(--crm-accent)' : '1px solid var(--border-light)',
                      borderRadius: 'var(--radius-pill)',
                      padding: '4px 10px',
                      fontSize: 'var(--crm-text-xs)',
                      cursor: 'pointer'
                    }}
                  >
                    {tagObj.name_ar}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Initial Notes */}
          <div className="form-group-item" style={{ marginTop: '14px' }}>
            <label>{isAr ? 'ملاحظات وتفاصيل طلب العميل:' : 'Initial Notes:'}</label>
            <textarea
              rows="3"
              className="form-input"
              style={{ width: '100%', resize: 'vertical' }}
              placeholder={isAr ? 'اكتب ملاحظات المكالمة وشروط العميل...' : 'Enter client requirements...'}
              value={formData.notes}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
            />
          </div>

          <div className="cms-modal-actions" style={{ marginTop: '20px' }}>
            <button type="button" className="btn btn-outline" onClick={onClose}>
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button type="submit" className="btn btn-primary" style={{ background: 'var(--gradient-gold)' }}>
              <Save size={16} />
              <span>{isAr ? 'تسجيل العميل وحفظه' : 'Save & Register Lead'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
