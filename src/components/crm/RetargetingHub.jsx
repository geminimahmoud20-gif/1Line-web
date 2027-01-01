import { useState, useMemo } from 'react';
import { 
  Send, 
  Users, 
  Copy, 
  Check, 
  Zap
} from 'lucide-react';
import { openWhatsAppSafely } from '../../utils/founderCmsData';
import { amountOf, segmentLeads, RETARGETING_COOLDOWN_DAYS, daysSinceRetargeted, inCooldown } from '../../utils/retargetingSegments';
import { markWhatsAppOpened } from '../../utils/pendingWhatsApp';
import LeadScorePill from './LeadScorePill';

export default function RetargetingHub({
  leads = [],
  properties = [],
  onUpdateLead,
  lang = 'ar',
  triggerToast
}) {
  const isAr = lang === 'ar';

  // Active Audience Segment Tab
  // 'vip_cash' | 'installment' | 'investors' | 'dormant' | 'price_drop'
  const [activeSegment, setActiveSegment] = useState('vip_cash');
  const [selectedPropertyId, setSelectedPropertyId] = useState(properties[0]?.id || '');
  const [copiedId, setCopiedId] = useState(null);
  const [mountTime] = useState(() => Date.now());

  const selectedProperty = useMemo(() => {
    return properties.find(p => p.id === selectedPropertyId) || properties[0] || {};
  }, [properties, selectedPropertyId]);

  const propTitle = isAr ? selectedProperty.title_ar : selectedProperty.title_en;
  const propLocation = isAr ? selectedProperty.locationName_ar : selectedProperty.locationName_en;
  const propPrice = selectedProperty.price ? selectedProperty.price.toLocaleString('en-US') + ' ج.م' : 'سعر مميز';
  const propDownPayment = selectedProperty.downPayment ? selectedProperty.downPayment.toLocaleString('en-US') + ' ج.م' : 'مقدم ميسر';
  const propInstallment = selectedProperty.monthlyInstallment ? selectedProperty.monthlyInstallment.toLocaleString('en-US') + ' ج.م' : 'أقساط مرنة';

  // Dynamic Segmentation Engine
  // Every "buy a unit" segment (vip_cash, installment, price_drop, dormant) is for a buyer only — an
  // owner listing a property or a broker working on commission has no business getting "اغتنم العرض"
  // copy about a unit for sale; they get their own, separate segment (investors) or none at all here.
  // The actual rules live in utils/retargetingSegments.js, unit-tested there.
  const segmentedLeads = useMemo(
    () => segmentLeads(leads, { selectedProperty, now: mountTime }),
    [leads, selectedProperty, mountTime]
  );

  const currentList = segmentedLeads[activeSegment] || [];

  // Total purchasing power of current segment
  const segmentTotalVolume = currentList.reduce((acc, curr) => {
    // Recorded amounts only (an unknown budget adds nothing, it is not assumed to be 2.5M)
    return acc + amountOf(curr);
  }, 0);

  // Generate Personalized WhatsApp Copy per Segment
  const getWhatsAppMessage = (lead) => {
    const name = lead.name || (isAr ? 'العميل الموقر' : 'Valued Client');
    const area = lead.details?.area || (isAr ? 'سوهاج' : 'Sohag');

    if (activeSegment === 'vip_cash') {
      return isAr
        ? `💎 *فرصة حصرية لكبار العملاء — شركة 1Line العقارية*\n\n` +
          `أهلاً أستاذ *${name}*،\n` +
          `تواصلت معك تحديداً لأننا تعاقدنا للتو على *وحدة نادرة ومسجلة شهر عقاري* تلائم تطلعاتكم السكنية والاستثمارية:\n\n` +
          `🏢 *${propTitle}*\n` +
          `📍 *الموقع المميز:* ${propLocation}\n` +
          `📐 *المساحة:* ${selectedProperty.size || 160} م² بتشطيب الترا لوكس\n` +
          `💰 *السعر الإجمالي:* ${propPrice}\n\n` +
          `📸 يمكنك معاينة الوحدة والاطلاع على الموقف القانوني اليوم قبل طرحها للإعلان العام.\n` +
          `📲 هل نحدد موعداً للمعاينة الخاصة غداً؟`
        : `💎 *Exclusive VIP Opportunity — 1Line Real Estate*\n\n` +
          `Dear Mr/Ms *${name}*,\n` +
          `We have secured an exclusive prime property matching your profile:\n\n` +
          `🏢 *${propTitle}*\n` +
          `📍 *Location:* ${propLocation}\n` +
          `💰 *Price:* ${propPrice}\n\n` +
          `Would you like to arrange a private viewing?`;
    }

    if (activeSegment === 'installment') {
      return isAr
        ? `🏡 *تسهيلات كبرى في السداد — شقتك بمقدم ميسر بسوهاج*\n\n` +
          `مساء الخير أ. *${name}*،\n` +
          `بناءً على طلبكم لشقة بتسهيلات في ${area}، تم فتح الحجز في مرحلة جديدة بأنظمة سداد مريحة:\n\n` +
          `🏢 *${propTitle}*\n` +
          `📍 *الموقع:* ${propLocation}\n` +
          `💳 *المقدم:* ${propDownPayment} فقط\n` +
          `💵 *القسط الشهري:* ${propInstallment} على أطول فترة سداد\n` +
          `📑 *خالصة التراخيص والمرافق*\n\n` +
          `📲 للحجز والاستفسار عن جدول الأقساط، تواصل معنا فوراً.`
        : `🏡 *Flexible Payment Plan Available — 1Line Real Estate*\n\n` +
          `Hello ${name},\n` +
          `A new phase is now open with flexible installments for *${propTitle}* in ${propLocation}.\n` +
          `Down Payment: ${propDownPayment} | Monthly: ${propInstallment}.\n` +
          `Contact us to schedule a site visit!`;
    }

    if (activeSegment === 'investors') {
      return isAr
        ? `📈 *دراسة جدوى استثمارية بعائد إيجاري مرتفع — 1LINE INVEST*\n\n` +
          `أهلاً أستاذ *${name}*،\n` +
          `فرصة استثمارية متاحة الآن بسوهاج:\n\n` +
          `🏢 *الأصل العقاري:* ${propTitle}\n` +
          `📍 *الموقع التجاري والحيوي:* ${propLocation}\n` +
          `💵 *السعر الإجمالي:* ${propPrice} \n` +
          `📄 المستندات متاحة للمراجعة القانونية قبل التعاقد.\n\n` +
          `📊 لطلب تفاصيل العقار وإيجارات مقارنة في المنطقة، رد على هذه الرسالة.`
        : `📈 *Investment Opportunity — 1Line Real Estate*\n\n` +
          `Dear ${name},\n` +
          `An investment property is now available: *${propTitle}*.\n` +
          `Reply to receive details and comparable rents in the area.`;
    }

    if (activeSegment === 'price_drop') {
      return isAr
        ? `⚡ *تحديث عاجل: تخفيض سعر العقار لسرعة البيع!*\n\n` +
          `مساء الخير أ. *${name}*،\n` +
          `بخصوص العقار *${propTitle}* في *${propLocation}* الذي استفسرت عنه سابقاً:\n\n` +
          `🔥 وافق المالك اليوم على *تخفيض السعر بنسبة استثنائية* لسرعة إتمام البيع هذا الأسبوع!\n` +
          `💰 *السعر الحالي الجديد:* ${propPrice}\n` +
          `📑 *جاهز للاستلام الفوري وعقد مسجل*\n\n` +
          `⏳ العرض ساري لأسبقية الحجز. هل نحدد موعداً لمعاينته اليوم؟`
        : `⚡ *Urgent Price Reduction Alert!*\n\n` +
          `Dear ${name},\n` +
          `The owner has reduced the price for *${propTitle}* to ${propPrice}.\n` +
          `Available for immediate handover. Reply to book a viewing today!`;
    }

    // Default: Dormant Lead Re-warming
    return isAr
      ? `🌸 *تقرير عقارات سوهاج 2026 الحصري — شركة 1Line*\n\n` +
        `أهلاً بك أ. *${name}*، نتمنى أن تكون بأفضل حال 🌸\n\n` +
        `أصدرت إدارتنا الاستشارية *دليل أسعار وتوقعات العقارات بسوهاج لعام 2026* (شرق النيل، سوهاج الجديدة، والكوثر)، لمساعدتك في اتخاذ قرار الشراء الأنسب قبل الزيادات السعرية.\n\n` +
        `💬 إذا كنت ما زلت تبحث عن شقة أو عقار، أخبرنا بمواصفاتك وسنرشح لك أفضل 3 خيارات متاحة كاش وتقسيط فوراً!`
      : `🌸 *Sohag Real Estate Market Outlook 2026 — 1Line*\n\n` +
        `Hello ${name},\n` +
        `We have released our updated 2026 property market report. If you are still seeking a property in Sohag, let us know your requirements!`;
  };

  const handleLaunchWhatsApp = (lead) => {
    if (inCooldown(lead, mountTime)) {
      triggerToast?.(
        isAr
          ? `اتبعتله رسالة من ${RETARGETING_COOLDOWN_DAYS - daysSinceRetargeted(lead, mountTime)} يوم كمان قبل ما نقدر نبعتله تاني، عشان محدش يتضايق من الرسايل المتكررة.`
          : `Messaged too recently — wait ${RETARGETING_COOLDOWN_DAYS - daysSinceRetargeted(lead, mountTime)} more day(s) before retargeting again.`,
        'error'
      );
      return;
    }
    const text = getWhatsAppMessage(lead);
    const cleanPhone = (lead.whatsapp || lead.phone || '').replace(/[^0-9]/g, '');
    if (cleanPhone) {
      openWhatsAppSafely(text, cleanPhone);
      
      // Logged, and the wait before the next campaign starts, once the person says it was sent. A campaign is not a
      // reply, so it does not stop a waiting client's clock
      if (onUpdateLead) {
        markWhatsAppOpened(lead, { what: isAr ? 'رسالة الحملة' : 'the campaign message', contact: false, stamp: 'lastRetargeted', logs: [`إرسال حملة إعادة استهداف (${activeSegment}) عبر واتساب`] });
      }

      if (triggerToast) {
        triggerToast(isAr ? `تم فتح واتساب وتجهيز الحملة لـ (${lead.name})` : `Campaign opened for ${lead.name}`, 'success');
      }
    }
  };

  const handleCopyText = async (lead) => {
    const text = getWhatsAppMessage(lead);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(lead.id);
      triggerToast?.(isAr ? 'تم نسخ نص الرسالة المخصصة!' : 'Message copied!', 'success');
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      triggerToast?.(isAr ? 'تعذّر نسخ النص، حاول تاني' : 'Could not copy the message, try again', 'error');
    }
  };

  return (
    <div className="retargeting-hub-card animate-fadeIn">
      {/* Top Banner */}
      <div className="crm-modern-header-strip">
        <div className="crm-header-title-group">
          <h2 className="crm-header-main-title">
            <Zap size={22} style={{ color: 'var(--crm-accent-text)' }} />
            <span>{isAr ? 'مركز حملات إعادة الاستهداف والذكاء التسويقي' : 'Smart Lead Retargeting Engine'}</span>
          </h2>
          <div className="crm-header-subtitle">
            <span>
              {isAr ? 'تقسيم العملاء حسب القوة الشرائية وتنشيطهم بحملات WhatsApp ديناميكية بنقرة واحدة' : 'Segment leads by purchasing power & trigger 1-click personalized WhatsApp campaigns'}
            </span>
          </div>
        </div>

        {/* Target Property Switcher for Campaigns */}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', minWidth: 0, maxWidth: '100%' }}>
          <span style={{ fontSize: 'var(--crm-text-xs)', color: 'var(--crm-muted)', fontWeight: 600 }}>
            {isAr ? 'العقار المروج له:' : 'Promoted Property:'}
          </span>
          <select
            value={selectedPropertyId}
            onChange={(e) => setSelectedPropertyId(e.target.value)}
            className="crm-select-custom-pill"
          >
            {properties.map(p => (
              <option key={p.id} value={p.id}>
                {isAr ? p.title_ar : p.title_en} ({p.price?.toLocaleString('en-US')} ج.م)
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Segment Selector Tabs */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
        gap: '10px',
        marginBottom: '20px'
      }}>
        <button
          type="button"
          className={`btn ${activeSegment === 'vip_cash' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setActiveSegment('vip_cash')}
          style={{ padding: '12px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}
        >
          <strong>{isAr ? 'عملاء VIP كاش' : 'VIP Cash'}</strong>
          <small style={{ opacity: 0.8 }}>({segmentedLeads.vip_cash.length} {isAr ? 'عميل' : 'leads'})</small>
        </button>

        <button
          type="button"
          className={`btn ${activeSegment === 'installment' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setActiveSegment('installment')}
          style={{ padding: '12px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}
        >
          <strong>{isAr ? 'باحثو الأقساط' : 'Installments'}</strong>
          <small style={{ opacity: 0.8 }}>({segmentedLeads.installment.length} {isAr ? 'عميل' : 'leads'})</small>
        </button>

        <button
          type="button"
          className={`btn ${activeSegment === 'investors' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setActiveSegment('investors')}
          style={{ padding: '12px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}
        >
          <strong>{isAr ? 'المستثمرون' : 'Investors'}</strong>
          <small style={{ opacity: 0.8 }}>({segmentedLeads.investors.length} {isAr ? 'عميل' : 'leads'})</small>
        </button>

        <button
          type="button"
          className={`btn ${activeSegment === 'price_drop' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setActiveSegment('price_drop')}
          style={{ padding: '12px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}
        >
          <strong>{isAr ? 'تخفيض الأسعار' : 'Price Drops'}</strong>
          <small style={{ opacity: 0.8 }}>({segmentedLeads.price_drop.length} {isAr ? 'مهتم' : 'leads'})</small>
        </button>

        <button
          type="button"
          className={`btn ${activeSegment === 'dormant' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setActiveSegment('dormant')}
          style={{ padding: '12px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}
        >
          <strong>{isAr ? 'عملاء باردون خاملون' : 'Dormant (>30d)'}</strong>
          <small style={{ opacity: 0.8 }}>({segmentedLeads.dormant.length} {isAr ? 'عميل' : 'leads'})</small>
        </button>
      </div>

      {/* Segment Metrics Card */}
      <div style={{
        background: 'var(--crm-subtle)',
        border: '1px solid var(--crm-line)',
        borderRadius: 'var(--radius-md)',
        padding: '16px 20px',
        marginBottom: '20px',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '14px'
      }}>
        <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap' }}>
          <div>
            <span style={{ fontSize: 'var(--crm-text-xs)', color: 'var(--crm-muted)', display: 'block' }}>
              {isAr ? 'حجم القوة الشرائية في الشريحة:' : 'Total Segment Purchasing Power:'}
            </span>
            <strong style={{ fontSize: 'var(--crm-text-lg)', color: 'var(--crm-positive)' }}>
              {(segmentTotalVolume / 1000000).toFixed(1)} {isAr ? 'مليون جنيه مصري' : 'M EGP'}
            </strong>
          </div>

          <div>
            <span style={{ fontSize: 'var(--crm-text-xs)', color: 'var(--crm-muted)', display: 'block' }}>
              {isAr ? 'العملاء المؤهلون للحملة:' : 'Eligible Audience:'}
            </span>
            <strong style={{ fontSize: 'var(--crm-text-lg)', color: 'var(--crm-accent-text)' }}>
              {currentList.length} {isAr ? 'عميل مسجل' : 'Leads'}
            </strong>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span className="badge" style={{ background: 'var(--crm-positive-soft)', color: 'var(--crm-positive)', fontSize: 'var(--crm-text-sm)' }}>
            ✓ {isAr ? 'تم توليد قوالب واتساب المخصصة آلياً' : 'Automated WhatsApp copy active'}
          </span>
        </div>
      </div>

      {/* Leads Audience Table with 1-Click WhatsApp Dispatch */}
      <div className="admin-table-wrapper">
        <table className="admin-data-table">
          <thead>
            <tr>
              <th>{isAr ? 'اسم العميل' : 'Client'}</th>
              <th>{isAr ? 'الهاتف' : 'Phone'}</th>
              <th>{isAr ? 'الميزانية والمنطقة' : 'Budget & Area'}</th>
              <th>{isAr ? 'آخر نشاط' : 'Last Activity'}</th>
              <th>{isAr ? 'معاينة الرسالة وإرسال الحملة' : 'Preview & WhatsApp Action'}</th>
            </tr>
          </thead>
          <tbody>
            {currentList.length === 0 ? (
              <tr>
                <td colSpan="5" style={{ textAlign: 'center', padding: '40px', color: 'var(--crm-muted)' }}>
                  <Users size={32} style={{ marginBottom: '8px', opacity: 0.5 }} />
                  <p>{isAr ? 'لا يوجد عملاء يطابقون هذه الشريحة حالياً' : 'No leads found in this segment'}</p>
                </td>
              </tr>
            ) : (
              currentList.map((lead) => {
                const cooldownDaysLeft = inCooldown(lead, mountTime) ? RETARGETING_COOLDOWN_DAYS - daysSinceRetargeted(lead, mountTime) : 0;
                return (
                  <tr key={lead.id}>
                    <td>
                      <strong>{lead.name}</strong>
                      {/* "%": lead quality, not a price discount — spelled out so it doesn't read as one next to «تخفيض الأسعار» */}
                      <LeadScorePill lead={lead} isAr={isAr} suffix={isAr ? ' جودة' : ' score'} style={{ marginInlineStart: '6px', fontSize: 'var(--crm-text-xs)' }} />
                    </td>
                    <td style={{ direction: 'ltr', textAlign: isAr ? 'right' : 'left' }}>
                      {lead.phone}
                    </td>
                    <td>
                      <span style={{ fontSize: 'var(--crm-text-sm)', color: 'var(--crm-positive)', fontWeight: 'bold', display: 'block' }}>
                        {lead.details?.budget ? parseInt(lead.details.budget).toLocaleString('en-US') + ' ج.م' : 'مرنة'}
                      </span>
                      <span style={{ fontSize: 'var(--crm-text-xs)', color: 'var(--crm-muted)' }}>
                        {lead.details?.area || 'سوهاج'}
                      </span>
                    </td>
                    <td style={{ fontSize: 'var(--crm-text-xs)', color: cooldownDaysLeft > 0 ? 'var(--crm-warn)' : 'var(--crm-muted)' }}>
                      {lead.lastRetargeted
                        ? (isAr ? `أرسلت حملة في ${new Date(lead.lastRetargeted).toLocaleDateString('ar-EG-u-nu-latn')}` : `Retargeted on ${new Date(lead.lastRetargeted).toLocaleDateString('en-GB')}`)
                        : (isAr ? 'لم يُرسل له سابقاً' : 'Not retargeted yet')}
                      {cooldownDaysLeft > 0 && (
                        <><br />{isAr ? `استنى ${cooldownDaysLeft} يوم قبل ما تبعتله تاني` : `Wait ${cooldownDaysLeft}d before retargeting`}</>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                        {/* 1-Click WhatsApp Launch */}
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => handleLaunchWhatsApp(lead)}
                          disabled={cooldownDaysLeft > 0}
                          title={cooldownDaysLeft > 0 ? (isAr ? `اتبعتله رسالة مؤخراً — استنى ${cooldownDaysLeft} يوم` : `Messaged recently — wait ${cooldownDaysLeft}d`) : undefined}
                          style={{
                            background: cooldownDaysLeft > 0 ? 'var(--crm-line)' : 'linear-gradient(135deg, var(--crm-positive-solid) 0%, var(--crm-positive-solid) 100%)',
                            border: 'none',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '6px 12px',
                            fontSize: 'var(--crm-text-xs)',
                            boxShadow: cooldownDaysLeft > 0 ? 'none' : '0 2px 8px rgba(16, 185, 129, 0.3)',
                            cursor: cooldownDaysLeft > 0 ? 'not-allowed' : 'pointer',
                            opacity: cooldownDaysLeft > 0 ? 0.6 : 1
                          }}
                        >
                          <Send size={13} />
                          {/* Collapses to icon-only under the sticky actions column on mobile (crm-density.css) —
                              the label's full text doesn't fit next to the name column at phone widths. */}
                          <span className="retargeting-send-label">{cooldownDaysLeft > 0 ? (isAr ? `استنى ${cooldownDaysLeft} يوم` : `Wait ${cooldownDaysLeft}d`) : (isAr ? 'إرسال واتساب فوري' : 'Launch WhatsApp')}</span>
                        </button>

                        {/* Copy Script */}
                        <button
                          type="button"
                          className="btn btn-sm btn-outline"
                          onClick={() => handleCopyText(lead)}
                          style={{ padding: '6px 8px', fontSize: 'var(--crm-text-xs)' }}
                          title={isAr ? 'نسخ نص الرسالة' : 'Copy Message'}
                        >
                          {copiedId === lead.id ? <Check size={13} className="text-success" /> : <Copy size={13} />}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
