import { useState } from 'react';
import { Link } from 'react-router-dom';
import { PhoneCall, Check } from 'lucide-react';
import PhoneInputField from '../PhoneInputField';
import ConsentNote from '../common/ConsentNote';
import { arabicNameProblem, phoneProblem, toFullPhone } from '../../utils/contactValidation';
import { useProperties } from '../../context/PropertiesContext';
import { kindOf, cleanAnswers, quizDemandText } from '../../utils/buyerMatch';
import { demandTypeFromKind } from '../../utils/buyerRequest';
import { checkFormSpamProtection } from '../../utils/securityShield';
import { useClientAuth } from '../../context/ClientAuthContext';

const numOf = (v) => Number(String(v ?? '').replace(/\D/g, '')) || 0;

/**
 * «سيب رقمك ونكلمك» under the matches: saves the buyer as a lead (with the campaign that
 * brought them) so the team can call back, instead of relying on the visitor opening WhatsApp.
 * When nothing matched (`noMatch`), a checkbox also turns the same answers into an anonymous
 * buyer request on the public demands board (utils/buyerRequest, components/DemandsPortal), so
 * owners and brokers can see the specs directly instead of only waiting for a callback.
 */
export default function MatchLeadForm({ answers, message, areaName, noMatch = false, onDone }) {
  const { handleAddNewLead, handleAddPublicDemand } = useProperties();
  const { clientUser, activateClientDirectly } = useClientAuth();
  const [name, setName] = useState(() => clientUser?.name || '');
  const [phone, setPhone] = useState(() => String(clientUser?.whatsapp || clientUser?.phone || '').replace(/^\+20/, '0'));
  const [country, setCountry] = useState('+20');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [postToBoard, setPostToBoard] = useState(noMatch);
  const [posted, setPosted] = useState(false);
  const [hp, setHp] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    const nameErr = arabicNameProblem(name.trim(), true);
    if (nameErr) { setError(nameErr); return; }
    const raw = phone.trim().replace(/[\s\-()]/g, '');
    const phoneErr = phoneProblem(raw, country, true);
    if (phoneErr) { setError(phoneErr); return; }
    const spamCheck = checkFormSpamProtection(hp, 'match_quiz_lead');
    if (!spamCheck.allowed) { setError(spamCheck.message_ar); return; }
    setError('');
    setBusy(true);
    const full = toFullPhone(raw, country) || `${country}${raw.startsWith('0') ? raw.slice(1) : raw}`;
    const budget = answers.payment === 'cash'
      ? numOf(answers.budget)
      : (numOf(answers.budget) || numOf(answers.down) || numOf(answers.monthly) || 0);
    const wantsBoard = noMatch && postToBoard;
    try {
      if (wantsBoard) {
        const nowIso = new Date().toISOString();
        const areaId = answers.areas?.[0] || '';
        await handleAddPublicDemand({
          id: `dem-pub-${Date.now()}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 8)}`,
          clientName: name.trim(),
          phone: full,
          whatsapp: full,
          // Specs only: never the buyer's name or number (components/DemandsPortal shows text_ar/area/budget as-is)
          text_ar: quizDemandText(answers, areaName),
          area: areaId,
          area_ar: areaId ? areaName(areaId) : '',
          type: demandTypeFromKind(answers.kind),
          budget: budget || '',
          paymentMethod: answers.payment,
          timeframe: 'flexible',
          urgency: answers.payment === 'cash' ? 'high' : 'medium',
          minSize: answers.minSize || '',
          timestamp: nowIso,
          createdAt: nowIso,
          status: 'pending',
          source: 'match_quiz_no_result'
        }, { leadType: 'buyer_demand_quiz', leadSource: 'رشح لي عقاري (مفيش وحدة مطابقة)', matchAnswers: cleanAnswers(answers) });
        setPosted(true);
      } else {
        await handleAddNewLead({
          name: name.trim(),
          clientName: name.trim(),
          phone: full,
          whatsapp: full,
          propertyType: answers.kind ? kindOf(answers.kind).id : 'residential',
          area: answers.areas?.[0] || '',
          budget: budget || '',
          notes: message,
          // The answers as data (not only the note): the CRM matches new units to this buyer with them
          details: { matchAnswers: cleanAnswers(answers), areas: (answers.areas || []).map(areaName), payment: answers.payment, paymentMethod: answers.payment, down: answers.down, monthly: answers.monthly },
          type: 'buyer_instant',
          timestamp: new Date().toISOString()
        }, { type: 'buyer_instant' }, 'رشح لي عقاري');
      }
      if (!clientUser && typeof activateClientDirectly === 'function') {
        try {
          await activateClientDirectly({ name: name.trim(), whatsapp: raw, country }, { silentToast: true });
        } catch { /* silent best-effort */ }
      }
      setDone(true);
      onDone?.();
    } catch {
      setError('حصلت مشكلة في الإرسال، جرّب تاني أو ابعت على واتساب.');
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="mt-card mt-lead is-done" role="status">
        <Check size={20} aria-hidden="true" />
        <div>
          <h2>وصلنا طلبك</h2>
          <p>
            {posted
              ? 'واحد من فريق 1Line هيكلمك قريب، وطلبك هيتنشر (بعد مراجعة الإدارة) في صفحة طلبات المشترين عشان مئات الملاك والوسطاء يشوفوه.'
              : 'واحد من فريق 1Line هيكلمك قريب بالترشيحات المناسبة.'}
          </p>
          <Link to="/account" className="mt-btn is-ghost" style={{ marginTop: '8px', display: 'inline-flex' }}>
            تابع حالة طلبك في حسابي
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form className="mt-card mt-lead" onSubmit={submit} noValidate>
      <h2>{noMatch ? 'خلّينا نوفر لك العقار المناسب' : 'استلم ترشيحاتك المختارة الآن'}</h2>
      <p>{noMatch ? 'سجّل اسمك ورقمك عشان مستشارنا يبحثلك في العروض الحصرية ويتواصل معاك بأقرب فرصة — بدون أي التزام.' : 'اكتب اسمك ورقمك لتظهر لك الوحدات والأسعار فوراً، مع متابعة مجانية من مستشارنا لو حابب تحجز معاينة.'}</p>
      <div style={{ position: 'absolute', opacity: 0, zIndex: -1, pointerEvents: 'none', height: 0, overflow: 'hidden' }} aria-hidden="true">
        <input type="text" tabIndex="-1" autoComplete="off" value={hp} onChange={(e) => setHp(e.target.value)} />
      </div>
      <label className="mt-lead-field">
        <span>الاسم</span>
        <input type="text" value={name} onChange={(e) => { setName(e.target.value); setError(''); }} autoComplete="name" required />
      </label>
      <div className="mt-lead-field">
        <span><PhoneCall size={15} aria-hidden="true" /> رقم الموبايل</span>
        <PhoneInputField
          id="match-lead-phone"
          value={phone}
          phone={phone}
          onChange={(v) => { setPhone(v); setError(''); }}
          setPhone={(v) => { setPhone(v); setError(''); }}
          country={country}
          countryCode={country}
          onCountryChange={setCountry}
          setCountry={setCountry}
          isAr
          placeholder="01012345678"
          required
        />
      </div>
      {noMatch && (
        <label className="mt-lead-field mt-lead-checkbox" style={{ flexDirection: 'row', alignItems: 'flex-start', gap: '8px' }}>
          <input type="checkbox" checked={postToBoard} onChange={(e) => setPostToBoard(e.target.checked)} style={{ marginTop: '3px' }} />
          <span style={{ fontWeight: 'normal' }}>
            انشر طلبي كـ«طلب شراء» في <Link to="/demands" target="_blank" rel="noopener noreferrer">صفحة طلبات المشترين</Link> بمواصفاتي
            (النوع والمنطقة والميزانية بس، من غير اسمي أو رقم تليفوني) عشان مئات الملاك والوسطاء يشوفوه مباشرة.
            الطلب بيخضع لمراجعة إدارة المنصة قبل النشر.
          </span>
        </label>
      )}
      {error && <p className="mt-lead-error" role="alert">{error}</p>}
      <button type="submit" className="mt-btn is-primary" disabled={busy}>{busy ? 'جارٍ الإرسال…' : (noMatch ? 'سجّل طلبي الآن' : 'اعرض الترشيحات الآن')}</button>
      <ConsentNote isAr />
    </form>
  );
}
