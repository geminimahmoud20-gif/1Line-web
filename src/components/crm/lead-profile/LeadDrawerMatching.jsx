// src/components/crm/lead-profile/LeadDrawerMatching.jsx
import { useMemo, useState } from 'react';
import { ExternalLink, Share2, CheckCircle2, Search, RotateCcw, Banknote } from 'lucide-react';
import { SITE_URL } from '../../../config/siteConfig';
import { rankAndNominateProperties, formatNominationWhatsAppPitch } from '../../../services/matchingEngineV2';
import { scoreForBuyer, MATCH_THRESHOLD } from '../../../utils/matchingEngine';
import { liveListings } from '../../../utils/marketStats';
import { Badge, Button } from '../../ui';
import LeadRequestEditor from './LeadRequestEditor';
import { trackedListingUrl } from '../../../utils/linkTracking';
import { firstContactPatch } from '../../../utils/crmLeadViews';
import { shortMoney } from '../../../utils/pipelineCards';
import { BUYER_COMMISSION_PCT } from '../../../utils/commissionRates';
import { requestOf, requestAreaText, notAskedYet } from '../../../utils/buyerRequest';
import { kindOf } from '../../../utils/buyerMatch';
import { explainGap } from '../../../utils/matchGap';
import { searchState } from '../../../utils/searchRequest';
import SearchRequestBlock from './SearchRequestBlock';

const TIER_TONES = ['info', 'success', 'neutral'];
const TIERS_EN = ['Closest', 'Second pick', 'Third pick'];

const SENT_MARK = 'إرسال ترشيح مطابق عبر واتساب للعقار [';

export default function LeadDrawerMatching({
  areas = [],
  egWhatsapp,
  isAr,
  lead,
  matchingResult: givenResult,
  properties = [],
  canEdit = true,
  onUpdateLead,
  triggerToast
}) {
  const L = (ar, en) => (isAr ? ar : en);
  const [showDismissed, setShowDismissed] = useState(false);

  // The drawer passes the ranking it already computed for the tab count
  const computed = useMemo(
    () => (givenResult ? null : rankAndNominateProperties(lead, liveListings(properties), { scorer: (p, buyer) => scoreForBuyer(p, buyer, areas), minScore: MATCH_THRESHOLD })),
    [givenResult, lead, properties, areas]
  );
  const { matches = [], nominationPack = [], canAssemble3TierPack} = givenResult || computed;

  const propertiesMap = useMemo(() => {
    const map = {};
    properties.forEach(p => { map[p.id] = p; });
    return map;
  }, [properties]);

  const activityLogs = lead?.activityLogs;
  const sentMap = useMemo(() => {
    const map = new Map();
    for (const log of (activityLogs || [])) {
      const action = String(log.action || '');
      const idx = action.indexOf(SENT_MARK);
      if (idx === -1) continue;
      const start = idx + SENT_MARK.length;
      const end = action.indexOf(']', start);
      if (end > start) {
        const propId = action.slice(start, end);
        if (!map.has(propId)) map.set(propId, log.timestamp || '');
      }
    }
    return map;
  }, [activityLogs]);

  const formatSentDate = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short' });
  };

  const logSentListings = (items = []) => {
    if (!onUpdateLead || !lead || !items.length) return;
    const nowIso = new Date().toISOString();
    const newLogs = items.map(({ property, score }) => {
      const title = property?.title_ar || property?.title_en || property?.id;
      return { timestamp: nowIso, action: `${SENT_MARK}${property.id}] — ${title} (${score}% توافق)` };
    });
    const contactPatch = firstContactPatch(lead) || {};
    onUpdateLead(lead.id, {
      ...contactPatch,
      lastContactedAt: nowIso,
      lastActivityAt: nowIso,
      activityLogs: [...newLogs, ...(lead.activityLogs || [])].slice(0, 100)
    }, lead.version);
  };

  const handleSendFullPack = () => {
    if (!canAssemble3TierPack || !egWhatsapp) return;
    const pitchText = formatNominationWhatsAppPitch(lead, nominationPack, propertiesMap, (id) => trackedListingUrl(SITE_URL, id, lead.id));
    window.open(`https://wa.me/${egWhatsapp}?text=${encodeURIComponent(pitchText)}`, '_blank', 'noopener,noreferrer');
    const packItems = nominationPack
      .map((n) => ({ property: propertiesMap[n.propertyId], score: n.matchScore }))
      .filter((x) => x.property);
    logSentListings(packItems);
    triggerToast?.(L('اتفتح واتساب واتسجّلت الترشيحات التلاتة في سجل العميل', 'WhatsApp opened and 3 picks logged'), 'success');
  };

  const handleSendSingleListing = (property, score, shareMsg) => {
    if (!egWhatsapp) return;
    window.open(`https://wa.me/${egWhatsapp}?text=${shareMsg}`, '_blank', 'noopener,noreferrer');
    logSentListings([{ property, score }]);
    triggerToast?.(L('اتفتح واتساب واتسجّل الإرسال في سجل العميل', 'WhatsApp opened and logged in client history'), 'success');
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
    logSentListings(top);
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

  const hasApprovedNominations = (lead.nominations?.length || 0) >= 3;
  const request = useMemo(() => requestOf(lead, areas), [lead, areas]);
  const parsedReq = request.answers;
  const budgetText = () => {
    if (parsedReq.payment === 'installments') {
      const parts = [
        parsedReq.down ? `${L('مقدم', 'Down')} ${shortMoney(parsedReq.down, isAr)}` : '',
        parsedReq.monthly ? `${L('قسط', 'Monthly')} ${shortMoney(parsedReq.monthly, isAr)}` : ''
      ].filter(Boolean);
      if (parts.length) return parts.join(' · ');
    }
    const cash = parsedReq.budget || lead.budget || lead.details?.budget || lead.propertyPrice;
    return cash ? shortMoney(cash, isAr) : '';
  };
  const budget = budgetText();
  const dismissedIds = lead.details?.matchDismissed || [];
  const few = matches.length < 3;
  const gap = useMemo(
    () => (few ? explainGap({ request, listings: liveListings(properties), areas, skip: matches.map((m) => m.property.id), dismissed: lead.details?.matchDismissed || [] }) : null),
    [few, request, properties, areas, matches, lead]
  );
  const searchOpen = searchState(lead).open;
  const unasked = matches.length > 0 ? notAskedYet(parsedReq) : [];
  const pct = lead.commissionPct > 0 && lead.commissionPct <= 20 ? lead.commissionPct : BUYER_COMMISSION_PCT;

  // The advisor sets a listing aside for this client: it is never offered to him again (here, in the alerts, in the matching screen)
  const dismiss = (propertyId) => {
    if (!onUpdateLead) return;
    const list = [...new Set([...dismissedIds, propertyId])].slice(-50);
    onUpdateLead(lead.id, { details: { ...(lead.details || {}), matchDismissed: list } }, lead.version);
    triggerToast?.(L('مش هيترشّح للعميل ده تاني', 'Set aside for this client'), 'success');
  };

  const restoreDismissed = (propertyId) => {
    if (!onUpdateLead) return;
    const list = dismissedIds.filter((id) => id !== propertyId);
    onUpdateLead(lead.id, { details: { ...(lead.details || {}), matchDismissed: list } }, lead.version);
    triggerToast?.(L('تم استرجاع العقار للترشيحات', 'Listing restored to matches'), 'success');
  };

  return (
    <div className="crm-ld__stack">
      <LeadRequestEditor key={lead.id} lead={lead} areas={areas} isAr={isAr} onUpdateLead={onUpdateLead} triggerToast={triggerToast} />
      <p className="crm-ld__hint">
        {L(`بنقارن ${parsedReq.kind ? `«${kindOf(parsedReq.kind).ar}»` : 'كل الأنواع'}، المنطقة: ${requestAreaText(request, areas)}، الميزانية: ${budget || 'مش محددة'}.`,
          `Matching area: ${requestAreaText(request, areas, false)}, budget: ${budget || 'not set'}.`)}
        {unasked.length > 0 && ` ${L(`النسبة محسوبة على اللي نعرفه بس، اسأله كمان عن: ${unasked.join('، ')}.`, 'The percentage covers only what we know so far.')}`}
        {hasApprovedNominations && <>{' '}<Badge tone="success">{L('3 ترشيحات متسجّلة', '3 picks saved')}</Badge></>}
      </p>

      {canAssemble3TierPack && (
        <section className="crm-ld__block" aria-labelledby="crm-ld-pack">
          <h3 id="crm-ld-pack" className="crm-ld__h">{L('أحسن 3 ترشيحات', 'Top 3 picks')}</h3>
          <ol className="crm-ld__list">
            {nominationPack.map((nom, idx) => {
              const prop = propertiesMap[nom.propertyId] || {};
                            return (
                <li key={nom.propertyId} className="crm-ld__pick">
                  <Badge tone={TIER_TONES[idx]}>{isAr ? nom.title_ar : TIERS_EN[idx]}</Badge>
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

      {(few || searchOpen) && (
        <section className="crm-ld__block crm-ld__block--warn" aria-labelledby="crm-ld-search">
          <h3 id="crm-ld-search" className="crm-ld__h">
            <Search size={16} aria-hidden="true" />
            {!few ? L('طلب بحث', 'Search request')
              : !gap.loaded ? L('العقارات لسه ماتحمّلتش', 'Listings not loaded yet')
                : matches.length === 0 ? L('مفيش عقار مناسب دلوقتي', 'No matching listing now')
                  : L(matches.length === 1 ? 'لقينا عقار واحد بس' : 'لقينا عقارين بس', `Only ${matches.length} found`)}
          </h3>
          {few && !gap.loaded && <p className="crm-ld__hint">{L('استنى ثواني أو راجع الإنترنت، وبعدها هتظهر النتيجة.', 'Wait a moment or check the connection.')}</p>}
          {few && gap.reasons.length > 0 && (
            <>
              <p className="crm-ld__sub">{L('السبب', 'Why')}</p>
              <ul className="crm-ld__why">{gap.reasons.map((t) => <li key={t}>{t}</li>)}</ul>
            </>
          )}
          {few && gap.nearest.length > 0 && (
            <>
              <p className="crm-ld__sub">{L('أقرب عقارات لطلبه', 'Closest listings')}</p>
              <ul className="crm-ld__list">
                {gap.nearest.map(({ property: p, why }) => (
                  <li key={p.id}>
                    <a className="crm-ld__near" href={`/properties/${p.id}`} target="_blank" rel="noopener noreferrer">
                      <b>{p.title_ar || p.title_en}</b>
                      <strong className="crm-ld__price">{`${Number(p.price).toLocaleString('en-US')} ${L('ج.م', 'EGP')}`}</strong>
                      <small>{why}</small>
                    </a>
                  </li>
                ))}
              </ul>
            </>
          )}
          {few && matches.length > 0 && egWhatsapp && (
            <div className="crm-ld__row">
              <Button size="sm" icon={<Share2 size={16} aria-hidden="true" />} onClick={handleSendAvailableMatches}>
                {L(`ابعت المتاح (${matches.length}) واتساب`, `Send ${matches.length} on WhatsApp`)}
              </Button>
            </div>
          )}
          {(!few || gap.loaded) && <SearchRequestBlock key={lead.id} lead={lead} request={request} areas={areas} found={matches.length} canEdit={canEdit} isAr={isAr} onUpdateLead={onUpdateLead} triggerToast={triggerToast} />}
        </section>
      )}

      <div className="crm-ld__row">
        {matches.length > 0 && <h3 className="crm-ld__h">{L(`العقارات المناسبة (${matches.length})`, `Matching listings (${matches.length})`)}</h3>}
        {dismissedIds.length > 0 && onUpdateLead && (
          <Button variant="ghost" size="sm" icon={<RotateCcw size={13} aria-hidden="true" />} onClick={() => setShowDismissed((v) => !v)}>
            {showDismissed
              ? L('إخفاء المستبعدة', 'Hide dismissed')
              : L(`المستبعدة (${dismissedIds.length})`, `Dismissed (${dismissedIds.length})`)}
          </Button>
        )}
      </div>

      {showDismissed && dismissedIds.length > 0 && (
        <section className="crm-ld__block" aria-label={L('العقارات المستبعدة', 'Dismissed listings')}>
          <ul className="crm-ld__list">
            {dismissedIds.map((pid) => {
              const p = propertiesMap[pid];
              return (
                <li key={pid} className="crm-ld__pick">
                  <span className="crm-ld__pick-title">{p ? (p.title_ar || p.title_en) : pid}</span>
                  <Button variant="secondary" size="sm" icon={<RotateCcw size={13} aria-hidden="true" />} onClick={() => restoreDismissed(pid)}>
                    {L('استرجاع', 'Restore')}
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {matches.length > 0 && (
        <ul className="crm-ld__list">
          {matches.map(item => {
            const p = item.property;
            const sentIso = sentMap.get(p.id) || '';
            const sentDate = formatSentDate(sentIso);
            const price = Number(p.price || 0);
            const estComm = price > 0 ? Math.round(price * (pct / 100)) : 0;
            const shareMsg = encodeURIComponent(
              `أهلاً بك أستاذ ${lead.name}، بناءً على طلبك أرشح لك وحدة مميزة بمحفظة 1Line (${item.score}% تطابق):\n` +
              `${p.title_ar || p.title_en}\n` +
              `الموقع: ${p.locationName_ar || p.areaKey}\n` +
              `السعر: ${p.price?.toLocaleString('en-US')} ج.م\n` +
              `تفاصيل الوحدة: ${trackedListingUrl(SITE_URL, p.id, lead.id)}`
            );
            return (
              <li key={p.id} className={`crm-ld__match ${sentIso ? 'crm-ld__match--sent' : ''}`}>
                <img src={p.images?.[0] || '/og-image.jpg'} alt="" loading="lazy" />
                <div className="crm-ld__match-body">
                  <div className="crm-ld__match-top">
                    <div className="crm-ld__match-badges">
                      <Badge tone={item.score >= 85 ? 'success' : 'info'}>{L(`تطابق ${item.score}%`, `${item.score}% match`)}</Badge>
                      {estComm > 0 && (
                        <Badge tone="success">
                          <Banknote size={11} aria-hidden="true" /> {L(`عمولة ${shortMoney(estComm, isAr)}`, `Comm ${shortMoney(estComm, isAr)}`)}
                        </Badge>
                      )}
                      {sentIso && <Badge tone="success">{sentDate ? L(`اتبعت ${sentDate}`, `Sent ${sentDate}`) : L('اتبعت', 'Sent')}</Badge>}
                    </div>
                    <strong className="crm-ld__price">{price > 0 ? `${price.toLocaleString('en-US')} ${L('ج.م', 'EGP')}` : '—'}</strong>
                  </div>
                  <progress className={`crm-ld__progress ${item.score >= 85 ? 'is-ideal' : ''}`} value={item.score} max={100} aria-hidden="true" />
                  <span className="crm-ld__match-title">{p.title_ar || p.title_en}</span>
                  <span className="crm-ld__match-meta">
                    {[p.locationName_ar || p.areaKey, (p.size || p.area) && `${p.size || p.area} ${L('م²', 'm²')}`, ...item.reasons.slice(0, 2)].filter(Boolean).join(' · ')}
                  </span>
                  <div className="crm-ld__row">
                    {egWhatsapp && (
                      <Button variant="secondary" size="sm" icon={<Share2 size={15} aria-hidden="true" />} onClick={() => handleSendSingleListing(p, item.score, shareMsg)}>
                        {sentIso ? L('ابعته تاني', 'Send again') : L('ابعته واتساب', 'WhatsApp')}
                      </Button>
                    )}
                    <a href={`/properties/${p.id}`} target="_blank" rel="noopener noreferrer" className="ui-btn ui-btn--ghost ui-btn--sm">
                      <ExternalLink size={15} aria-hidden="true" />{L('صفحة العقار', 'Listing page')}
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
