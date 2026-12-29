import { X, MapPin, AlertCircle, Home, Share2 } from 'lucide-react';
import { formatWhatsAppPhone } from '../../../utils/matchingEngine';
import { trackedListingUrl } from '../../../utils/linkTracking';
import { SITE_URL } from '../../../config/siteConfig';

export default function DemandMatchModal({
  canViewPhone,
  getMatchingProperties,
  isAr,
  matchModalDemand,
  setMatchModalDemand
}) {
  const matches = getMatchingProperties(matchModalDemand);

  return (
    <div className="track-modal-backdrop dmp-backdrop" onClick={() => setMatchModalDemand(null)}>
      <div
        className="track-modal-card dmp-modal dmp-modal--wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="demand-match-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className="modal-close-btn" onClick={() => setMatchModalDemand(null)} aria-label={isAr ? 'إغلاق' : 'Close'}>
          <X size={20} />
        </button>

        <div className="track-modal-header dmp-modal__head">
          <div className="track-icon-wrap dmp-modal__icon-ok">
            <Home size={22} />
          </div>
          <h3 id="demand-match-title">{isAr ? 'العقارات المتاحة المطابقة لطلب المشتري' : 'Matching Inventory Units'}</h3>
          <p>
            {isAr
              ? 'محرك المطابقة الذكي يبحث في محفظة العقارات الموثقة بسوهاج لاقتراح أنسب الوحدات للمشتري فوراً.'
              : 'Instant matching engine queries verified database for top matching units.'}
          </p>
        </div>

        {/* Demand Summary Pill */}
        <div className="dmp-summary-pill">
          <strong className="dmp-summary-pill__label">
            {isAr ? 'الطلب المستهدف للمطابقة:' : 'Target Demand:'} {matchModalDemand.clientName ? `(${matchModalDemand.clientName})` : ''}
          </strong>
          <p className="dmp-summary-pill__text">
            {isAr ? matchModalDemand.text_ar : matchModalDemand.text_en || matchModalDemand.text_ar}
          </p>
          <div className="dmp-summary-pill__meta">
            <span>{isAr ? (matchModalDemand.area_ar || matchModalDemand.area) : matchModalDemand.area}</span>
            <span>{(typeof matchModalDemand.budget === 'number' ? matchModalDemand.budget : parseInt(String(matchModalDemand.budget).replace(/,/g, ''), 10) || 0).toLocaleString('en-US')} {isAr ? 'ج.م' : 'EGP'}</span>
          </div>
        </div>

        {/* Matching Properties List */}
        {matches.length === 0 ? (
          <div className="dmp-match-empty">
            <AlertCircle size={32} />
            <h4>
              {isAr ? 'لم يتم العثور على وحدات مطابقة حالياً' : 'No exact matching units found'}
            </h4>
            <p>
              {isAr
                ? 'يمكنك مراجعة الأقسام الأخرى أو تسجيل عقار جديد من قسم إدارة العقارات.'
                : 'Consider expanding your price filter or listing a new property in the CMS.'}
            </p>
          </div>
        ) : (
          <div className="dmp-match-grid">
            {matches.map((p) => {
              const siteOrigin = SITE_URL;
              const formattedPrice = (Number(p.price) || 0).toLocaleString('en-US');
              const listingUrl = trackedListingUrl(siteOrigin, p.id, matchModalDemand.id);
              const shareText = `أهلاً بك أستاذ ${matchModalDemand.clientName || 'العميل'}، بخصوص طلبك العقاري في منصة 1Line: يسعدنا ترشيح هذا العقار المطابق لطلبك تماماً:\n"${p.title_ar || p.title}"\nالسعر: ${formattedPrice} ج.م في ${p.locationName_ar || p.areaKey}\nالمعاينة والتفاصيل: ${listingUrl}`;
              const cleanPhone = matchModalDemand.phone ? matchModalDemand.phone.replace(/[^0-9]/g, '') : '';

              return (
                <div key={p.id} className="dmp-match-card">
                  <div className="dmp-match-card__media">
                    <img
                      src={p.images?.[0] || '/no-photo.svg'}
                      alt={p.title_ar}
                    />
                    {p._matchScore > 0 && (
                      <span className="dmp-match-card__score">
                        {isAr ? `تطابق ${p._matchScore}%` : `${p._matchScore}%`}
                      </span>
                    )}
                    <span className="dmp-match-card__price">
                      {formattedPrice} ج.م
                    </span>
                  </div>

                  <div className="dmp-match-card__body">
                    <div>
                      <h4 className="dmp-match-card__title">
                        {isAr ? p.title_ar : p.title_en || p.title_ar}
                      </h4>
                      <small className="dmp-match-card__loc">
                        <MapPin size={11} className="text-gold" />
                        <span>{isAr ? (p.locationName_ar || p.areaKey) : (p.locationName_en || p.areaKey)}</span>
                      </small>
                      <div className="dmp-match-card__specs">
                        {p.size && <span>{p.size} م²</span>}
                        {p.bedrooms && <span>{p.bedrooms} غرف</span>}
                      </div>
                    </div>

                    {/* WhatsApp Pitch Share Button */}
                    {cleanPhone && canViewPhone ? (
                      <a
                        href={`https://wa.me/${formatWhatsAppPhone(cleanPhone)}?text=${encodeURIComponent(shareText)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-sm btn-primary dmp-match-card__wa"
                      >
                        <Share2 size={13} />
                        <span>{isAr ? 'إرسال العرض للعميل (واتساب)' : 'Send Deal via WhatsApp'}</span>
                      </a>
                    ) : (
                      <div className="dmp-match-card__no-phone">
                        {!canViewPhone ? (isAr ? 'الهاتف محجوب للمراقبين' : 'Phone hidden for viewers') : (isAr ? 'رقم العميل غير متاح للمراسلة' : 'No direct client phone recorded')}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="dmp-match-footer">
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => setMatchModalDemand(null)}
          >
            <span>{isAr ? 'إغلاق' : 'Close'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
