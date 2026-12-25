import { Phone, MessageSquare, Calendar, Send, Building, Download, ExternalLink, Plus, Search, Edit3, FileText, MapPin } from 'lucide-react';
import { getGoogleCalendarUrl, downloadIcsFile } from '../../../utils/calendarHelper';
import { Button, Badge, Select, Input } from '../../ui';
import { auditContactUse } from '../../../utils/contactAudit';
import { isSellerLead, firstContactPatch, sellerMissing, leadBudget, parseMoney, SELLER_DETAIL_LABELS } from '../../../utils/crmLeadViews';
import { askingPriceOf } from '../../../utils/leadPipeline';
import { sharePagesFor, sharePageMessage, completeDetailsMessage } from '../../../utils/sharePages';
import { SITE_URL } from '../../../config/siteConfig';
import { useState } from 'react';
import { answersFacts } from '../../../utils/buyerMatch';
import { daysLabel } from '../../../utils/pipelineCards';
import LeadTasks from './LeadTasks';
import { buildTimeline } from '../../../utils/clientTimeline';
import { PROPERTY_TYPES } from '../../../data/propertiesData';
import { getAreas } from '../../../utils/areasData';
import { areaNameOf } from '../../../utils/areaLookup';
import { OUTCOMES, STAGE_RULES, attemptsOf, outcomesOf, outcomeById, FOLLOW_UP_ACTIONS } from '../../../utils/stageGate';
import { lostReasonsFor } from '../../../utils/crmLeadViews';
import { useSiteSettings } from '../../../utils/siteSettings';
import ReviewRequestCard from './ReviewRequestCard';
import { FINISHING_LEVELS } from '../../../utils/unitHandover';
import { unitDisplayCode } from '../../../utils/propertyCode';

export default function LeadDrawerOverview({
  lead,
  egWhatsapp,
  handleLogCall,
  handleScheduleViewing,
  isAr,
  properties = [],
  selectedViewingPropId,
  setSelectedViewingPropId,
  setShowViewingForm,
  setViewingDateTime,
  showViewingForm,
  viewingDateTime,
  whatsappTemplates,
  onUpdateLead,
  triggerToast,
  agentName = '',
  onOpenClient,
  convertAction = null,
  activeRole,
  onOpenInspection = () => {}
}) {
  const details = lead?.details || {};
  // The same rule as the rest of the CRM: a buyer who gave a type and a size is still a buyer
  const isSeller = isSellerLead(lead || {});
  const scheduledTime = lead?.nextFollowUpAt || details.visitDate;
  const scheduledDate = scheduledTime ? new Date(scheduledTime) : null;
  const hasSchedule = scheduledDate && Number.isFinite(scheduledDate.getTime());
  // A follow-up date is a viewing only in the viewing stage; without one, the date is the visit the client asked for
  const isVisit = !lead?.nextFollowUpAt || lead?.status === 'site_visit';
  const viewingProp = properties.find(p => p.id === (lead?.viewingPropertyId || details.propertyId));
  const siteSettings = useSiteSettings();
  const L = (ar, en) => (isAr ? ar : en);
  const SELLER_OUTCOME_LABELS = {
    reached: 'تم التواصل مع المالك',
    interested: 'أكّد الرغبة في البيع والسعر',
    viewing_set: 'تحديد موعد معاينة وتثمين',
    viewing_done: 'تمت معاينة العقار وتصويره',
    offer: 'تقديم عرض شراء للمالك',
    agreed: 'الاتفاق على السعر وعقد البيع',
    callback: 'طلب مهلة / كلّمني بعدين',
    no_answer: 'لم يرد',
    not_fit: 'غير مناسب / صرف نظر',
    wrong_number: 'رقم غلط'
  };
  // The outcomes this stage offers (utils/stageGate STAGE_RULES), «لم يرد» attempts so far
  const stageOutcomes = (STAGE_RULES.find((s) => s.id === (lead?.status || 'new'))?.outcomes || []).map((id) => OUTCOMES.find((o) => o.id === id)).filter(Boolean);
  const attempts = attemptsOf(lead || {});
  // What was logged last, shown next to the buttons: the record of what happened, and what was done after it
  const lastOut = outcomesOf(lead || {}).at(-1) || null;
  const lastOutMeta = lastOut ? outcomeById(lastOut.id) : null;
  const [nowMs] = useState(() => Date.now());
  const agoText = (ms) => {
    const m = Math.max(0, Math.floor((nowMs - ms) / 60000));
    if (m < 60) return L(`من ${Math.max(1, m)} د`, `${Math.max(1, m)}m ago`);
    const h = Math.floor(m / 60);
    return h < 48 ? L(`من ${h} س`, `${h}h ago`) : daysLabel(nowMs - ms, isAr);
  };
  const logFollowUp = (action) => {
    if (!onUpdateLead) return;
    const at = new Date().toISOString();
    onUpdateLead(lead.id, {
      activityLogs: [{ timestamp: at, action: `بعد ${lastOutMeta?.ar || 'النتيجة'}: ${action.ar}`, kind: 'note', ...(agentName ? { agent: agentName } : {}) }, ...(Array.isArray(lead.activityLogs) ? lead.activityLogs : [])].slice(0, 100),
      lastActivityAt: at
    }, lead.version);
    triggerToast?.(L(`اتسجّل: ${action.ar}`, `Logged: ${action.en}`), 'success');
  };
  const [pendingNeg, setPendingNeg] = useState('');
  const [negReason, setNegReason] = useState('');
  const [editingPrice, setEditingPrice] = useState(false);
  const [inlinePriceInput, setInlinePriceInput] = useState('');
  const [editingSize, setEditingSize] = useState(false);
  const [inlineSizeInput, setInlineSizeInput] = useState('');

  const handleSavePrice = (e) => {
    e?.preventDefault();
    const cleanNum = Number(String(inlinePriceInput).replace(/[^0-9]/g, ''));
    if (!onUpdateLead || isNaN(cleanNum) || cleanNum <= 0) return;
    const at = new Date().toISOString();
    const prevPrice = askingPriceOf(lead) || parseMoney(lead?.budget);
    onUpdateLead(lead.id, {
      budget: cleanNum,
      // The deal's value (leadBudget) reads the top-level price first, the file reads the one in details: write both
      askingPrice: cleanNum,
      details: {
        ...(lead.details || {}),
        askingPrice: cleanNum,
        priceFormatted: `${cleanNum.toLocaleString('en-US')} ج.م`
      },
      activityLogs: [
        { timestamp: at, action: `تحديث السعر المطلوب: من ${prevPrice ? prevPrice.toLocaleString('en-US') : 'غير محدد'} إلى ${cleanNum.toLocaleString('en-US')} ج.م`, kind: 'note', ...(agentName ? { agent: agentName } : {}) },
        ...(Array.isArray(lead.activityLogs) ? lead.activityLogs : [])
      ].slice(0, 100),
      lastActivityAt: at
    }, lead.version);
    setEditingPrice(false);
    triggerToast?.(L(`تم تحديث السعر إلى ${cleanNum.toLocaleString('en-US')} ج.م`, `Price updated to ${cleanNum.toLocaleString('en-US')} EGP`), 'success');
  };

  const handleSaveSize = (e) => {
    e?.preventDefault();
    const cleanSize = parseInt(String(inlineSizeInput).replace(/[^0-9]/g, ''), 10);
    if (!onUpdateLead || !cleanSize || cleanSize <= 0) return;
    const at = new Date().toISOString();
    onUpdateLead(lead.id, {
      details: {
        ...(lead.details || {}),
        size: cleanSize
      },
      activityLogs: [
        { timestamp: at, action: `تسجيل مساحة العقار: ${cleanSize} م²`, kind: 'note', ...(agentName ? { agent: agentName } : {}) },
        ...(Array.isArray(lead.activityLogs) ? lead.activityLogs : [])
      ].slice(0, 100),
      lastActivityAt: at
    }, lead.version);
    setEditingSize(false);
    triggerToast?.(L(`تم تسجيل المساحة: ${cleanSize} م²`, `Size saved: ${cleanSize} m²`), 'success');
  };

  // Sending a message counts as the first reply: the "no reply" clock stops
  const markContacted = () => {
    auditContactUse(lead, 'whatsapp');
    const patch = firstContactPatch(lead);
    if (patch && onUpdateLead) onUpdateLead(lead.id, patch, lead.version);
  };
  // «ابعتله صفحة»: a page of the site on WhatsApp, owners' pages first for an owner
  const pages = sharePagesFor(isSeller);
  const [pagePath, setPagePath] = useState(pages[0].path);
  const page = pages.find((p) => p.path === pagePath) || pages[0];
  const pageMessage = sharePageMessage(page, { name: lead?.name, siteUrl: SITE_URL });
  // An owner whose request lacks the size, the address or photos: one tap sends the full form and logs it
  const missing = sellerMissing(lead || {}).map((k) => SELLER_DETAIL_LABELS[k]);
  const completeMessage = completeDetailsMessage({ name: lead?.name, missing, siteUrl: SITE_URL });
  const sendCompletion = () => {
    auditContactUse(lead, 'whatsapp');
    if (!onUpdateLead) return;
    const at = new Date().toISOString();
    onUpdateLead(lead.id, {
      ...(firstContactPatch(lead, at) || {}),
      activityLogs: [{ timestamp: at, action: `بعتّله رابط تكملة البيانات (${missing.join('، ')})`, kind: 'note', ...(agentName ? { agent: agentName } : {}) }, ...(Array.isArray(lead.activityLogs) ? lead.activityLogs : [])].slice(0, 100),
      lastActivityAt: at
    }, lead.version);
  };

  const handleDownloadCalendar = () => {
    if (!hasSchedule) return;
    const propTitle = viewingProp ? (isAr ? viewingProp.title_ar : viewingProp.title_en) : L('عقار 1Line', '1Line Property');
    downloadIcsFile({
      title: isVisit ? `معاينة: ${propTitle} (${lead.name})` : `متابعة العميل: ${lead.name}`,
      description: `${isVisit ? 'معاينة ميدانية' : 'متابعة'} مع العميل: ${lead.name}\nالهاتف: ${lead.phone || lead.whatsapp}\nكود العقار: ${viewingProp ? unitDisplayCode(viewingProp) : '—'}\nملاحظات: ${lead.notes || '—'}`,
      location: lead.area || 'سوهاج',
      start: scheduledDate,
      filename: `${isVisit ? 'viewing' : 'follow-up'}-${lead.name || 'client'}.ics`
    });
  };

  const googleCalUrl = hasSchedule ? getGoogleCalendarUrl({
    title: `${isVisit ? 'معاينة عقار 1Line' : 'متابعة عميل'}: ${lead?.name || ''}`,
    description: `${isVisit ? 'معاينة' : 'متابعة'} مع العميل ${lead?.name || ''} - هاتف: ${lead?.phone || lead?.whatsapp || ''}`,
    location: lead?.area || 'سوهاج',
    start: scheduledDate
  }) : '';

  const rawArea = details.area || lead?.area;
  const quickType = PROPERTY_TYPES.find((t) => t.id === (details.propertyType || lead?.propertyType))?.name_ar;
  const quickArea = !rawArea ? '' : rawArea === 'all' ? L('كل المناطق', 'All areas') : areaNameOf(rawArea, getAreas(), isAr);
  
  const rawAskingPrice = askingPriceOf(lead) || parseMoney(lead?.budget);
  const isSuspiciouslyLowForTotal = isSeller && rawAskingPrice > 0 && rawAskingPrice < 100000;
  
  let formattedPriceDisplay = '';
  if (rawAskingPrice > 0) {
    const formattedNum = Number(rawAskingPrice).toLocaleString('en-US');
    if (isSuspiciouslyLowForTotal) {
      formattedPriceDisplay = `${formattedNum} ${L('ج.م (قد يكون للمتر)', 'EGP (may be per m²)')}`;
    } else {
      formattedPriceDisplay = `${formattedNum} ${L('ج.م', 'EGP')}`;
    }
  } else if (details.estimatedAvg) {
    formattedPriceDisplay = `${Number(details.estimatedAvg).toLocaleString('en-US')} ${L('ج.م (تقدير آلي)', 'EGP (estimate)')}`;
  }

  const finishVal = details.finishingLabelAr || details.finishing || details.finish;
  const finishDisplay = FINISHING_LEVELS.find((f) => f.id === finishVal)?.[isAr ? 'ar' : 'en'] || finishVal;
  // The area has its own line: repeating it here hid that the address itself is missing
  const fullAddress = details.address || details.street;
  const floorText = String(details.floor || '');

  const sellerAll = [
    [L('نوع العقار', 'Type'), quickType],
    [L('المنطقة', 'Area'), quickArea],
    [L('السعر المطلوب', 'Asking price'), formattedPriceDisplay],
    [L('المساحة', 'Size'), details.size ? `${details.size} ${L('م²', 'm²')}` : ''],
    [L('الغرف', 'Rooms'), details.rooms],
    [L('الدور', 'Floor'), floorText === 'ground' ? L('أرضي', 'Ground') : floorText],
    [L('التشطيب', 'Finishing'), finishDisplay],
    [L('العنوان', 'Address'), fullAddress, true],
    [L('المميزات', 'Features'), Array.isArray(details.featuresAr) ? details.featuresAr.join('، ') : (Array.isArray(details.features) ? details.features.join('، ') : ''), true],
    [L('المستندات', 'Legal'), details.legalSummaryAr || details.legal]
  ];
  // Nothing recorded is said once, in one quiet line; size, address and photos have the line with the buttons
  const notRecorded = sellerAll.filter(([k, v]) => !v && ![L('المساحة', 'Size'), L('العنوان', 'Address'), L('المميزات', 'Features')].includes(k)).map(([k]) => k);
  const sellerFacts = sellerAll.filter(([, v]) => Boolean(v));
  // Newer requests name each photo's spot (street, frontage…) in photoLabels, same order as images
  const sellerPhotos = (Array.isArray(details.images) ? details.images : [])
    .filter((url) => typeof url === 'string' && url)
    .map((url, i) => ({ url, label: Array.isArray(details.photoLabels) ? details.photoLabels[i] || '' : '' }));

  // What the buyer answered in «رشح لي عقاري» (saved with the lead as data)
  const matchFacts = isSeller ? [] : answersFacts(details.matchAnswers, Array.isArray(details.areas) ? details.areas.filter(Boolean) : []);

  // Complete facts without stripping fields away
  const buyerBasics = [
    [L('نوع العقار', 'Type'), quickType],
    [L('المنطقة', 'Area'), quickArea],
    [L('الميزانية', 'Budget'), leadBudget(lead || {}) > 0 && `${leadBudget(lead).toLocaleString('en-US')} ${L('ج.م', 'EGP')}`],
    [L('المقدم المتاح', 'Down payment'), (details.downPayment || lead?.downPayment) && `${Number(String(details.downPayment || lead?.downPayment).replace(/[^0-9.]/g, '') || 0).toLocaleString('en-US')} ${L('ج.م', 'EGP')}`],
    [L('القسط الشهري', 'Monthly installment'), (details.monthlyInstallment || lead?.monthlyInstallment) && `${Number(String(details.monthlyInstallment || lead?.monthlyInstallment).replace(/[^0-9.]/g, '') || 0).toLocaleString('en-US')} ${L('ج.م/شهر', 'EGP/mo')}`],
    [L('طريقة السداد', 'Payment method'), (details.paymentMethod || details.financingType || lead?.financing) && (details.paymentMethod === 'cash' || lead?.financing === 'cash' ? L('كاش فوري', 'Cash') : (details.paymentMethod === 'installments' || lead?.financing === 'installments' ? L('تقسيط على دفعات', 'Installments') : L('تمويل عقاري', 'Mortgage')))],
    [L('الغرض من الشراء', 'Purpose'), details.reasonForBuying || (details.purpose === 'live' ? L('سكن عائلي أساسي', 'Primary residence') : (details.purpose === 'invest' ? L('استثمار وعائد إيجاري', 'Investment') : details.purpose))],
    [L('موعد الشراء', 'Timeframe'), details.timeframe === 'immediate' ? L('فوري وعاجل', 'Immediate') : (details.timeframe || details.moveInDate)],
    [L('مصدر الدخل / التمويل', 'Funding source'), details.sourceOfFunds || details.incomeSource],
    [L('عدد أفراد الأسرة', 'Family size'), details.familySize ? `${details.familySize} ${L('أفراد', 'members')}` : '']
  ].filter(([, v]) => Boolean(v));
  const briefFacts = isSeller ? sellerFacts : (matchFacts.length ? matchFacts : buyerBasics);

  // What the client wrote himself (the notes without the team's log lines)
  const words = buildTimeline(lead).words;

  return (
    <div className="crm-ld__stack">
      {lead?.status === 'closed' && <ReviewRequestCard lead={lead} egWhatsapp={egWhatsapp} googleUrl={siteSettings.reviews?.googleUrl || ''} isAr={isAr} onUpdateLead={onUpdateLead} />}

      {/* 1. What to do next, and what just happened */}
      <LeadTasks lead={lead} isAr={isAr} triggerToast={triggerToast} onUpdateLead={onUpdateLead} title={L('الخطوة الجاية', 'Next step')} activeRole={activeRole} />

      <section className="crm-ld__block" aria-labelledby="crm-ld-call">
        <h3 id="crm-ld-call" className="crm-ld__h"><Phone size={16} aria-hidden="true" />{L('حصل إيه؟', 'What happened?')}</h3>
        <p className="crm-ld__hint">
          {L('دوسة واحدة تسجّل النتيجة.', 'One tap logs the result.')}
          {attempts > 0 && ` ${L(`آخر ${attempts} محاولة بلا رد.`, `${attempts} tries without an answer.`)}`}
        </p>
        <div className="crm-ld__row">
          {stageOutcomes.map((o) => {
            const label = isSeller && isAr && SELLER_OUTCOME_LABELS[o.id] ? SELLER_OUTCOME_LABELS[o.id] : (isAr ? o.ar : o.id);
            return (
              <Button
                key={o.id}
                variant="secondary"
                size="sm"
                className={`crm-ld__out is-${o.kind}`}
                onClick={() => (o.kind === 'negative' ? (setPendingNeg(o.id), setNegReason('')) : handleLogCall(o.id))}
              >
                {label}
              </Button>
            );
          })}
        </div>
        {lastOutMeta && (
          <div className={`crm-ld__last is-${lastOutMeta.kind}`}>
            <span>{L('آخر نتيجة', 'Last result')}: <b>{(isSeller && isAr && SELLER_OUTCOME_LABELS[lastOut.id]) ? SELLER_OUTCOME_LABELS[lastOut.id] : lastOutMeta.ar}{lastOut.id === 'no_answer' && attempts > 0 ? ` · ${L(`محاولة ${attempts}`, `try ${attempts}`)}` : ''}</b></span>
            <small>{agoText(lastOut.at)}</small>
          </div>
        )}
        {lastOut && (lastOut.id === 'no_answer' || lastOut.id === 'callback') && (
          <div className="crm-ld__followup">
            <span>{L('عملت إيه بعدها؟', 'What did you do after?')}</span>
            <div className="crm-ld__row">
              {FOLLOW_UP_ACTIONS.map((a) => (
                <Button key={a.id} variant="ghost" size="sm" onClick={() => logFollowUp(a)}>{L(a.ar, a.en)}</Button>
              ))}
            </div>
          </div>
        )}
        {lastOut && lastOut.id === 'not_fit' && lead?.status !== 'lost' && lead?.status !== 'inactive' && (
          <div className="crm-ld__followup">
            <span>{L('العقار غير مناسب — الإجراء المقترح:', 'Not a fit — Suggested action:')}</span>
            <div className="crm-ld__row">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  onUpdateLead?.(lead.id, {
                    status: 'lost',
                    lostReason: 'not_interested',
                    lostNote: 'غير مناسب / صرف نظر',
                    lostAt: new Date().toISOString()
                  }, lead.version);
                  triggerToast?.(L('تم نقل العميل إلى مرحلة خسارة', 'Moved to lost'), 'info');
                }}
              >
                {L('نقل إلى خسارة', 'Move to lost')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  onUpdateLead?.(lead.id, {
                    status: 'inactive',
                    lastActivityAt: new Date().toISOString()
                  }, lead.version);
                  triggerToast?.(L('تم نقل العميل إلى غير متفاعل', 'Moved to inactive'), 'info');
                }}
              >
                {L('نقل إلى غير متفاعل', 'Move to inactive')}
              </Button>
            </div>
          </div>
        )}
        {pendingNeg && (
          <form
            className="crm-ld__form"
            onSubmit={(e) => { e.preventDefault(); if (!negReason) return; handleLogCall(pendingNeg, { reason: negReason, lose: true }); setPendingNeg(''); setNegReason(''); }}
          >
            <Select
              label={`${OUTCOMES.find((o) => o.id === pendingNeg)?.ar}: ${L('السبب', 'reason')}`}
              required
              value={negReason}
              onChange={(e) => setNegReason(e.target.value)}
              placeholder={L('اختار السبب', 'Choose a reason')}
              options={lostReasonsFor(lead).map((r) => ({ value: r.id, label: r.ar }))}
            />
            <div className="crm-ld__row">
              <Button type="submit" size="sm" disabled={!negReason}>{L('سجّل وانقله لخسارة', 'Log and mark as lost')}</Button>
              <Button type="button" variant="secondary" size="sm" disabled={!negReason} onClick={() => { handleLogCall(pendingNeg, { reason: negReason }); setPendingNeg(''); setNegReason(''); }}>{L('سجّل وسيبه في مرحلته', 'Log only')}</Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => { setPendingNeg(''); setNegReason(''); }}>{L('إلغاء', 'Cancel')}</Button>
            </div>
          </form>
        )}
      </section>

      {hasSchedule && (
        <section className="crm-ld__block crm-ld__block--info" aria-labelledby="crm-ld-visit">
          <div className="crm-ld__block-head">
            <h3 id="crm-ld-visit" className="crm-ld__h"><Calendar size={16} aria-hidden="true" />{isVisit ? L('موعد المعاينة', 'Viewing') : L('ميعاد المتابعة', 'Follow-up')}</h3>
            <strong className="crm-ld__when">
              {scheduledDate.toLocaleString(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' })}
            </strong>
          </div>
          <div className="crm-ld__row">
            <Button variant="secondary" size="sm" icon={<Download size={16} aria-hidden="true" />} onClick={handleDownloadCalendar}>
              {L('حفظ في تقويم الموبايل', 'Save to phone calendar')}
            </Button>
            {googleCalUrl && (
              <a href={googleCalUrl} target="_blank" rel="noopener noreferrer" className="ui-btn ui-btn--secondary ui-btn--sm">
                <ExternalLink size={16} aria-hidden="true" />{L('تقويم Google', 'Google Calendar')}
              </a>
            )}
          </div>
        </section>
      )}

      {/* 2. What he asked for, in short (the whole file is under «العميل») */}
      <section className="crm-ld__block crm-ld__brief" aria-labelledby="crm-ld-brief">
        <div className="crm-ld__block-head">
          <h3 id="crm-ld-brief" className="crm-ld__h">
            {isSeller ? <Building size={16} aria-hidden="true" /> : <Search size={16} aria-hidden="true" />}
            {isSeller ? L('العقار المعروض للبيع', 'Property for sale') : L('طلب العميل', 'What he asked for')}
          </h3>
          <div className="crm-ld__row">
            {convertAction}
            {onOpenClient && <Button variant="ghost" size="sm" onClick={onOpenClient}>{L('كل التفاصيل', 'All details')}</Button>}
          </div>
        </div>
        {briefFacts.length > 0 ? (
          <dl className="crm-ld__facts">
            {briefFacts.map(([label, value, wide]) => {
              const isPrice = label === L('السعر المطلوب', 'Asking price');
              const isSize = label === L('المساحة', 'Size');
              return (
                <div key={label} className={`${isPrice && editingPrice ? 'crm-ld__fact--editing' : ''} ${wide ? 'crm-ld__fact--wide' : ''}`}>
                  <dt>{label}</dt>
                  {isPrice && editingPrice ? (
                    <dd className="crm-ld__inline-edit-box">
                      <form onSubmit={handleSavePrice} className="crm-ld__inline-form">
                        <input
                          type="number"
                          autoFocus
                          value={inlinePriceInput}
                          onChange={(e) => setInlinePriceInput(e.target.value)}
                          placeholder={L('السعر بالجنيه...', 'Price in EGP...')}
                          className="crm-ld__inline-input"
                        />
                        <div className="crm-ld__inline-btns">
                          <Button variant="primary" size="sm" type="submit">{L('حفظ', 'Save')}</Button>
                          <Button variant="ghost" size="sm" type="button" onClick={() => setEditingPrice(false)}>{L('إلغاء', 'Cancel')}</Button>
                        </div>
                      </form>
                    </dd>
                  ) : isSize && editingSize ? (
                    <dd className="crm-ld__inline-edit-box">
                      <form onSubmit={handleSaveSize} className="crm-ld__inline-form">
                        <input
                          type="number"
                          autoFocus
                          value={inlineSizeInput}
                          onChange={(e) => setInlineSizeInput(e.target.value)}
                          placeholder={L('المساحة م²...', 'Size m²...')}
                          className="crm-ld__inline-input"
                        />
                        <div className="crm-ld__inline-btns">
                          <Button variant="primary" size="sm" type="submit">{L('حفظ', 'Save')}</Button>
                          <Button variant="ghost" size="sm" type="button" onClick={() => setEditingSize(false)}>{L('إلغاء', 'Cancel')}</Button>
                        </div>
                      </form>
                    </dd>
                  ) : (
                    <dd className="crm-ld__fact-val">
                      <span>{value}</span>
                      {isSeller && isPrice && onUpdateLead && (
                        <div className="crm-ld__inline-actions">
                          <button
                            type="button"
                            className="crm-ld__inline-edit-btn"
                            onClick={() => { setEditingPrice(true); setInlinePriceInput(String(rawAskingPrice || '')); }}
                            title={L('تعديل السعر مباشرة', 'Edit price')}
                          >
                            <Edit3 size={12} aria-hidden="true" />
                          </button>
                          {isSuspiciouslyLowForTotal && details.size > 0 && (
                            <button
                              type="button"
                              className="ui-btn ui-btn--secondary ui-btn--sm crm-ld__calc-btn"
                              onClick={() => {
                                const calculated = details.size * rawAskingPrice;
                                setInlinePriceInput(String(calculated));
                                setEditingPrice(true);
                              }}
                              title={L('احتساب السعر الإجمالي بضرب سعر المتر في المساحة', 'Calculate total')}
                            >
                              {L(`احتساب الإجمالي (${(details.size * rawAskingPrice).toLocaleString('en-US')} ج.م)`, `Calc total`)}
                            </button>
                          )}
                        </div>
                      )}
                      {isSeller && isSize && onUpdateLead && (
                        <button
                          type="button"
                          className="crm-ld__inline-edit-btn"
                          onClick={() => { setEditingSize(true); setInlineSizeInput(String(details.size || '')); }}
                          title={L('تعديل المساحة مباشرة', 'Edit size')}
                        >
                          <Edit3 size={12} aria-hidden="true" />
                        </button>
                      )}
                    </dd>
                  )}
                </div>
              );
            })}
          </dl>
        ) : (
          <p className="crm-ld__hint">{isSeller
            ? L('العميل ملاّ الاسم والرقم بس، ومفيش تفاصيل عن العقار لسه.', 'Only a name and number came with this request.')
            : L('العميل سايب الاسم والرقم بس، ومفيش تفاصيل عن طلبه لسه.', 'Only a name and number came with this request.')}</p>
        )}
        {isSeller && notRecorded.length > 0 && <p className="crm-ld__hint">{L(`لسه مش مسجّل: ${notRecorded.join('، ')}`, `Not recorded: ${notRecorded.join(', ')}`)}</p>}
        {isSeller && missing.length > 0 && (
          <div className="crm-ld__missing">
            <span className="crm-ld__missing-text">{L(`ناقص: ${missing.join('، ')}`, `Missing: ${missing.join(', ')}`)}</span>
            <div className="crm-ld__missing-actions">
              {!details.size && (
                editingSize ? (
                  <form onSubmit={handleSaveSize} className="crm-ld__inline-form">
                    <input
                      type="number"
                      autoFocus
                      value={inlineSizeInput}
                      onChange={(e) => setInlineSizeInput(e.target.value)}
                      placeholder={L('المساحة م²...', 'Size m²...')}
                      className="crm-ld__inline-input"
                    />
                    <Button variant="primary" size="sm" type="submit">{L('حفظ', 'Save')}</Button>
                    <Button variant="ghost" size="sm" type="button" onClick={() => setEditingSize(false)}>{L('إلغاء', 'Cancel')}</Button>
                  </form>
                ) : (
                  <button
                    type="button"
                    className="ui-btn ui-btn--secondary ui-btn--sm"
                    onClick={() => { setEditingSize(true); setInlineSizeInput(''); }}
                  >
                    {L('تسجيل المساحة', 'Add size')}
                  </button>
                )
              )}
              {egWhatsapp && (
                <a
                  href={`https://wa.me/${egWhatsapp}?text=${encodeURIComponent(completeMessage)}`}
                  onClick={sendCompletion}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ui-btn ui-btn--secondary ui-btn--sm"
                >
                  <Send size={14} aria-hidden="true" />{L('رابط تكملة البيانات', 'Send form link')}
                </a>
              )}
            </div>
          </div>
        )}
        {sellerPhotos.length > 0 && (
          <div className="crm-ld__photos-preview">
            <span className="crm-ld__photos-label">
              {isAr ? `صور العقار المرفوعة (${sellerPhotos.length})` : `Uploaded photos (${sellerPhotos.length})`}
            </span>
            <ul className="crm-ld__photos">
              {sellerPhotos.map((photo, pIdx) => (
                <li key={photo.url || pIdx}>
                  <a href={photo.url} target="_blank" rel="noopener noreferrer">
                    <img src={photo.url} alt={photo.label || 'صورة العقار'} loading="lazy" />
                    {photo.label && <span>{photo.label}</span>}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
        {words && <p className="cf-words"><small>{L('كتب بنفسه', 'In his words')}</small>{words}</p>}
      </section>

      {/* Field Inspection & Valuation Block — a seller's property is inspected and valued, never a buyer's own file */}
      {isSeller && (
      <section className="crm-ld__block crm-ld__block--info crm-ld__block--accent" aria-labelledby="crm-ld-inspection">
        <div className="crm-ld__block-head">
          <h3 id="crm-ld-inspection" className="crm-ld__h crm-ld__h--row">
            <FileText size={16} aria-hidden="true" />
            {L('الفحص الميداني والتثمين', 'Field Inspection & Valuation')}
          </h3>
          {lead.siteVisitReport ? (
            <Badge tone="accent">{L('تقرير معتمد', 'Report Approved')}</Badge>
          ) : (
            <Badge tone="muted">{L('بانتظار المعاينة', 'Pending Viewing')}</Badge>
          )}
        </div>
        {lead.siteVisitReport ? (
          <div className="crm-ld__inspection-body">
            <div className="crm-ld__inspection-row">
              <span>{L('سعر المتر الميداني:', 'Price/sqm:')} <strong>{Number(lead.siteVisitReport.valuation?.askingPerSqm || 0).toLocaleString('en-US')} ج.م/م²</strong></span>
              <span className="crm-ld__inspection-val">{lead.siteVisitReport.valuation?.valuationText}</span>
            </div>
            {lead.siteVisitReport.gps?.lat && (
              <span className="crm-ld__inspection-gps">
                <MapPin size={12} /> {L('موقع GPS موثق', 'Verified GPS')} ({lead.siteVisitReport.gps.lat}, {lead.siteVisitReport.gps.lng})
              </span>
            )}
            <div className="crm-ld__row crm-ld__row--spaced">
              <Button variant="secondary" size="sm" icon={<FileText size={14} />} onClick={onOpenInspection}>
                {L('عرض وتعديل تقرير الفحص', 'View / Edit Inspection Report')}
              </Button>
            </div>
          </div>
        ) : (
          <div className="crm-ld__inspection-empty">
            <p className="crm-ld__inspection-hint">
              {L('سجّل فحص المرافق، الحالة الإنشائية، سند الملكية وتثمين 1Line الميداني واجتياز شروط مرحلة المعاينة.', 'Record utilities, structure, deed clearance, and 1Line valuation.')}
            </p>
            <div className="crm-ld__row">
              <Button variant="primary" size="sm" icon={<FileText size={14} />} onClick={onOpenInspection}>
                {L('فتح استمارة الفحص الميداني والتثمين', 'Open Field Inspection Form')}
              </Button>
            </div>
          </div>
        )}
      </section>
      )}

        <div className="crm-ld__tools">
          <h3 className="crm-ld__tools-h">{L('إرسال وحجز', 'Send & book')}</h3>
      {egWhatsapp && (
        <details className="crm-ld__block crm-ld__fold">
          <summary className="crm-ld__fold-sum"><MessageSquare size={16} aria-hidden="true" />{L('رسايل واتساب جاهزة', 'WhatsApp templates')}</summary>
          <ul className="crm-ld__list">
            {whatsappTemplates.map((tpl) => (
              <li key={tpl.title} className="crm-ld__tpl">
                <div className="crm-ld__tpl-text">
                  <span className="crm-ld__tpl-title">{tpl.title}</span>
                  <span className="crm-ld__tpl-msg">{tpl.msg}</span>
                </div>
                <a
                  href={`https://wa.me/${egWhatsapp}?text=${encodeURIComponent(tpl.msg)}`}
                  onClick={markContacted}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ui-btn ui-btn--secondary ui-btn--sm"
                >
                  <Send size={16} aria-hidden="true" />{L('ابعت', 'Send')}
                </a>
              </li>
            ))}
          </ul>
        </details>
      )}

      {egWhatsapp && (
        <details className="crm-ld__block crm-ld__fold">
          <summary className="crm-ld__fold-sum"><ExternalLink size={16} aria-hidden="true" />{L('ابعتله صفحة من الموقع', 'Send a page of the site')}</summary>
          <Select
            label={L('الصفحة', 'Page')}
            value={pagePath}
            onChange={(e) => setPagePath(e.target.value)}
            options={pages.map((p) => ({ value: p.path, label: p.ar }))}
          />
          <p className="crm-ld__tpl-msg crm-ld__page-preview">{pageMessage}</p>
          <div className="crm-ld__row">
            <a
              href={`https://wa.me/${egWhatsapp}?text=${encodeURIComponent(pageMessage)}`}
              onClick={markContacted}
              target="_blank"
              rel="noopener noreferrer"
              className="ui-btn ui-btn--secondary ui-btn--sm"
            >
              <Send size={16} aria-hidden="true" />{L('ابعتها واتساب', 'Send on WhatsApp')}
            </a>
          </div>
        </details>
      )}

      <section className="crm-ld__block" aria-labelledby="crm-ld-schedule">
        <div className="crm-ld__block-head">
          <h3 id="crm-ld-schedule" className="crm-ld__h"><Calendar size={16} aria-hidden="true" />{L('حجز معاينة', 'Book a viewing')}</h3>
          <Button
            variant="ghost"
            size="sm"
            icon={showViewingForm ? null : <Plus size={16} aria-hidden="true" />}
            aria-expanded={showViewingForm}
            onClick={() => setShowViewingForm(!showViewingForm)}
          >
            {showViewingForm ? L('إلغاء', 'Cancel') : L('احجز', 'Book')}
          </Button>
        </div>
        {showViewingForm && (
          <form onSubmit={handleScheduleViewing} className="crm-ld__form">
            <Select
              label={L('العقار', 'Property')}
              required
              value={selectedViewingPropId}
              onChange={(e) => setSelectedViewingPropId(e.target.value)}
              placeholder={L('اختار من المحفظة', 'Choose from the portfolio')}
              options={properties.map((p) => ({
                value: p.id,
                label: `${unitDisplayCode(p)} — ${p.title_ar || p.title_en}${p.price ? ` (${Number(p.price).toLocaleString('en-US')} ${L('ج.م', 'EGP')})` : ''}`
              }))}
            />
            <Input
              label={L('اليوم والساعة', 'Date and time')}
              type="datetime-local"
              required
              value={viewingDateTime}
              onChange={(e) => setViewingDateTime(e.target.value)}
            />
            <Button type="submit">{L('أكّد المعاينة', 'Confirm viewing')}</Button>
          </form>
        )}
      </section>
    </div>
    </div>
  );
}
