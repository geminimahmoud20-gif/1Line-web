import { useState, useEffect } from 'react';
import { X, ShieldCheck, MessageSquare, CheckCircle2, ArrowLeft, ArrowRight, Copy, Check, Phone, Sparkles, User, ExternalLink } from 'lucide-react';
import { useClientAuth } from '../../context/ClientAuthContext';
import PhoneInputField from '../PhoneInputField';
import { SUPPORTED_COUNTRIES } from '../../utils/phoneCountries';
import { readAccounts } from '../../utils/clientAccounts';
import '../../styles/client-auth-modes.css';
import { arabicNameProblem, phoneProblem } from '../../utils/contactValidation';
import { prepareWhatsAppUrl } from '../../utils/contactIntent';
import { gateText, isContactGate } from '../../utils/authGateText';
import { track } from '../../utils/analytics';
import './ClientAuthModal.app.css';

export default function ClientAuthModal({ lang = 'ar' }) {
  const isAr = lang === 'ar';
  const { 
    clientAuthModalOpen, 
    setClientAuthModalOpen, 
    closeClientAuth,
    authGate,
    activateClientDirectly,
    signInClient,
    verificationSession
  } = useClientAuth();

  // 'new' = register, 'signin' = «عندي حساب» (opens on sign-in when this device knows an account)
  const [mode, setMode] = useState(() => {
    try { return Object.keys(readAccounts(localStorage)).length ? 'signin' : 'new'; } catch { return 'new'; }
  });

  const [step, setStep] = useState('input'); // 'input' | 'activated'
  const [formData, setFormData] = useState({
    name: '',
    whatsapp: ''
  });
  const [country, setCountry] = useState('+20');
  const [phoneError, setPhoneError] = useState('');
  const [whatsappUrl, setWhatsappUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [activatedClient, setActivatedClient] = useState(null);
  const [waitingReturn, setWaitingReturn] = useState(false);
  const [returnedCelebration, setReturnedCelebration] = useState(false);

  // Return-to-site detection: when client switches back from WhatsApp to 1Line website
  useEffect(() => {
    if (!waitingReturn) return;

    let timerId = null;
    const handleReturn = () => {
      if (document.visibilityState === 'visible' || document.hasFocus()) {
        setReturnedCelebration(true);
        // Automatically close modal after user sees the celebratory success message
        timerId = setTimeout(() => {
          // Inline close: handleClose is declared after the early return below
          setClientAuthModalOpen(false);
          setStep('input');
          setWaitingReturn(false);
          setReturnedCelebration(false);
        }, 1800);
      }
    };

    window.addEventListener('focus', handleReturn);
    document.addEventListener('visibilitychange', handleReturn);

    return () => {
      window.removeEventListener('focus', handleReturn);
      document.removeEventListener('visibilitychange', handleReturn);
      if (timerId) clearTimeout(timerId);
    };
  }, [waitingReturn, setClientAuthModalOpen]);

  if (!clientAuthModalOpen) return null;

  const text = gateText(authGate.kind, authGate.subject, isAr);
  const contact = isContactGate(authGate.kind);

  const handleClose = () => {
    closeClientAuth();
    setErrorMsg('');
    setPhoneError('');
    setStep('input');
    setWaitingReturn(false);
    setReturnedCelebration(false);
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (errorMsg) setErrorMsg('');
  };

  const handleDirectActivate = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setPhoneError('');

    const cleanName = (formData.name || '').trim();
    const cleanPhone = (formData.whatsapp || '').trim().replace(/[^0-9]/g, '');

    // 1. Strict Name Check
    const nameErr = arabicNameProblem(cleanName, isAr);
    if (nameErr) {
      setErrorMsg(nameErr);
      return;
    }

    // 3. Strict Phone Format Check according to selected country
    const countryObj = SUPPORTED_COUNTRIES.find(c => c.code === country) || SUPPORTED_COUNTRIES[0];
    if (!cleanPhone) {
      setPhoneError(isAr ? 'اكتب رقم الواتساب' : 'WhatsApp number is required');
      return;
    }

    if (countryObj?.regex && !countryObj.regex.test(cleanPhone)) {
      const err = phoneProblem(cleanPhone, countryObj.code, isAr);
      setPhoneError(err);
      setErrorMsg(err);
      return;
    }

    setLoading(true);

    // Open the tab now, in this click — activation below awaits a real write, and a tab opened
    // only after that finishes is no longer treated as a user gesture, so it gets popup-blocked.
    // Navigating this already-open tab's location once the message is ready isn't a new popup.
    const waTab = authGate.kind === 'call' ? null : window.open('', '_blank');

    if (contact) {
      // What they asked for opens right after (the listing page's own message, with the code in it): nothing else to read here
      try {
        await activateClientDirectly({ name: cleanName, whatsapp: cleanPhone, country }, { silentToast: true, tab: waTab });
        track('contact_gate', { kind: authGate.kind, step: 'done' });
        closeClientAuth();
      } catch (err) {
        if (waTab && !waTab.closed) waTab.close();
        setErrorMsg(err.message || (isAr ? 'حصلت مشكلة، جرّب تاني' : 'Something went wrong, please try again'));
      } finally {
        setLoading(false);
      }
      return;
    }

    try {
      // 1-Click direct activation: saves account, merges favorites, registers CRM lead immediately
      const result = await activateClientDirectly({
        name: cleanName,
        whatsapp: cleanPhone,
        country
      }, { keepModalOpen: true });

      setWhatsappUrl(result.whatsappUrl);
      setActivatedClient(result.verifiedAccount);
      setStep('activated');
      setWaitingReturn(true);

      // Directly open WhatsApp with the pre-filled verification ticket message
      if (result.whatsappUrl) {
        // Navigating this tab bypasses window.open, so contactIntent.js's wrapper (reference tag +
        // silent "contact_intents" row) never sees this URL — tag/record it ourselves first.
        if (waTab && !waTab.closed) waTab.location = prepareWhatsAppUrl(result.whatsappUrl);
        else window.open(result.whatsappUrl, '_blank');
      }
    } catch (err) {
      if (waTab && !waTab.closed) waTab.close();
      setErrorMsg(err.message || (isAr ? 'حصلت مشكلة، جرّب تاني' : 'Something went wrong, please try again'));
    } finally {
      setLoading(false);
    }
  };

  const switchMode = (next) => {
    setMode(next);
    setErrorMsg('');
    setPhoneError('');
  };

  const handleSignIn = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setPhoneError('');
    setLoading(true);
    const waTab = authGate.kind === 'whatsapp' ? window.open('', '_blank') : null; // in this click, as above
    let res;
    try {
      res = await signInClient({ whatsapp: formData.whatsapp, country, tab: waTab });
    } finally {
      setLoading(false);
    }
    if (res.ok) {
      setStep('input');
      if (contact) track('contact_gate', { kind: authGate.kind, step: 'done' });
      return;
    }
    if (waTab && !waTab.closed) waTab.close();
    if (res.reason === 'invalid') {
      const countryObj = SUPPORTED_COUNTRIES.find((c) => c.code === country) || SUPPORTED_COUNTRIES[0];
      setPhoneError(isAr ? `اكتب رقم واتساب صحيح (${countryObj.placeholder})` : `Enter a valid WhatsApp number (${countryObj.placeholder})`);
      return;
    }
    if (res.reason === 'other-device') {
      switchMode('new');
      setErrorMsg(isAr
        ? 'الرقم ده مسجّل من جهاز تاني. اكتب اسمك تاني علشان حسابك يتفتح على الجهاز ده.'
        : 'This number was registered on another device. Enter your name again to open your account on this one.');
      return;
    }
    if (res.reason === 'offline') {
      setErrorMsg(isAr
        ? 'في مشكلة في الاتصال، جرّب تاني بعد شوية.'
        : 'Connection problem — please try again in a moment.');
      return;
    }
    setErrorMsg(isAr
      ? 'الرقم ده مش مسجّل عندنا. سجّل من «حساب جديد» بنفس الرقم.'
      : 'This number has no account yet. Register under "New account" with the same number.');
  };

  const handleCopyCode = () => {
    const token = activatedClient?.verificationToken || verificationSession?.token;
    if (token) {
      navigator.clipboard.writeText(token);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    }
  };

  return (
    <div className="modal-backdrop-luxury client-auth-backdrop" onClick={handleClose} role="dialog" aria-modal="true" aria-labelledby="client-auth-title">
      <div className="client-auth-modal-card" onClick={(e) => e.stopPropagation()}>
        {/* Modal Close Button */}
        <button 
          type="button" 
          className="client-auth-close-btn" 
          onClick={handleClose}
          aria-label="إغلاق"
        >
          <X size={18} />
        </button>

        {/* Header Ribbon */}
        <div className="client-auth-header">
          <div className="client-auth-badge-pill">
            <ShieldCheck size={14} className="text-emerald" />
            <span>{text.badge}</span>
          </div>
          <h2 id="client-auth-title" className="client-auth-title">
            {step === 'input' && mode === 'signin'
              ? (isAr ? 'أهلاً بيك تاني' : 'Welcome back')
              : step === 'input'
              ? text.title
              : (isAr ? 'حسابك اتفتح' : 'Your account is open')}
          </h2>
          <p className="client-auth-subtitle">
            {step === 'input' && mode === 'signin'
              ? (isAr ? 'اكتب رقم الواتساب اللي سجّلت بيه، وحسابك يرجع على طول.' : 'Enter the WhatsApp number you registered with to get your account back.')
              : step === 'input'
              ? text.body
              : (isAr ? 'أهلاً بيك في 1Line. حسابك شغال على الجهاز ده.' : 'Welcome to 1Line. Your account works on this device.')}
          </p>
        </div>

        {/* Error Notification */}
        {errorMsg && (
          <div className="client-auth-error-banner">
            <span>⚠️ {errorMsg}</span>
          </div>
        )}

        {step === 'input' && (
          <div className="client-auth-modes" role="tablist" aria-label={isAr ? 'نوع الدخول' : 'Sign-in type'}>
            <button type="button" role="tab" aria-selected={mode === 'new'} className={mode === 'new' ? 'is-active' : ''} onClick={() => switchMode('new')}>
              {contact ? (isAr ? 'أول مرة أكلمكم' : 'First time') : (isAr ? 'حساب جديد' : 'New account')}
            </button>
            <button type="button" role="tab" aria-selected={mode === 'signin'} className={mode === 'signin' ? 'is-active' : ''} onClick={() => switchMode('signin')}>
              {contact ? (isAr ? 'سجّلت قبل كده' : 'I registered before') : (isAr ? 'عندي حساب' : 'I have an account')}
            </button>
          </div>
        )}

        {/* «عندي حساب»: the WhatsApp number brings back the account saved on this device */}
        {step === 'input' && mode === 'signin' && (
          <form onSubmit={handleSignIn} className="client-auth-form">
            <div className="auth-input-group">
              <PhoneInputField
                label={isAr ? 'رقم الواتساب اللي سجّلت بيه' : 'The WhatsApp number you registered with'}
                value={formData.whatsapp}
                onChange={(val) => {
                  setFormData((prev) => ({ ...prev, whatsapp: val }));
                  if (phoneError) setPhoneError('');
                  if (errorMsg) setErrorMsg('');
                }}
                country={country}
                onCountryChange={(c) => {
                  setCountry(c);
                  if (phoneError) setPhoneError('');
                  if (errorMsg) setErrorMsg('');
                }}
                error={phoneError}
                required
              />
              <span className="input-hint">
                {isAr ? 'مفضلتك ومقارناتك بترجع على نفس الجهاز اللي سجّلت منه.' : 'Your favourites come back on the device you registered on.'}
              </span>
            </div>
            <button type="submit" disabled={loading} className="btn-client-auth-primary">
              <User size={18} />
              <span>{loading ? (isAr ? 'جاري البحث عن حسابك...' : 'Looking up your account...') : contact ? text.button : (isAr ? 'دخول' : 'Sign in')}</span>
              {isAr ? <ArrowLeft size={16} /> : <ArrowRight size={16} />}
            </button>
          </form>
        )}

        {/* First time: a name and a WhatsApp number */}
        {step === 'input' && mode === 'new' && (
          <form onSubmit={handleDirectActivate} className="client-auth-form">
            <div className="auth-input-group">
              <label htmlFor="client-name">
                <User size={14} className="text-muted" />
                <span>{isAr ? 'الاسم *' : 'Name *'}</span>
              </label>
              <input
                id="client-name"
                name="name"
                type="text"
                required
                placeholder={isAr ? 'مثال: أحمد الشريف' : 'e.g. Ahmed El-Sherif'}
                value={formData.name}
                onChange={handleInputChange}
                className="auth-text-input"
                autoFocus
              />
            </div>

            {/* PhoneInputField with Country Selector */}
            <div className="auth-input-group">
              <PhoneInputField
                label={isAr ? 'رقم الواتساب' : 'WhatsApp number'}
                value={formData.whatsapp}
                onChange={(val) => {
                  setFormData((prev) => ({ ...prev, whatsapp: val }));
                  if (phoneError) setPhoneError('');
                  if (errorMsg) setErrorMsg('');
                }}
                country={country}
                onCountryChange={(c) => {
                  setCountry(c);
                  if (phoneError) setPhoneError('');
                  if (errorMsg) setErrorMsg('');
                }}
                error={phoneError}
                required
              />
              <span className="input-hint">
                {text.hint}
              </span>
            </div>

            <button 
              type="submit" 
              disabled={loading}
              className="btn-client-auth-primary btn-direct-activate"
            >
              {authGate.kind === 'whatsapp' && <MessageSquare size={18} aria-hidden="true" />}
              {authGate.kind === 'call' && <Phone size={18} aria-hidden="true" />}
              <span>{loading ? text.busy : text.button}</span>
              {isAr ? <ArrowLeft size={16} /> : <ArrowRight size={16} />}
            </button>
          </form>
        )}

        {/* Body - Activated State: Shows verification pass and direct success notification */}
        {step === 'activated' && (
          <div className="client-auth-step2-box">
            {/* Verified Pass Card */}
            <div className="wa-security-card">
              <div className="wa-security-top">
                <div className="wa-token-display">
                  <span className="token-label">{isAr ? 'كود التأكيد عبر واتساب:' : 'Your WhatsApp confirmation code:'}</span>
                  <div className="token-val-row">
                    <strong className="token-text">{activatedClient?.verificationToken || verificationSession?.token || '1L-****'}</strong>
                    <button 
                      type="button" 
                      onClick={handleCopyCode} 
                      className="btn-copy-code"
                      title={isAr ? 'نسخ الرمز' : 'Copy Token'}
                    >
                      {copiedCode ? <Check size={14} className="text-emerald" /> : <Copy size={14} />}
                      <span>{copiedCode ? (isAr ? 'تم النسخ' : 'Copied') : (isAr ? 'نسخ' : 'Copy')}</span>
                    </button>
                  </div>
                </div>
                <div className="wa-icon-glow">
                  <CheckCircle2 size={26} className="text-emerald" />
                </div>
              </div>

              {/* Verified Details Summary */}
              <div className="wa-client-details-summary">
                <div className="wa-detail-row">
                  <span className="detail-k">{isAr ? 'الاسم:' : 'Name:'}</span>
                  <span className="detail-v">{activatedClient?.name || formData.name}</span>
                </div>
                <div className="wa-detail-row">
                  <span className="detail-k">{isAr ? 'الواتساب:' : 'WhatsApp:'}</span>
                  <span className="detail-v wa-phone-v" dir="ltr">
                    <span>{activatedClient?.countryFlag || verificationSession?.countryFlag}</span>
                    <span>{activatedClient?.whatsapp || formData.whatsapp}</span>
                  </span>
                </div>
              </div>
            </div>

            {/* Direct Activation Banner — No Step 1 / Step 2 divisions */}
            <div className={`direct-activated-banner ${returnedCelebration ? 'celebration-pulse' : ''}`}>
              <div className="direct-banner-icon">
                <CheckCircle2 size={32} className="text-emerald" />
              </div>
              <div className="direct-banner-content">
                <h3 className="direct-banner-title">
                  {isAr ? 'فاضل تأكيد رقمك' : 'One thing left: confirm your number'}
                </h3>
                <p className="direct-banner-desc">
                  {isAr 
                    ? 'المفضلة والمقارنات شغالة. ابعت رسالة الواتساب اللي فيها الكود علشان نأكد رقمك.'
                    : 'Your account is active. Send the WhatsApp message with your code so our team can confirm your number.'}
                </p>
              </div>
            </div>

            <div className="direct-activation-btn-row">
              <button 
                type="button" 
                onClick={handleClose}
                className="btn-client-auth-primary confirm-ready-btn"
              >
                <Sparkles size={18} />
                <span>{isAr ? 'كمّل تصفح' : 'Keep browsing'}</span>
              </button>

              {whatsappUrl && (
                <a 
                  href={whatsappUrl} 
                  target="_blank" 
                  rel="noopener noreferrer" 
                  className="btn-reopen-wa"
                >
                  <MessageSquare size={16} />
                  <span>{isAr ? 'افتح واتساب تاني' : 'Reopen WhatsApp'}</span>
                  <ExternalLink size={13} style={{ opacity: 0.7 }} />
                </a>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
