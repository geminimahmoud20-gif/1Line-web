// src/components/crm/lead-profile/LeadDrawerMatching.jsx
import { useMemo } from 'react';
import { Building, ExternalLink, Share2, CheckCircle2, Search } from 'lucide-react';
import { SITE_URL } from '../../../config/siteConfig';
import { rankAndNominateProperties, formatNominationWhatsAppPitch } from '../../../services/matchingEngineV2';
import { scoreForBuyer } from '../../../utils/matchingEngine';
import { liveListings } from '../../../utils/marketStats';
import { Badge, Button, EmptyState } from '../../ui';
import LeadRequestEditor from './LeadRequestEditor';
import { trackedListingUrl } from '../../../utils/linkTracking';

const TIERS = [
  { ar: 'الأقرب لطلبه', en: 'Closest', tone: 'info' },
  { ar: 'أحسن قيمة', en: 'Best value', tone: 'success' },
  { ar: 'خيار أعلى', en: 'Stretch', tone: 'warning' }
];

export default function LeadDrawerMatching({
  areaName,
  egWhatsapp,
  isAr,
  lead,
  matchingResult: givenResult,
  properties = [],
  onUpdateLead,
  triggerToast
}) {
  const L = (ar, en) => (isAr ? ar : en);
  // The drawer passes the ranking it already computed for the tab count
  const computed = useMemo(() => (givenResult ? null : rankAndNominateProperties(lead, liveListings(properties), { scorer: scoreForBuyer })), [givenResult, lead, properties]);
  const { matches = [], nominationPack = [], canAssemble3TierPack, needsSearchRequest, searchRequestDraft } = givenResult || computed;

  const propertiesMap = useMemo(() => {
    const map = {};
    properties.forEach(p => { map[p.id] = p; });
    return map;
  }, [properties]);

  const SENT_MARK = 'إرسال ترشيح مطابق عبر واتساب للعقار [';

  const logSentMatch = (items = []) => {
    if (!onUpdateLead || !lead || items.length === 0) return;
    const nowIso = new Date().toISOString();
    const newLogs = items.map(({ property: p, score }) => ({
      timestamp: nowIso,
      action: `${SENT_MARK}${p.id}] — ${p.title_ar || p.title_en} (${score}% توافق)`
    }));
    onUpdateLead(lead.id, {
      lastContactedAt: nowIso,
      lastActivityAt: nowIso,
      activityLogs: [...newLogs, ...(lead.activityLogs || [])].slice(0, 100)
    }, lead.version);
  };

  const handleSendFullPack = () => {
    if (!canAssemble3TierPack || !egWhatsapp) return;
    const pitchText = formatNominationWhatsAppPitch(lead, nominationPack, propertiesMap);
    window.open(`https://wa.me/${egWhatsapp}?text=${encodeURIComponent(pitchText)}`, '_blank', 'noopener,noreferrer');
    logSentMatch(nominationPack.map((n) => ({
      property: propertiesMap[n.propertyId] || { id: n.propertyId, title_ar: 'وحدة مرشحة' },
      score: n.score || 0
    })));
    triggerToast?.(L('اتفتح واتساب بالترشيحات التلاتة', 'WhatsApp opened with the 3 picks'), 'success');
  };

  const handleSendAvailableMatches = () => {
    if (!matches.length || !egWhatsapp) return;
    const top = matches.slice(0, 3);
    const lines = [
      `أهلاً بك أستاذ ${lead.name || 'العميل'}، بناءً على طلبك في 1Line رشّحنا لك:`,
      ...top.map((item, idx) => {
        const p = item.property;
        return `${idx + 1}. ${p.title_ar || p.title_en} (${p.price ? `${Number(p.price).toLocaleString('en-US')} ج.م` : ''}) — ${trackedListingUrl(SITE_URL, p.id, lead.id)}`;
      })
    ].join('\n');
    window.open(`https://wa.me/${egWhatsapp}?text=${encodeURIComponent(lines)}`, '_blank', 'noopener,noreferrer');
    logSentMatch(top);
    triggerToast?.(L('اتفتح واتساب بالترشيحات واتسجّل الإرسال', 'WhatsApp opened and logged'), 'success');
  };

  const handleApproveNominations = () => {
    if (!onUpdateLead || !canAssemble3TierPack) return;
    onUpdateLead(lead.id, {
      nominations: nominationPack,
      nominatedAt: new Date().toISOString(),
      lastActivityAt: new Date().toISOString()
    }, lead.version);
    triggerToast?.(L('الترشيحات اتسجّلت في ملف العميل', 'Picks saved to the client file'), 'success');
  };

  const handleOpenSearchRequest = () => {
    if (!onUpdateLead || !searchRequestDraft) return;
    onUpdateLead(lead.id, {
      hasOpenSearchRequest: true,
      searchRequest: searchRequestDraft,
      searchRequestOpenedAt: new Date().toISOString(),
      lastActivityAt: new Date().toISOString()
    }, lead.version);
    triggerToast?.(L('اتفتح طلب بحث، قدامكم 7 أيام', 'Search request opened (7 days)'), 'success');
  };

  const hasApprovedNominations = (lead.nominations?.length || 0) >= 3;
  const hasOpenSearchRequest = Boolean(lead.hasOpenSearchRequest || lead.searchRequest);
  const budget = lead.budget || lead.details?.budget || lead.propertyPrice;

  // The advisor sets a listing aside for this client: it is never offered to him again (here, in the alerts, in the matching screen)
  const dismiss = (propertyId) => {
    if (!onUpdateLead) return;
    const list = [...new Set([...(lead.details?.matchDismissed || []), propertyId])].slice(-50);
    onUpdateLead(lead.id, { details: { ...(lead.details || {}), matchDismissed: list } }, lead.version);
    triggerToast?.(L('مش هيترشّح للعميل ده تاني', 'Set aside for this client'), 'success');
  };

  return (
    <div className="crm-ld__stack">
      <LeadRequestEditor lead={lead} isAr={isAr} onUpdateLead={onUpdateLead} triggerToast={triggerToast} />
      <p className="crm-ld__hint">
        {L(`بنقارن الميزانية (${budget || 'مش محددة'}) والمنطقة (${areaName}) بالعقارات المتاحة، ومن غير اللي العميل رفضها قبل كده.`,
          `Matching budget (${budget || 'not set'}) and area (${areaName}) against available listings, skipping ones the client turned down.`)}
        {' '}
        {hasApprovedNominations
          ? <Badge tone="success">{L('3 ترشيحات متسجّلة', '3 picks saved')}</Badge>
          : hasOpenSearchRequest ? <Badge tone="info">{L('طلب بحث مفتوح', 'Search request open')}</Badge> : null}
      </p>

      {canAssemble3TierPack && (
        <section className="crm-ld__block" aria-labelledby="crm-ld-pack">
          <h3 id="crm-ld-pack" className="crm-ld__h">{L('أحسن 3 ترشيحات', 'Top 3 picks')}</h3>
          <ol className="crm-ld__list">
            {nominationPack.map((nom, idx) => {
              const prop = propertiesMap[nom.propertyId] || {};
              const tier = TIERS[idx] || TIERS[0];
              return (
                <li key={nom.propertyId} className="crm-ld__pick">
                  <Badge tone={tier.tone}>{isAr ? tier.ar : tier.en}</Badge>
                  <span className="crm-ld__pick-title">{prop.title_ar || prop.title_en || L('وحدة مختارة', 'Selected unit')}</span>
                  <strong className="crm-ld__price">{prop.price ? `${Number(prop.price).toLocaleString('en-US')} ${L('ج.م', 'EGP')}` : '—'}</strong>
                </li>
              );
            })}
          </ol>
          <div className="crm-ld__row">
            {egWhatsapp && (
              <Button size="sm" icon={<Share2 size={16} aria-hidden="true" />} onClick={handleSendFullPack}>
                {L('ابعتهم للعميل واتساب', 'Send on WhatsApp')}
              </Button>
            )}
            {onUpdateLead && (
              <Button variant="secondary" size="sm" icon={<CheckCircle2 size={16} aria-hidden="true" />} disabled={hasApprovedNominations} onClick={handleApproveNominations}>
                {hasApprovedNominations ? L('متسجّلين', 'Saved') : L('سجّلهم في الملف', 'Save to file')}
              </Button>
            )}
          </div>
        </section>
      )}

      {needsSearchRequest && (
        <section className="crm-ld__block crm-ld__block--warn" aria-labelledby="crm-ld-search">
          <h3 id="crm-ld-search" className="crm-ld__h"><Search size={16} aria-hidden="true" />{L('المتاح أقل من 3 عقارات', 'Fewer than 3 matches')}</h3>
          <p className="crm-ld__hint">
            {L(`لقينا ${matches.length} بس. افتح طلب بحث علشان الفريق يدوّر على عقارات تانية خلال 7 أيام.`,
              `Only ${matches.length} found. Open a search request so the team looks for more within 7 days.`)}
          </p>
          <div className="crm-ld__row">
            {matches.length > 0 && egWhatsapp && (
              <Button size="sm" icon={<Share2 size={16} aria-hidden="true" />} onClick={handleSendAvailableMatches}>
                {L(`ابعت المتاح (${matches.length}) واتساب`, `Send ${matches.length} on WhatsApp`)}
              </Button>
            )}
            {onUpdateLead && (
              <Button variant={matches.length > 0 ? 'secondary' : 'primary'} size="sm" disabled={hasOpenSearchRequest} onClick={handleOpenSearchRequest}>
                {hasOpenSearchRequest ? L('طلب البحث مفتوح', 'Search request open') : L('افتح طلب بحث', 'Open search request')}
              </Button>
            )}
          </div>
        </section>
      )}

      <h3 className="crm-ld__h">{L(`العقارات المناسبة (${matches.length})`, `Matching listings (${matches.length})`)}</h3>
      {matches.length === 0 ? (
        <EmptyState
          icon={<Building size={22} />}
          title={L('مفيش عقارات مناسبة دلوقتي', 'No matching listings yet')}
          description={L('افتح طلب بحث، وأول ما يتضاف عقار مناسب هيظهر هنا.', 'Open a search request; new matches show up here.')}
        />
      ) : (
        <ul className="crm-ld__list">
          {matches.map(item => {
            const p = item.property;
            const shareMsg = encodeURIComponent(
              `أهلاً بك أستاذ ${lead.name}، بناءً على طلبك أرشح لك وحدة مميزة بمحفظة 1Line (${item.score}% تطابق):\n` +
              `${p.title_ar || p.title_en}\n` +
              `الموقع: ${p.locationName_ar || p.areaKey}\n` +
              `السعر: ${p.price?.toLocaleString('en-US')} ج.م\n` +
              `تفاصيل الوحدة: ${trackedListingUrl(SITE_URL, p.id, lead.id)}`
            );
            return (
              <li key={p.id} className="crm-ld__match">
                <img src={p.images?.[0] || '/og-image.jpg'} alt="" loading="lazy" />
                <div className="crm-ld__match-body">
                  <div className="crm-ld__match-top">
                    <Badge tone={item.score >= 80 ? 'success' : 'info'}>{L(`تطابق ${item.score}%`, `${item.score}% match`)}</Badge>
                    <strong className="crm-ld__price">{p.price ? `${Number(p.price).toLocaleString('en-US')} ${L('ج.م', 'EGP')}` : '—'}</strong>
                  </div>
                  <span className="crm-ld__match-title">{p.title_ar || p.title_en}</span>
                  <span className="crm-ld__match-meta">
                    {[p.locationName_ar || p.areaKey, (p.size || p.area) && `${p.size || p.area} ${L('م²', 'm²')}`, ...item.reasons.slice(0, 2)].filter(Boolean).join(' · ')}
                  </span>
                  <div className="crm-ld__row">
                    {egWhatsapp && (
                      <a
                        href={`https://wa.me/${egWhatsapp}?text=${shareMsg}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="ui-btn ui-btn--secondary ui-btn--sm"
                        onClick={() => logSentMatch([item])}
                      >
                        <Share2 size={16} aria-hidden="true" />{L('ابعته واتساب', 'WhatsApp')}
                      </a>
                    )}
                    <a href={`/properties/${p.id}`} target="_blank" rel="noopener noreferrer" className="ui-btn ui-btn--ghost ui-btn--sm">
                      <ExternalLink size={16} aria-hidden="true" />{L('صفحة العقار', 'Listing page')}
                    </a>
                    {onUpdateLead && <Button variant="ghost" size="sm" onClick={() => dismiss(p.id)}>{L('مش مناسب', 'Not for him')}</Button>}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
