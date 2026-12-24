// src/components/crm/lead-profile/LeadDrawerBuyers.jsx
// «مشترين مناسبين»: an owner's file lists the buyers (open buyer leads and buyer requests) whose
// area, kind of property and budget fit the unit the owner wants to sell, not units to buy.
import { useMemo, useState } from 'react';
import { Users, Share2, Banknote, RotateCcw } from 'lucide-react';
import { formatWhatsAppPhone } from '../../../utils/matchingEngine';
import { sellerUnitOf } from '../../../utils/leadPipeline';
import { firstContactPatch } from '../../../utils/crmLeadViews';
import { shortMoney } from '../../../utils/pipelineCards';
import { SELLER_COMMISSION_PCT } from '../../../utils/commissionRates';
import { Badge, Button, EmptyState } from '../../ui';

const money = (n) => Number(n || 0).toLocaleString('en-US');
const SENT_BUYER_MARK = 'إرسال عرض الوحدة عبر واتساب للمشتري [';

const sentAt = (lead, buyerId) => {
  const mark = `${SENT_BUYER_MARK}${buyerId}]`;
  const log = (lead?.activityLogs || []).find((x) => String(x.action || '').includes(mark));
  return log?.timestamp || '';
};

export default function LeadDrawerBuyers({ lead, buyers = [], areaName, propTypeName, isAr, onUpdateLead, triggerToast }) {
  const L = (ar, en) => (isAr ? ar : en);
  const [showDismissed, setShowDismissed] = useState(false);
  const unit = useMemo(() => sellerUnitOf(lead), [lead]);
  const dismissedIds = useMemo(() => lead?.details?.buyerDismissed || [], [lead]);
  const pct = lead?.commissionPct > 0 && lead?.commissionPct <= 20 ? lead.commissionPct : SELLER_COMMISSION_PCT;

  const visibleBuyers = useMemo(
    () => (showDismissed ? buyers : buyers.filter((b) => !dismissedIds.includes(String(b.id)))),
    [buyers, dismissedIds, showDismissed]
  );
  const hiddenCount = buyers.length - buyers.filter((b) => !dismissedIds.includes(String(b.id))).length;

  const when = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString(isAr ? 'ar-EG' : 'en-US', { month: 'short', day: 'numeric' });
  };

  const handleSendBuyer = (buyer, wa, msg) => {
    if (!wa) return;
    window.open(`https://wa.me/${wa}?text=${msg}`, '_blank', 'noopener,noreferrer');
    if (onUpdateLead && lead) {
      const nowIso = new Date().toISOString();
      const log = {
        timestamp: nowIso,
        action: `${SENT_BUYER_MARK}${buyer.id}] — ${buyer.name} (${buyer.score}% توافق)`
      };
      onUpdateLead(lead.id, {
        ...(firstContactPatch(lead) || {}),
        lastContactedAt: nowIso,
        lastActivityAt: nowIso,
        activityLogs: [log, ...(lead.activityLogs || [])].slice(0, 100)
      }, lead.version);
    }
    triggerToast?.(L('اتفتح واتساب واتسجّل التواصل في سجل العميل', 'WhatsApp opened and logged in history'), 'success');
  };

  const dismissBuyer = (buyerId) => {
    if (!onUpdateLead || !lead) return;
    const list = [...new Set([...dismissedIds, String(buyerId)])].slice(-50);
    onUpdateLead(lead.id, { details: { ...(lead.details || {}), buyerDismissed: list } }, lead.version);
    triggerToast?.(L('مش هيترشّح للوحدة دي تاني', 'Hidden for this listing'), 'success');
  };

  const restoreDismissed = () => {
    if (!onUpdateLead || !lead) return;
    onUpdateLead(lead.id, { details: { ...(lead.details || {}), buyerDismissed: [] } }, lead.version);
    setShowDismissed(false);
    triggerToast?.(L('رجعنا كل المشترين المستبعدين', 'Restored dismissed buyers'), 'success');
  };

  return (
    <div className="crm-ld__stack">
      <p className="crm-ld__hint">
        {L(`بندوّر على مشترين بيدوّروا على ${propTypeName} في ${areaName}${unit.price ? ` وميزانيتهم قريبة من ${money(unit.price)} ج.م` : ''}، من العملاء المفتوحين وطلبات الشراء.`,
          `Looking for open buyers and buyer requests who want a ${propTypeName} in ${areaName}${unit.price ? ` with a budget near ${money(unit.price)} EGP` : ''}.`)}
      </p>

      <div className="crm-ld__block-head">
        <h3 className="crm-ld__h">{L(`مشترين مناسبين (${visibleBuyers.length})`, `Matching buyers (${visibleBuyers.length})`)}</h3>
        {hiddenCount > 0 && (
          <div className="crm-ld__row">
            <Button variant="ghost" size="sm" onClick={() => setShowDismissed((v) => !v)}>
              {showDismissed
                ? L('إخفاء المستبعدين', 'Hide dismissed')
                : L(`المستبعدين (${hiddenCount})`, `Dismissed (${hiddenCount})`)}
            </Button>
            {showDismissed && onUpdateLead && (
              <Button variant="ghost" size="sm" icon={<RotateCcw size={13} aria-hidden="true" />} onClick={restoreDismissed}>
                {L('استرجاع الكل', 'Restore all')}
              </Button>
            )}
          </div>
        )}
      </div>

      {visibleBuyers.length === 0 ? (
        <EmptyState
          icon={<Users size={22} />}
          title={L('مفيش مشترين مناسبين دلوقتي', 'No matching buyers yet')}
          description={L('أول ما يدخل مشتري بيدوّر على عقار زي ده هيظهر هنا. سجّل السعر المطلوب عشان الترشيح يبقى أدق.', 'Buyers who fit this unit show up here. Set the asking price for a closer match.')}
        />
      ) : (
        <ul className="crm-ld__list">
          {visibleBuyers.map((b) => {
            const wa = formatWhatsAppPhone(b.whatsapp || b.phone);
            const sent = sentAt(lead, b.id);
            const baseValue = Number(unit.price || b.leadBudget || 0);
            const estComm = baseValue > 0 ? Math.round(baseValue * (pct / 100)) : 0;
            const msg = encodeURIComponent(
              `أهلاً أستاذ ${b.name}، معاك 1Line. عندنا ${propTypeName} في ${areaName}` +
              (unit.size ? ` مساحة ${unit.size} م²` : '') +
              (unit.price ? ` بسعر حوالي ${money(unit.price)} ج.م` : '') +
              '، قريب من اللي حضرتك بتدوّر عليه. تحب نرتّب معاينة؟'
            );
            return (
              <li key={`${b.source}-${b.id}`} className="crm-ld__match">
                <div className="crm-ld__match-body">
                  <div className="crm-ld__match-top">
                    <Badge tone={b.score >= 80 ? 'success' : 'info'}>{L(`تطابق ${b.score}%`, `${b.score}% match`)}</Badge>
                    <strong className="crm-ld__price">{b.leadBudget ? `${money(b.leadBudget)} ${L('ج.م', 'EGP')}` : L('الميزانية مش متسجّلة', 'No budget')}</strong>
                    {estComm > 0 && (
                      <Badge tone="neutral" title={L(`عمولة البائع المتوقعة (${pct}% بدون رسوم العقود)`, `Expected seller commission (${pct}% excl. fees)`)}>
                        <Banknote size={12} aria-hidden="true" /> {L(`عمولة: ${shortMoney(estComm, isAr)}`, `Comm: ${shortMoney(estComm, isAr)}`)}
                      </Badge>
                    )}
                  </div>
                  <span className="crm-ld__match-title">{b.name}</span>
                  <span className="crm-ld__match-meta">{b.source}</span>
                  <div className="crm-ld__row">
                    {wa && (
                      <Button variant="secondary" size="sm" icon={<Share2 size={15} aria-hidden="true" />} onClick={() => handleSendBuyer(b, wa, msg)}>
                        {sent ? L('ابعتله تاني', 'Send again') : L('كلّمه واتساب', 'WhatsApp')}
                      </Button>
                    )}
                    {onUpdateLead && !dismissedIds.includes(String(b.id)) && (
                      <Button variant="ghost" size="sm" onClick={() => dismissBuyer(b.id)}>
                        {L('مش مناسب', 'Not for him')}
                      </Button>
                    )}
                    {sent && <Badge tone="success">{L(`اتبعت ${when(sent)}`, `Sent ${when(sent)}`)}</Badge>}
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
