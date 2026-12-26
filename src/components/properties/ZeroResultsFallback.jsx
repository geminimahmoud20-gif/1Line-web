import { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { RotateCcw, Sparkles, SearchX, CheckCircle2, Send, MessageSquare } from 'lucide-react';
import PropertyCard from './PropertyCard';
import ConsentNote from '../common/ConsentNote';
import { getWhatsAppUrl } from '../../utils/founderCmsData';
import { phoneProblem, arabicNameProblem } from '../../utils/contactValidation';
import { checkFormSpamProtection } from '../../utils/securityShield';
import { saveLead } from '../../firebaseLazy';
import { useProperties } from '../../context/PropertiesContext';
import { useClientAuth } from '../../context/ClientAuthContext';
import { getAreas } from '../../utils/areasData';
import { areaNameOf } from '../../utils/areaLookup';
import { buildZeroResultsDemandLead } from '../../utils/zeroResultsDemand';
import './ZeroResultsFallback.app.css';

const TYPE_LABELS_AR = {
  apartment: 'شقة سكنية',
  villa: 'فيلا',
  retail: 'محل تجاري',
  commercial: 'تجاري',
  office: 'مكتب / عيادة',
  administrative: 'إداري',
  land: 'أرض',
  building: 'عمارة'
};

export default function ZeroResultsFallback({
  lang = 'ar',
  onResetFilters,
  suggestedProperties = [],
  favorites = [],
  onToggleFavorite,
  compareList = [],
  onToggleCompare,
  onQuickView,
  searchContext = null
}) {
  const isAr = lang === 'ar';
  const propsCtx = useProperties();
  const { clientUser, activateClientDirectly } = useClientAuth();
  const [clientName, setClientName] = useState(() => clientUser?.name || '');
  const [demandPhone, setDemandPhone] = useState(() => String(clientUser?.whatsapp || clientUser?.phone || '').replace(/^\+20/, '0'));
  const [paymentMethod, setPaymentMethod] = useState(() => (
    searchContext?.paymentPlan && searchContext.paymentPlan !== 'all' ? searchContext.paymentPlan : ''
  ));
  const [publishPublic, setPublishPublic] = useState(false);
  const [phoneError, setPhoneError] = useState('');
  const [demandNote, setDemandNote] = useState('');
  const [submittedRef, setSubmittedRef] = useState('');
  const [saving, setSaving] = useState(false);
  const [hp, setHp] = useState('');

  const filterChips = useMemo(() => {
    if (!searchContext) return [];
    const chips = [];
    if (searchContext.type && searchContext.type !== 'all') {
      chips.push(isAr ? (TYPE_LABELS_AR[searchContext.type] || searchContext.type) : searchContext.type);
    }
    if (searchContext.area && searchContext.area !== 'all') {
      chips.push(areaNameOf(searchContext.area, getAreas()) || searchContext.area);
    }
    if (searchContext.maxPrice) {
      chips.push(isAr ? `حتى ${Number(searchContext.maxPrice).toLocaleString('en-US')} ج.م` : `Up to ${Number(searchContext.maxPrice).toLocaleString('en-US')} EGP`);
    } else if (searchContext.minPrice) {
      chips.push(isAr ? `من ${Number(searchContext.minPrice).toLocaleString('en-US')} ج.م` : `From ${Number(searchContext.minPrice).toLocaleString('en-US')} EGP`);
    }
    if (searchContext.bedrooms && searchContext.bedrooms !== 'all') {
      chips.push(isAr ? `${searchContext.bedrooms} غرف` : `${searchContext.bedrooms} beds`);
    }
    return chips;
  }, [searchContext, isAr]);

  const canOfferPublicPost = Boolean(
    searchContext?.type && searchContext.type !== 'all'
    && searchContext?.area && searchContext.area !== 'all'
    && (searchContext?.maxPrice || searchContext?.minPrice)
  );

  const openOptionalWhatsApp = () => {
    const noteText = demandNote ? ` المواصفات المطلوبة: ${demandNote}.` : '';
    const phoneText = demandPhone ? ` رقم التواصل: ${demandPhone}.` : '';
    const msg = isAr
      ? `مرحباً 1Line، سجّلت طلباً عقارياً مخصصاً (${submittedRef || 'جديد'}) وأرغب في المتابعة السريعة.${noteText}${phoneText}`
      : `Hello 1Line, I registered a custom property request (${submittedRef || 'new'}) and would like to follow up.${noteText}${phoneText}`;
    window.open(getWhatsAppUrl(msg), '_blank');
  };

  const handleQuickSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    if (clientName.trim()) {
      const nErr = arabicNameProblem(clientName.trim(), isAr);
      if (nErr) { setPhoneError(nErr); return; }
    }
    const phoneErr = phoneProblem(demandPhone, null, isAr);
    if (phoneErr) { setPhoneError(phoneErr); return; }
    const spam = checkFormSpamProtection(hp, 'zero_results_demand');
    if (!spam.allowed) { setPhoneError(isAr ? spam.message_ar : spam.message_en); return; }
    setPhoneError('');
    setSaving(true);

    const payload = buildZeroResultsDemandLead({
      name: clientName,
      phone: demandPhone,
      paymentMethod,
      note: demandNote,
      searchContext,
      isAr
    });

    try {
      const refCode = `REQ-${String(Date.now()).slice(-6)}`;
      if (publishPublic && canOfferPublicPost && propsCtx?.handleAddPublicDemand) {
        const nowIso = new Date().toISOString();
        const areaId = searchContext.area;
        const areaLabel = areaNameOf(areaId, getAreas()) || areaId;
        const budgetVal = Number(searchContext.maxPrice || searchContext.minPrice) || 0;
        const summaryText = [
          TYPE_LABELS_AR[searchContext.type] || searchContext.type,
          areaLabel ? `في ${areaLabel}` : '',
          budgetVal ? `بميزانية حتى ${budgetVal.toLocaleString('en-US')} ج.م` : '',
          paymentMethod === 'cash' ? '(كاش)' : paymentMethod === 'installment' ? '(تقسيط)' : '',
          demandNote.trim()
        ].filter(Boolean).join(' ');

        await propsCtx.handleAddPublicDemand({
          id: `dem-pub-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          clientName: payload.name,
          phone: demandPhone,
          whatsapp: demandPhone,
          text_ar: summaryText,
          area: areaId,
          area_ar: areaLabel,
          type: searchContext.type,
          budget: budgetVal,
          paymentMethod: paymentMethod || undefined,
          urgency: paymentMethod === 'cash' ? 'high' : 'medium',
          timestamp: nowIso,
          createdAt: nowIso,
          status: 'pending',
          source: 'zero_results_search'
        }, { leadType: 'custom_demand', leadSource: payload.source });
      } else if (propsCtx?.handleAddNewLead) {
        await propsCtx.handleAddNewLead(payload);
      } else {
        await saveLead(payload);
      }
      if (!clientUser && typeof activateClientDirectly === 'function') {
        try {
          await activateClientDirectly({ name: payload.name, whatsapp: demandPhone, country: '+20' }, { silentToast: true });
        } catch { /* silent best-effort */ }
      }
      setSubmittedRef(refCode);
    } catch {
      setPhoneError(isAr
        ? 'تعذّر حفظ طلبك الآن، جرّب تاني أو تواصل معنا مباشرة على واتساب.'
        : 'Could not save your request right now. Please try again or message us on WhatsApp.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="zero-results-fallback-container">
      {/* Top Friendly Guidance Card */}
      <div className="zero-results-hero-box">
        <div className="zero-icon-circle">
          <SearchX size={36} className="text-gold" />
        </div>
        <h3>{isAr ? 'لم نجد عقارات مطابقة تماماً لشروط بحثك الحالية' : 'No exact property matches found'}</h3>
        <p>
          {isAr 
            ? 'لا تتردد في تسجيل طلبك الخاص؛ يمتلك مكتب 1Line شبكة علاقات مع كبار المطورين والملاك في سوهاج لتوفير صفقات حصرية (Off-Market) غير معلنة تناسب طلبك.' 
            : 'Looking for specific criteria? 1Line Private Office can source your target asset through our off-market network.'}
        </p>

        {/* 📋 Interactive Quick Demand Register Box */}
        <div className="zero-demand-register-card" style={{
          maxWidth: '540px',
          margin: '20px auto',
          padding: '18px 20px',
          background: 'var(--card-bg, #ffffff)',
          border: '1.5px solid var(--accent-gold, #d97706)',
          borderRadius: '12px',
          boxShadow: '0 8px 24px rgba(0,0,0,0.08)',
          textAlign: 'right'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', color: 'var(--text-primary)' }}>
            <Sparkles size={18} style={{ color: 'var(--accent-gold)' }} />
            <strong style={{ fontSize: '0.92rem' }}>
              {isAr ? 'سجّل طلبك العقاري الآن ونبحث لك عنه' : 'Register your request and we will search for it'}
            </strong>
          </div>

          {filterChips.length > 0 && !submittedRef && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '12px' }}>
              {filterChips.map((chip, idx) => (
                <span key={idx} style={{
                  fontSize: '0.76rem',
                  padding: '3px 10px',
                  borderRadius: '999px',
                  background: 'var(--secondary, #f8fafc)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-primary)'
                }}>
                  {chip}
                </span>
              ))}
            </div>
          )}

          {submittedRef ? (
            <div style={{ padding: '14px', background: 'rgba(16, 185, 129, 0.1)', borderRadius: '8px', color: '#059669', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <CheckCircle2 size={20} />
                <span style={{ fontSize: '0.86rem', fontWeight: 700 }}>
                  {isAr ? `تم تسجيل طلبك بنجاح (مرجع ${submittedRef})` : `Request saved (${submittedRef})`}
                </span>
              </div>
              <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-primary)' }}>
                {isAr
                  ? 'سيراجع مستشار المبيعات طلبك ويتواصل معك بأقرب وحدات مطابقة خلال ساعات العمل.'
                  : 'Our advisor will review your criteria and contact you with matching units during business hours.'}
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                <Link to="/account" className="btn btn-primary" style={{ fontSize: '0.8rem', padding: '7px 14px' }}>
                  {isAr ? 'تابع حالة طلبك في حسابي' : 'Track in My Account'}
                </Link>
                <button type="button" className="btn btn-outline" onClick={openOptionalWhatsApp} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem' }}>
                  <MessageSquare size={14} />
                  <span>{isAr ? 'لو مستعجل: تواصل عبر واتساب الآن' : 'Need urgent help? Chat on WhatsApp'}</span>
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleQuickSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }} noValidate>
              <input
                type="text"
                name="zero_results_ref_hp"
                value={hp}
                onChange={(e) => setHp(e.target.value)}
                tabIndex="-1"
                autoComplete="off"
                aria-hidden="true"
                style={{ position: 'absolute', opacity: 0, zIndex: -1, pointerEvents: 'none', height: 0 }}
              />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <input
                  type="text"
                  placeholder={isAr ? 'الاسم (اختياري)' : 'Your name (optional)'}
                  value={clientName}
                  onChange={(e) => { setClientName(e.target.value); if (phoneError) setPhoneError(''); }}
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--border-color)',
                    background: 'var(--secondary, #f8fafc)',
                    fontSize: '0.85rem',
                    color: 'var(--text-primary)'
                  }}
                />
                <input
                  type="tel"
                  placeholder={isAr ? 'رقم الموبايل / واتساب *' : 'WhatsApp Number *'}
                  value={demandPhone}
                  onChange={(e) => { setDemandPhone(e.target.value); if (phoneError) setPhoneError(''); }}
                  aria-invalid={Boolean(phoneError)}
                  required
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--border-color)',
                    background: 'var(--secondary, #f8fafc)',
                    fontSize: '0.85rem',
                    color: 'var(--text-primary)'
                  }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{isAr ? 'طريقة السداد:' : 'Payment:'}</span>
                {[
                  { id: 'cash', label: isAr ? 'كاش' : 'Cash' },
                  { id: 'installment', label: isAr ? 'تقسيط' : 'Installments' }
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPaymentMethod((prev) => (prev === opt.id ? '' : opt.id))}
                    style={{
                      padding: '4px 12px',
                      borderRadius: '999px',
                      fontSize: '0.78rem',
                      cursor: 'pointer',
                      border: `1px solid ${paymentMethod === opt.id ? 'var(--accent-gold, #d97706)' : 'var(--border-color)'}`,
                      background: paymentMethod === opt.id ? 'rgba(217, 119, 6, 0.12)' : 'transparent',
                      color: 'var(--text-primary)',
                      fontWeight: paymentMethod === opt.id ? 700 : 400
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {phoneError && <small role="alert" style={{ color: 'var(--danger, #b42318)', fontWeight: 600 }}>{phoneError}</small>}
              <input
                type="text"
                placeholder={isAr ? 'تفاصيل إضافية؟ (مثال: دور أرضي، تشطيب كامل...)' : 'Any extra details?'}
                value={demandNote}
                onChange={(e) => setDemandNote(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color)',
                  background: 'var(--secondary, #f8fafc)',
                  fontSize: '0.86rem',
                  color: 'var(--text-primary)'
                }}
              />

              {canOfferPublicPost && (
                <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', fontSize: '0.78rem', color: 'var(--text-primary)', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={publishPublic}
                    onChange={(e) => setPublishPublic(e.target.checked)}
                    style={{ marginTop: '3px' }}
                  />
                  <span>
                    {isAr
                      ? 'انشر مواصفات طلبي (بدون اسمي أو رقمي) في بوابة الطلبات ليراه الملاك والوسطاء بعد مراجعة الإدارة'
                      : 'Publish my request specs (without name or phone) on the public buyer requests board'}
                  </span>
                </label>
              )}

              <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={saving}
                  style={{ flex: 1, padding: '10px 16px', fontSize: '0.84rem', fontWeight: 800, opacity: saving ? 0.7 : 1 }}
                >
                  <Send size={15} />
                  <span>{saving ? (isAr ? 'جارٍ الحفظ...' : 'Saving...') : (isAr ? 'سجّل طلبي الآن' : 'Register My Request')}</span>
                </button>
              </div>
              <ConsentNote isAr={isAr} />
            </form>
          )}

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '10px', fontSize: '0.72rem', color: 'var(--text-muted)' }}>
            <span>🔒 {isAr ? 'بياناتك للرد على طلبك فقط' : 'Your details are used only for your request'}</span>
            <span>✨ {isAr ? 'معاينة مجانية للموقع' : 'Free on-site viewing'}</span>
          </div>
        </div>

        <div className="zero-actions-row">
          <button type="button" className="btn btn-primary" onClick={onResetFilters}>
            <RotateCcw size={16} />
            <span>{isAr ? 'عرض جميع العقارات المتاحة' : 'Show All Available Properties'}</span>
          </button>
        </div>
      </div>

      {/* Suggested Alternatives Section */}
      {suggestedProperties && suggestedProperties.length > 0 && (
        <div className="zero-suggestions-section">
          <div className="suggestions-header">
            <Sparkles size={20} className="text-gold" />
            <h4>{isAr ? 'عقارات بديلة مميزة يوصي بها خبراؤنا في سوهاج' : 'Recommended Top Alternatives in Sohag'}</h4>
          </div>

          <div className="properties-grid-3">
            {suggestedProperties.slice(0, 3).map((prop) => (
              <PropertyCard
                key={prop.id}
                property={prop}
                lang={lang}
                isFavorite={favorites.includes(prop.id)}
                onToggleFavorite={onToggleFavorite}
                isCompared={compareList.some((c) => c.id === prop.id)}
                onToggleCompare={onToggleCompare}
                onQuickView={onQuickView}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
