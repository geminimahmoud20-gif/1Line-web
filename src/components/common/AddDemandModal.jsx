import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  X, Send, MapPin, ShieldCheck, ClipboardList,
  ArrowRight, ArrowLeft, Check, Building2, Home, Store, Briefcase,
  Building, Sprout, Trees, Factory, Warehouse, LandPlot,
  Wallet, CalendarClock, Shuffle, Zap, Clock, Hourglass, FileText, ChevronDown
} from 'lucide-react';
import PhoneInputField from '../PhoneInputField';
import { SUPPORTED_COUNTRIES } from '../../utils/phoneCountries';
import { getAreas } from '../../utils/areasData';
import { groupedAreas, shortAreaName, mainAreaOf } from '../../utils/areaLookup';
import { checkFormSpamProtection } from '../../utils/securityShield';
import { nameProblem } from '../../utils/contactValidation';
import { matchAnswersFromManualIntake, rankUnits } from '../../utils/buyerMatch';
import { validateInstallmentPlan, validateCashBudget } from '../../utils/buyerRequest';
import { thumbUrl } from '../../utils/imageThumbs';
import ProgressRing from './ProgressRing';
import { ringMessage } from '../../utils/ringMessage';
import Advisor from '../match/Advisor';
import { useClientAuth } from '../../context/ClientAuthContext';
import '../../styles/match-page.css';

const PROP_TYPE_OPTIONS = [
  { value: 'apartment', label_ar: 'شقة سكنية', label_en: 'Apartment', Icon: Building2 },
  { value: 'villa', label_ar: 'فيلا / تاون هاوس', label_en: 'Villa / Townhouse', Icon: Home },
  { value: 'land', label_ar: 'أرض استثمارية / بناء', label_en: 'Land / Plot', Icon: MapPin },
  { value: 'retail', label_ar: 'محل تجاري / فرنشايز', label_en: 'Commercial Retail Shop', Icon: Store },
  { value: 'office', label_ar: 'مكتب إداري / عيادة', label_en: 'Admin Office / Clinic', Icon: Briefcase },
  { value: 'building', label_ar: 'عمارة / برج سكني', label_en: 'Entire Building', Icon: Building },
  { value: 'agri_land', label_ar: 'أرض زراعية', label_en: 'Farmland', Icon: Sprout },
  { value: 'farm', label_ar: 'مزرعة / حديقة فاكهة', label_en: 'Farm / Orchard', Icon: Trees },
  { value: 'factory', label_ar: 'مصنع / ورشة', label_en: 'Factory / Workshop', Icon: Factory },
  { value: 'warehouse', label_ar: 'مخزن / مستودع', label_en: 'Warehouse', Icon: Warehouse },
  { value: 'industrial_land', label_ar: 'أرض صناعية', label_en: 'Industrial Land', Icon: LandPlot }
];

const PAYMENT_METHOD_OPTIONS = [
  { value: 'cash', label_ar: 'كاش فوري', label_en: 'Full cash', sub_ar: 'المبلغ كله مرة واحدة', sub_en: 'Full amount at once', text_ar: 'كاش', text_en: 'cash', Icon: Wallet },
  { value: 'installments', label_ar: 'تقسيط', label_en: 'Installments', sub_ar: 'مقدم وقسط شهري', sub_en: 'Downpayment + monthly instalment', text_ar: 'تسهيلات', text_en: 'installments', Icon: CalendarClock },
  { value: 'flexible', label_ar: 'مرن', label_en: 'Flexible', sub_ar: 'حسب العرض والموقع', sub_en: 'Whatever fits the deal', text_ar: 'مرن حسب العرض', text_en: 'flexible', Icon: Shuffle }
];

// Pure timing, deliberately free of any payment wording ("كاش"/"تسهيلات") — that question is
// paymentMethod's job alone. Mixing the two let a visitor pick "فوري كاش" then "أقساط" elsewhere,
// publishing a demand that contradicted itself.
const TIMEFRAME_OPTIONS = [
  { value: 'immediate', label_ar: 'جاهز للشراء فوراً', label_en: 'Ready now', sub_ar: 'عايز أقفل بسرعة', sub_en: 'Want to close fast', urgency: 'high', Icon: Zap },
  { value: 'within_1_month', label_ar: 'خلال شهر', label_en: 'Within a month', sub_ar: 'جاهز للتعاقد', sub_en: 'Ready to sign', urgency: 'high', Icon: Clock },
  { value: 'within_3_months', label_ar: 'خلال 3 أشهر', label_en: 'Within 3 months', sub_ar: 'مفيش استعجال كبير', sub_en: 'No big rush', urgency: 'medium', Icon: Hourglass },
  { value: 'flexible', label_ar: 'مرن، مفيش وقت محدد', label_en: 'Flexible, no deadline', sub_ar: 'لو العرض يستاهل', sub_en: 'If the deal is right', urgency: 'low', Icon: Shuffle }
];

// One question per screen (the «رشح لي عقاري» pattern) instead of a wall of fields: each screen
// only ever asks one thing, in the 1Line advisor's voice. 'matchcheck' is not a question the
// visitor answers — it's an inserted checkpoint (see below) — so it carries no q/hint text.
const QUESTIONS = [
  { id: 'type', q_ar: 'بتدوّر على أنهي نوع عقار؟', q_en: 'What are you looking for?', hint_ar: 'كل نوع عقار سوقه مختلف، فهنفهم طلبك صح من الأول.', hint_en: 'Each type has its own market, so we get your request right.' },
  { id: 'area', q_ar: 'في أنهي منطقة؟', q_en: 'In which area?', hint_ar: 'اختار منطقة واحدة تناسبك.', hint_en: 'Pick the area that suits you.' },
  { id: 'budget', q_ar: 'في حدود كام ميزانيتك؟', q_en: 'What is your budget?', hint_ar: 'رقم تقريبي كفاية، ومش بيتبعت لحد غير فريقنا.', hint_en: 'A rough number is enough, and it stays private.' },
  { id: 'payment', q_ar: 'حابب تدفع إزاي؟', q_en: 'How would you like to pay?', hint_ar: 'عشان نوصف طلبك صح للبائعين المحتملين.', hint_en: 'So we describe your request accurately to sellers.' },
  { id: 'matchcheck' },
  { id: 'timeframe', q_ar: 'مستعجل على الشراء، ولا ممكن تستنى؟', q_en: 'In a hurry, or can you wait?', hint_ar: 'بيوضح للبائع مدى جديتك، من غير ما يأثر في السعر.', hint_en: 'Shows the seller how serious you are.' },
  { id: 'details', q_ar: 'حابب تضيف حاجة تانية؟', q_en: 'Anything else to add?', hint_ar: 'المساحة والملاحظات اختياريين — سيبهم فاضيين لو مش متأكد.', hint_en: 'Size and notes are optional — leave blank if unsure.' },
  { id: 'contact', q_ar: 'آخر حاجة، إزاي نتواصل معاك؟', q_en: 'Last step — how do we reach you?', hint_ar: 'بياناتك خاصة ومحمية، ومش هتظهر للعامة أبداً.', hint_en: 'Your details stay private and are never shown publicly.' }
];

const digits = (v) => String(v ?? '').replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/\D/g, '').slice(0, 9);
const money = (v) => (v ? Number(v).toLocaleString('en-US') : '');

function OptionButton({ checked, onClick, Icon, label, sub }) {
  return (
    <button type="button" role="radio" aria-checked={checked}
      className={`mt-option${checked ? ' is-on' : ''}`} onClick={onClick}>
      <span className="mt-option-icon"><Icon size={20} aria-hidden="true" /></span>
      <span className="mt-option-text"><strong>{label}</strong>{sub && <small>{sub}</small>}</span>
    </button>
  );
}

// Area step: a flat ~20-chip list reads as noise, so sub-areas are grouped under their main area
// (the same main/sub split the CRM's area manager already arranges areas into) — a main area with
// sub-areas opens into its own short block instead of adding to one long row of near-duplicate chips.
function AreaGroupChips({ groups, areasList, isAr, L, selectedArea, chooseArea, expandedMainId, setExpandedMainId }) {
  // expandedMainId: null = follow the current selection's group; '__none' = user explicitly
  // collapsed it; an id = user explicitly opened that group. Derived here, not synced via effect.
  const autoMain = selectedArea ? mainAreaOf(selectedArea, areasList) : null;
  const autoMainId = autoMain && autoMain.id !== selectedArea ? autoMain.id : null;
  const openGroupId = expandedMainId === null ? autoMainId : (expandedMainId === '__none' ? null : expandedMainId);

  return (
    <div className="mt-chips mt-chips--areas" role="radiogroup" aria-label={L('المنطقة', 'Area')}>
      {groups.map(({ main, children }) => {
        const mainLabel = isAr ? (main.label_ar || main.name_ar) : (main.label_en || main.name_en);
        if (children.length === 0) {
          const on = selectedArea === main.id;
          return (
            <button key={main.id} type="button" aria-pressed={on} className={`mt-chip${on ? ' is-on' : ''}`} onClick={() => chooseArea(main.id)}>
              {on ? <Check size={15} aria-hidden="true" /> : <MapPin size={15} aria-hidden="true" />}
              {mainLabel}
            </button>
          );
        }
        const isMainSelected = selectedArea === main.id;
        const isExpanded = openGroupId === main.id;
        return (
          <div key={main.id} className="mt-area-group">
            <button
              type="button"
              aria-expanded={isExpanded}
              className={`mt-chip${isMainSelected ? ' is-on' : ''}${isExpanded ? ' is-expanded' : ''}`}
              onClick={() => setExpandedMainId(isExpanded ? '__none' : main.id)}
            >
              {isMainSelected ? <Check size={15} aria-hidden="true" /> : <MapPin size={15} aria-hidden="true" />}
              {mainLabel}
              <ChevronDown size={14} aria-hidden="true" className="mt-area-group-chevron" />
            </button>
            {isExpanded && (
              <div className="mt-area-subchips">
                <button
                  type="button"
                  aria-pressed={isMainSelected}
                  className={`mt-chip is-small${isMainSelected ? ' is-on' : ''}`}
                  onClick={() => chooseArea(main.id)}
                >
                  {isMainSelected && <Check size={14} aria-hidden="true" />}
                  {L(`كل ${mainLabel}`, `All of ${mainLabel}`)}
                </button>
                {children.map((c) => {
                  const on = selectedArea === c.id;
                  return (
                    <button key={c.id} type="button" aria-pressed={on} className={`mt-chip is-small${on ? ' is-on' : ''}`} onClick={() => chooseArea(c.id)}>
                      {on && <Check size={14} aria-hidden="true" />}
                      {shortAreaName(c, areasList, isAr)}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function AddDemandModal({
  isOpen,
  onClose,
  lang = 'ar',
  onSubmitDemand,
  triggerToast,
  properties = []
}) {
  const isAr = lang === 'ar';
  const L = (ar, en) => (isAr ? ar : en);
  const { clientUser, activateClientDirectly } = useClientAuth();

  const [formData, setFormData] = useState({
    name: clientUser?.name || '',
    phone: String(clientUser?.whatsapp || clientUser?.phone || '').replace(/^\+20/, '0'),
    whatsapp: '',
    type: '',
    area: '',
    budget: '',
    downPayment: '',
    monthlyInstallment: '',
    paymentMethod: 'cash',
    timeframe: 'within_1_month',
    minSize: '',
    notes: ''
  });

  const [phoneCountry, setPhoneCountry] = useState('+20');
  const [phoneError, setPhoneError] = useState('');
  const [whatsappSameAsPhone, setWhatsappSameAsPhone] = useState(true);
  const [whatsappCountry, setWhatsappCountry] = useState('+20');
  const [whatsappError, setWhatsappError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedSuccess, setSubmittedSuccess] = useState(false);
  const [hpField, setHpField] = useState('');
  const [step, setStep] = useState(0);
  const [expandedMainId, setExpandedMainId] = useState(null);

  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen && !wasOpen) {
    setWasOpen(true);
    setStep(0);
    setExpandedMainId(null);
  } else if (!isOpen && wasOpen) {
    setWasOpen(false);
  }

  const shellRef = useRef(null);
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    shellRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [step]);

  const chooseType = (value) => setFormData((f) => ({ ...f, type: value }));
  const chooseArea = (value) => setFormData((f) => ({ ...f, area: value }));
  const choosePayment = (value) => setFormData((f) => ({ ...f, paymentMethod: value }));
  const chooseTimeframe = (value) => setFormData((f) => ({ ...f, timeframe: value }));

  const liveMatchAnswers = useMemo(() => matchAnswersFromManualIntake({
    type: 'buyer',
    propertyType: formData.type,
    area: formData.area,
    financing: 'cash',
    budget: formData.budget
  }), [formData.type, formData.area, formData.budget]);
  const liveMatches = useMemo(() => {
    if (!formData.type || !formData.area || !formData.budget) return [];
    return rankUnits(properties, liveMatchAnswers, getAreas(), 3);
  }, [properties, liveMatchAnswers, formData.type, formData.area, formData.budget]);

  const areaLabel = (id) => {
    const a = getAreas().find((x) => x.id === id);
    return a ? (isAr ? (a.label_ar || a.name_ar) : (a.label_en || a.name_en)) : id;
  };

  const handleResetAndClose = () => {
    setSubmittedSuccess(false);
    setStep(0);
    setExpandedMainId(null);
    setFormData({
      name: '', phone: '', whatsapp: '', type: '', area: '', budget: '',
      downPayment: '', monthlyInstallment: '',
      paymentMethod: 'cash', timeframe: 'within_1_month', minSize: '', notes: ''
    });
    setPhoneCountry('+20');
    setWhatsappCountry('+20');
    setWhatsappSameAsPhone(true);
    setPhoneError('');
    setWhatsappError('');
    onClose();
  };

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKey = (e) => { if (e.key === 'Escape') handleResetAndClose(); };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- handleResetAndClose only resets state, no stale-closure risk
  }, [isOpen]);

  if (!isOpen) return null;

  const cur = QUESTIONS[step];
  const answerableSteps = QUESTIONS.filter((s) => s.id !== 'matchcheck');
  const qNumber = Math.max(1, answerableSteps.findIndex((s) => s.id === cur.id) + 1);
  const totalQuestions = answerableSteps.length;
  const percent = Math.round((step / (QUESTIONS.length - 1)) * 100);
  const mood = cur.id === 'budget_payment' ? 'think' : 'talk';
  const Next = isAr ? ArrowLeft : ArrowRight;
  const Back = isAr ? ArrowRight : ArrowLeft;

  const budgetNum = Number(digits(formData.budget)) || 0;
  const isInstallment = formData.paymentMethod === 'installments';
  const isCash = formData.paymentMethod === 'cash';
  const cashCheck = isCash
    ? validateCashBudget({ budget: budgetNum, isAr })
    : { ok: true, budgetNum, error: '', message: '' };
  const cashInvalid = isCash && budgetNum > 0 && Boolean(cashCheck.error);
  const instCheck = isInstallment
    ? validateInstallmentPlan({ down: formData.downPayment, monthly: formData.monthlyInstallment, isAr })
    : { ok: true, downNum: 0, monthlyNum: 0, downError: '', monthlyError: '', message: '' };
  const downInvalid = isInstallment && Boolean(digits(formData.downPayment)) && Boolean(instCheck.downError);
  const monthlyInvalid = isInstallment && Boolean(digits(formData.monthlyInstallment)) && Boolean(instCheck.monthlyError);

  const ready = {
    specs: Boolean(formData.type && formData.area),
    budget_payment: budgetNum > 0 && Boolean(formData.paymentMethod) && Boolean(formData.timeframe) && (!isCash || cashCheck.ok) && (!isInstallment || instCheck.ok),
    matchcheck: true
  };
  const canNext = ready[cur.id] ?? false;
  const nextLabel = cur.id === 'matchcheck'
    ? L('كمّل تسجيل طلبي الخاص', 'Continue with my own request')
    : L('التالي', 'Next');

  const goNext = () => {
    if (!ready[cur.id]) {
      const msg = cur.id === 'budget_payment' && isCash && !cashCheck.ok && cashCheck.message
        ? cashCheck.message
        : cur.id === 'budget_payment' && isInstallment && !instCheck.ok && instCheck.message
          ? instCheck.message
          : L('اختار النوع والمنطقة والميزانية الأول', 'Complete the required choices first');
      triggerToast?.(msg, 'error');
      return;
    }
    setStep((s) => {
      let next = Math.min(s + 1, QUESTIONS.length - 1);
      if (QUESTIONS[next]?.id === 'matchcheck' && liveMatches.length === 0) {
        next = Math.min(next + 1, QUESTIONS.length - 1);
      }
      return next;
    });
  };
  const goBack = () => setStep((s) => {
    let prev = Math.max(s - 1, 0);
    if (QUESTIONS[prev]?.id === 'matchcheck' && liveMatches.length === 0) {
      prev = Math.max(prev - 1, 0);
    }
    return prev;
  });

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setPhoneError('');
    setWhatsappError('');

    // 🛡️ 1. Anti-Bot & Spam Rate-Limit Shield
    const spamCheck = checkFormSpamProtection(hpField, 'buyer_demand_modal');
    if (!spamCheck.allowed) {
      triggerToast?.(isAr ? spamCheck.message_ar : spamCheck.message_en, 'error');
      return;
    }

    const nameErr = nameProblem(formData.name, isAr);
    if (nameErr) {
      triggerToast?.(nameErr, 'error');
      return;
    }

    if (!formData.type || !formData.area || !formData.paymentMethod || !formData.timeframe || budgetNum <= 0) {
      triggerToast?.(L('في سؤال لسه ما جاوبتش عليه', 'A question is still unanswered'), 'error');
      return;
    }

    // Phone validation
    const phoneCountryObj = SUPPORTED_COUNTRIES.find((c) => c.code === phoneCountry);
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

      const waCountryObj = SUPPORTED_COUNTRIES.find((c) => c.code === whatsappCountry);
      const isWaValid = waCountryObj ? waCountryObj.regex.test(waValue) : true;
      if (!isWaValid) {
        setWhatsappError(isAr ? 'صيغة رقم الواتساب غير صحيحة' : 'Invalid WhatsApp number format');
        return;
      }
    }

    setIsSubmitting(true);

    const fullPhone = `${phoneCountry}${formData.phone.replace(/^0+/, '')}`;
    const fullWhatsapp = (!whatsappSameAsPhone && formData.whatsapp) ? `${whatsappCountry}${formData.whatsapp.replace(/^0+/, '')}` : fullPhone;

    const allAreas = getAreas().filter((a) => a.id !== 'all');
    const areaObj = allAreas.find((a) => a.id === formData.area) || { name_ar: formData.area, name_en: formData.area };
    const areaMapped = { label_ar: areaObj.label_ar || areaObj.name_ar, label_en: areaObj.label_en || areaObj.name_en };
    const typeObj = PROP_TYPE_OPTIONS.find((t) => t.value === formData.type) || PROP_TYPE_OPTIONS[0];
    const paymentObj = PAYMENT_METHOD_OPTIONS.find((p) => p.value === formData.paymentMethod) || PAYMENT_METHOD_OPTIONS[2];

    if (isCash && !cashCheck.ok) {
      triggerToast?.(cashCheck.message, 'error');
      setIsSubmitting(false);
      return;
    }
    if (isInstallment && !instCheck.ok) {
      triggerToast?.(instCheck.message, 'error');
      setIsSubmitting(false);
      return;
    }

    const instAr = isInstallment
      ? ` (مقدم ${instCheck.downNum.toLocaleString('en-US')} ج.م + قسط شهري ${instCheck.monthlyNum.toLocaleString('en-US')} ج.م)`
      : '';
    const instEn = isInstallment
      ? ` (down ${instCheck.downNum.toLocaleString('en-US')} EGP + ${instCheck.monthlyNum.toLocaleString('en-US')} EGP/mo)`
      : '';

    const textAr = `مطلوب ${typeObj.label_ar} في ${areaMapped.label_ar} بميزانية ${budgetNum.toLocaleString('en-US')} جنيه ${paymentObj.text_ar}${instAr}${formData.minSize ? ` بمساحة لا تقل عن ${formData.minSize} متر` : ''}. ${formData.notes ? `(${formData.notes})` : ''}`;
    const textEn = `Wanted: ${typeObj.label_en} in ${areaMapped.label_en} with a budget of ${budgetNum.toLocaleString('en-US')} EGP (${paymentObj.text_en}${instEn})${formData.minSize ? `, min size ${formData.minSize} sqm` : ''}. ${formData.notes || ''}`;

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
      ...(isInstallment ? {
        down: instCheck.downNum,
        downPayment: instCheck.downNum,
        monthly: instCheck.monthlyNum,
        monthlyInstallment: instCheck.monthlyNum
      } : {}),
      paymentMethod: formData.paymentMethod,
      timeframe: formData.timeframe,
      // Derived from the same TIMEFRAME_OPTIONS the visitor picked from, so a flexible/no-rush
      // buyer isn't miscoded as a medium-urgency one.
      urgency: (TIMEFRAME_OPTIONS.find((o) => o.value === formData.timeframe) || {}).urgency || 'medium',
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
      if (!clientUser && typeof activateClientDirectly === 'function') {
        try {
          await activateClientDirectly({ name: formData.name.trim(), whatsapp: formData.phone, country: phoneCountry }, { silentToast: true });
        } catch { /* silent best-effort */ }
      }
      setIsSubmitting(false);
      setSubmittedSuccess(true);
    } catch (err) {
      console.error(err);
      setIsSubmitting(false);
      triggerToast?.(isAr ? 'حدث خطأ أثناء الإرسال، يرجى المحاولة ثانية' : 'Submission error, please try again', 'error');
    }
  };


  return (
    <div className="track-modal-backdrop" onClick={handleResetAndClose} style={{ zIndex: 1200 }}>
      <div
        ref={shellRef}
        onClick={(e) => e.stopPropagation()}
        dir={isAr ? 'rtl' : 'ltr'}
        style={{ maxWidth: '680px', width: '95%', maxHeight: '90vh', overflowY: 'auto', position: 'relative' }}
      >
        <button type="button" className="modal-close-btn" onClick={handleResetAndClose} aria-label={L('إغلاق', 'Close')}>
          <X size={20} />
        </button>

        {submittedSuccess ? (
          <section className="mt-card">
            <header className="mt-guide is-results">
              <Advisor mood="happy" size={110} />
              <div className="mt-bubble">
                <p className="mt-question">{L('تم استلام طلبك العقاري بنجاح!', 'Your request has been received!')}</p>
                <p className="mt-hint">
                  {L(
                    'سيقوم فريق إدارة منصة 1Line بمراجعة طلبك ونشره في قسم طلبات المشترين، مع حماية كاملة لخصوصيتك.',
                    'The 1Line team will review your request and publish it to the buyer demands board, with your identity fully protected.'
                  )}
                </p>
              </div>
            </header>

            <div style={{ background: 'var(--bg-slate, rgba(13,72,161,0.06))', border: '1px dashed var(--accent-gold)', borderRadius: '12px', padding: '16px', margin: '16px 0 20px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--accent-gold)', fontWeight: 'bold', fontSize: '0.9rem', marginBottom: '8px' }}>
                <ShieldCheck size={16} />
                <span>{L('حماية الخصوصية ومتابعة المطابقة', 'Privacy & ongoing matching')}</span>
              </div>
              <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', margin: 0, lineHeight: '1.6' }}>
                {L(
                  'لن يظهر اسمك أو رقم هاتفك للعامة. فريقنا بيراجع العقارات المتاحة باستمرار، وأول ما يتقدم مالك بعقار يطابق مواصفاتك هيتواصل معك مستشارنا المعتمد مباشرة.',
                  'Your phone and identity remain private. Our team regularly reviews available properties, and an advisor will contact you directly once a matching unit comes up.'
                )}
              </p>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', justifyContent: 'center' }}>
              <button type="button" className="btn btn-primary" onClick={handleResetAndClose} style={{ minWidth: '180px' }}>
                <span>{L('إغلاق ومتابعة التصفح', 'Close & Continue')}</span>
              </button>
              <Link
                to="/my-account?tab=inquiries"
                className="btn btn-outline"
                onClick={handleResetAndClose}
                style={{ minWidth: '180px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
              >
                <ClipboardList size={17} />
                <span>{L('تابع حالة طلبك', 'Track your request')}</span>
              </Link>
            </div>
          </section>
        ) : (
          <form onSubmit={handleSubmit} noValidate>
            {/* 🍯 Invisible Honeypot Anti-Bot Shield */}
            <div style={{ position: 'absolute', opacity: 0, zIndex: -1, pointerEvents: 'none', height: 0, overflow: 'hidden' }} aria-hidden="true">
              <input type="text" name="user_web_ref_field" tabIndex="-1" autoComplete="off" value={hpField} onChange={(e) => setHpField(e.target.value)} />
            </div>

            <section className="mt-card">
              {cur.id === 'matchcheck' ? (
                <header className="mt-guide is-results">
                  <Advisor mood={liveMatches.length ? 'happy' : 'talk'} size={96} />
                  <div className="mt-bubble">
                    <p className="mt-question">
                      {liveMatches.length
                        ? L(`لقينا ${liveMatches.length} عقار قريب من مواصفاتك دلوقتي!`, `We found ${liveMatches.length} properties close to your request right now!`)
                        : L('مفيش عندنا عقار بالمواصفات دي دلوقتي', 'Nothing matches these specs right now')}
                    </p>
                    <p className="mt-hint">
                      {liveMatches.length
                        ? L('شوفهم تحت (هيفتحوا في تاب جديد)، أو كمّل تسجيل طلبك لو مواصفاتك مختلفة شوية.', 'Check them below (opens in a new tab), or continue if your needs are a bit different.')
                        : L('سجّل طلبك الخاص وهيوصل مباشرة للبائعين والمطورين اللي عندهم عقار يناسبك.', 'Post your own request so it reaches sellers who may have a fit.')}
                    </p>
                  </div>
                </header>
              ) : (
                <header className="mt-guide">
                  <Advisor mood={mood} size={68} />
                  <div className="mt-bubble" key={cur.id}>
                    <p className="mt-count">{L(`خطوة ${qNumber} من ${totalQuestions}`, `Step ${qNumber} of ${totalQuestions}`)}</p>
                    <p className="mt-question">{L(cur.q_ar, cur.q_en)}</p>
                    <p className="mt-hint">{L(cur.hint_ar, cur.hint_en)}</p>
                  </div>
                </header>
              )}

              <div className="mt-meter">
                <ProgressRing percent={percent} size={46} label={L('نسبة إنجاز الطلب', 'Request completion')} />
                <div className="mt-meter-body">
                  <p className="mt-meter-msg"><strong>{ringMessage(percent, isAr)}</strong></p>
                  <ol className="mt-progress" aria-label={L(`الخطوة ${step + 1} من ${QUESTIONS.length}`, `Step ${step + 1} of ${QUESTIONS.length}`)}>
                    {QUESTIONS.map((x, i) => <li key={x.id} className={i < step ? 'is-done' : i === step ? 'is-now' : ''} />)}
                  </ol>
                </div>
              </div>

              {cur.id === 'matchcheck' ? (
                liveMatches.length > 0 && (
                  <ul className="mt-results">
                    {liveMatches.map(({ property: p }) => {
                      const img = Array.isArray(p.images) ? p.images.find(Boolean) : '';
                      return (
                        <li key={p.id} className="mt-result">
                          <Link to={`/properties/${p.id}`} target="_blank" rel="noopener noreferrer" className="mt-result-media">
                            {img ? <img src={thumbUrl(img)} alt="" loading="lazy" decoding="async" /> : <span className="mt-noimg" />}
                          </Link>
                          <div className="mt-result-body">
                            <Link to={`/properties/${p.id}`} target="_blank" rel="noopener noreferrer" className="mt-result-title">{p.title_ar}</Link>
                            <p className="mt-result-meta">
                              {[areaLabel(p.areaKey), Number(p.size) ? `${p.size} م²` : '', Number(p.price) ? `${Number(p.price).toLocaleString('en-US')} ج.م` : ''].filter(Boolean).join(' · ')}
                            </p>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )
              ) : (
                <div className="mt-answers">
                  {cur.id === 'specs' && (
                    <>
                      <div className="mt-field">
                        <span>{L('1. نوع العقار المطلوب *', '1. Property type *')}</span>
                        <div className="mt-chips" role="radiogroup" aria-label={L('نوع العقار', 'Property type')}>
                          {PROP_TYPE_OPTIONS.map((opt) => {
                            const Icon = opt.Icon;
                            const on = formData.type === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                role="radio"
                                aria-checked={on}
                                className={`mt-chip${on ? ' is-on' : ''}`}
                                onClick={() => chooseType(opt.value)}
                              >
                                <Icon size={14} aria-hidden="true" />
                                <span>{L(opt.label_ar, opt.label_en)}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="mt-field">
                        <span>{L('2. المنطقة المطلوبة *', '2. Preferred area *')}</span>
                        <AreaGroupChips
                          groups={groupedAreas(getAreas().filter((a) => a.id !== 'all'))}
                          areasList={getAreas().filter((a) => a.id !== 'all')}
                          isAr={isAr}
                          L={L}
                          selectedArea={formData.area}
                          chooseArea={chooseArea}
                          expandedMainId={expandedMainId}
                          setExpandedMainId={setExpandedMainId}
                        />
                      </div>
                    </>
                  )}

                  {cur.id === 'budget_payment' && (
                    <>
                      <label className="mt-field">
                        <span>{L('الميزانية التقريبية *', 'Approximate budget *')}</span>
                        <span className="mt-input">
                          <input type="text" inputMode="numeric" dir="ltr" autoFocus placeholder={isCash ? '1,000,000' : '2,500,000'} value={money(formData.budget)}
                            aria-invalid={cashInvalid}
                            onChange={(e) => setFormData((f) => ({ ...f, budget: digits(e.target.value) }))} />
                          <em>ج.م</em>
                        </span>
                        {isCash && (
                          <small style={{ color: cashInvalid ? 'var(--ui-danger)' : undefined }}>
                            {cashInvalid ? cashCheck.error : L('أقل مبلغ 1,000,000 ج.م والزيادة بمعدل 100,000 ج.م', 'Min 1,000,000 EGP in 100,000 increments')}
                          </small>
                        )}
                      </label>

                      <div className="mt-field">
                        <span>{L('طريقة السداد', 'Payment method')}</span>
                        <div className="mt-chips" role="radiogroup" aria-label={L('طريقة السداد', 'Payment method')}>
                          {PAYMENT_METHOD_OPTIONS.map((opt) => {
                            const Icon = opt.Icon;
                            const on = formData.paymentMethod === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                role="radio"
                                aria-checked={on}
                                className={`mt-chip${on ? ' is-on' : ''}`}
                                onClick={() => choosePayment(opt.value)}
                              >
                                <Icon size={14} aria-hidden="true" />
                                <span>{L(opt.label_ar, opt.label_en)}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {isInstallment && (
                        <div className="mt-sub mt-two">
                          <label className="mt-field">
                            <span>{L('المقدم المتاح *', 'Available down payment *')}</span>
                            <span className="mt-input">
                              <input
                                type="text"
                                inputMode="numeric"
                                dir="ltr"
                                placeholder="250,000"
                                value={money(formData.downPayment)}
                                aria-invalid={downInvalid}
                                onChange={(e) => setFormData((f) => ({ ...f, downPayment: digits(e.target.value) }))}
                              />
                              <em>{L('ج.م', 'EGP')}</em>
                            </span>
                            <small style={{ color: downInvalid ? 'var(--ui-danger)' : undefined }}>
                              {downInvalid ? instCheck.downError : L('أقل مقدم 250,000 ج.م', 'Min 250,000 EGP')}
                            </small>
                          </label>
                          <label className="mt-field">
                            <span>{L('القسط الشهري المناسب *', 'Monthly installment *')}</span>
                            <span className="mt-input">
                              <input
                                type="text"
                                inputMode="numeric"
                                dir="ltr"
                                placeholder="25,000"
                                value={money(formData.monthlyInstallment)}
                                aria-invalid={monthlyInvalid}
                                onChange={(e) => setFormData((f) => ({ ...f, monthlyInstallment: digits(e.target.value) }))}
                              />
                              <em>{L('ج.م', 'EGP')}</em>
                            </span>
                            <small style={{ color: monthlyInvalid ? 'var(--ui-danger)' : undefined }}>
                              {monthlyInvalid ? instCheck.monthlyError : L('25,000 ج.م ومضاعفاتها (25، 50، 75 ألف...)', '25,000 EGP & multiples')}
                            </small>
                          </label>
                        </div>
                      )}

                      <div className="mt-field">
                        <span>{L('موعد الشراء المتوقع', 'Purchase timing')}</span>
                        <div className="mt-chips" role="radiogroup" aria-label={L('التوقيت', 'Timing')}>
                          {TIMEFRAME_OPTIONS.map((opt) => {
                            const Icon = opt.Icon;
                            const on = formData.timeframe === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                role="radio"
                                aria-checked={on}
                                className={`mt-chip${on ? ' is-on' : ''}`}
                                onClick={() => chooseTimeframe(opt.value)}
                              >
                                <Icon size={14} aria-hidden="true" />
                                <span>{L(opt.label_ar, opt.label_en)}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </>
                  )}

                  {cur.id === 'contact' && (
                    <>
                      <p style={{ display: 'flex', alignItems: 'center', gap: '6px', margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                        <ShieldCheck size={15} aria-hidden="true" />
                        {L('بياناتك خاصة ومحمية للإدارة فقط', 'Your details stay private, for our admin team only')}
                      </p>
                      <div className="mt-two">
                        <label className="mt-field">
                          <span>{L('الاسم بالكامل *', 'Full name *')}</span>
                          <span className="mt-input">
                            <input type="text" autoFocus placeholder={L('الاسم الكريم', 'Full name')}
                              value={formData.name} onChange={(e) => setFormData((f) => ({ ...f, name: e.target.value }))} />
                          </span>
                        </label>
                        <div className="mt-field">
                          <PhoneInputField
                            label={L('رقم الهاتف الأساسي *', 'Primary phone number *')}
                            value={formData.phone}
                            onChange={(val) => setFormData((f) => ({ ...f, phone: val }))}
                            country={phoneCountry}
                            onCountryChange={setPhoneCountry}
                            error={phoneError}
                            required
                          />
                        </div>
                      </div>

                      <div className="mt-two">
                        <label className="mt-field">
                          <span>{L('المساحة المطلوبة (اختياري)', 'Min size (optional)')}</span>
                          <span className="mt-input">
                            <input type="text" inputMode="numeric" dir="ltr" placeholder={L('مثال: 150', 'e.g. 150')}
                              value={formData.minSize} onChange={(e) => setFormData((f) => ({ ...f, minSize: digits(e.target.value).slice(0, 6) }))} />
                            <em>م²</em>
                          </span>
                        </label>
                        <label className="mt-field">
                          <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <FileText size={14} aria-hidden="true" />
                            {L('ملاحظات إضافية (اختياري)', 'Notes (optional)')}
                          </span>
                          <span className="mt-input">
                            <input
                              type="text"
                              placeholder={L('دور محدد، تشطيب، واجهة...', 'Floor, finishing...')}
                              value={formData.notes}
                              onChange={(e) => setFormData((f) => ({ ...f, notes: e.target.value }))}
                            />
                          </span>
                        </label>
                      </div>

                      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                        <input type="checkbox" checked={whatsappSameAsPhone}
                          onChange={(e) => { setWhatsappSameAsPhone(e.target.checked); if (whatsappError) setWhatsappError(''); }} />
                        <span>{L('رقم الواتساب نفس رقم الهاتف اللي فوق', 'My WhatsApp is the same as the phone above')}</span>
                      </label>

                      {!whatsappSameAsPhone && (
                        <PhoneInputField
                          label={L('رقم الواتساب * (إلزامي لإرسال العروض)', 'WhatsApp number * (required for matches)')}
                          value={formData.whatsapp}
                          onChange={(val) => { setFormData((f) => ({ ...f, whatsapp: val })); if (whatsappError) setWhatsappError(''); }}
                          country={whatsappCountry}
                          onCountryChange={setWhatsappCountry}
                          error={whatsappError}
                          required
                        />
                      )}
                    </>
                  )}
                </div>
              )}

              {/* match-page.css makes .mt-nav sticky at `bottom: 78px` on narrow screens, tuned for
                  /match's own full-page layout (clearing its mobile bottom nav bar below the page's
                  own scroll). Inside this modal's own scroll container that offset instead made the
                  footer "float" over mid-list content (e.g. the 11-option property-type grid) well
                  before the real bottom. Overriding it here, scoped to just this element. */}
              <footer className="mt-nav" style={{ position: 'sticky', bottom: 0, background: 'var(--bg-card)', paddingTop: '10px' }}>
                {step > 0 && (
                  <button type="button" className="mt-btn is-ghost" onClick={goBack}>
                    <Back size={17} aria-hidden="true" />{L('رجوع', 'Back')}
                  </button>
                )}
                {cur.id === 'contact' ? (
                  <button type="submit" className="mt-btn is-primary" disabled={isSubmitting}>
                    {isSubmitting ? L('جاري الإرسال...', 'Submitting...') : (<><Send size={17} aria-hidden="true" />{L('إرسال الطلب', 'Submit request')}</>)}
                  </button>
                ) : (
                  <button type="button" className="mt-btn is-primary" disabled={!canNext} onClick={goNext}>
                    {nextLabel}<Next size={17} aria-hidden="true" />
                  </button>
                )}
              </footer>
            </section>
          </form>
        )}
      </div>
    </div>
  );
}
