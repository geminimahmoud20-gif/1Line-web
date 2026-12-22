import { useState, useMemo } from 'react';
import { Sparkles, Send, Car, EyeOff, CheckCircle2, Search, ChevronDown, ChevronUp, Banknote, RotateCcw } from 'lucide-react';
import SiteVisitModal from './SiteVisitModal';
import { normalizeAreaKey, getAreas } from '../../utils/areasData';
import { matchBuyersToProperties, formatWhatsAppPhone, generateWhatsAppMessage, MATCH_THRESHOLD } from '../../utils/matchingEngine';
import { formatPhoneNumber } from '../../utils/crmNoteSanitizer';
import { countPhrase } from '../../utils/arabicCount';
import './smart-matching.css';
import { outcomeEntry, outcomePatchFor } from '../../utils/stageGate';
import PhoneText from './PhoneText';
import { shortMoney } from '../../utils/pipelineCards';
import { BUYER_COMMISSION_PCT } from '../../utils/commissionRates';

const DISMISS_KEY = 'crm_match_dismissed';
const IDEAL = 85;
const INITIAL_UNITS = 3;
const SENT_MARK = 'إرسال ترشيح مطابق عبر واتساب للعقار [';

const readDismissed = () => { try { return JSON.parse(localStorage.getItem(DISMISS_KEY) || '{}') || {}; } catch { return {}; } };

/** When this buyer was last sent this listing (from the lead's own history, so it holds on every device) */
const sentAt = (lead, propertyId) => {
  const mark = `${SENT_MARK}${propertyId}]`;
  const log = (lead?.activityLogs || []).find((x) => String(x.action || '').includes(mark));
  return log?.timestamp || '';
};

const initialsOf = (name) => {
  const clean = String(name || '').trim();
  if (!clean) return '؟';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return clean.slice(0, 2).toUpperCase();
};

/**
 * «المطابقات الذكية»: one card per buyer with the listings that fit them (utils/matchingEngine, the same
 * rules as the new-listing alerts: active buyers, the kind, area and budget, and their «رشح لي» answers).
 * Supports search, area/agent/send-status filtering, expandable unit lists, and expected commission.
 */
export default function SmartMatchingHub({ leads = [], properties = [], demands = [], onUpdateLead, onOpenLead, lang = 'ar', triggerToast }) {
  const isAr = lang === 'ar';
  const [minScore, setMinScore] = useState(MATCH_THRESHOLD);
  const [searchQuery, setSearchQuery] = useState('');
  const [sendFilter, setSendFilter] = useState('all'); // 'all' | 'unsent' | 'sent'
  const [areaFilter, setAreaFilter] = useState('all');
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [expandedBuyers, setExpandedBuyers] = useState({});
  const [visitFor, setVisitFor] = useState(null);
  const [dismissed, setDismissed] = useState(readDismissed);

  const areaName = useMemo(() => {
    const areas = getAreas();
    return (key) => {
      const a = areas.find((x) => x.id === normalizeAreaKey(key));
      return a ? (isAr ? a.name_ar : (a.name_en || a.name_ar)) : (isAr ? 'سوهاج' : 'Sohag');
    };
  }, [isAr]);

  const rawRows = useMemo(() => matchBuyersToProperties(leads, properties, { minScore, perBuyer: 12, demands })
    .map((r) => ({ ...r, items: r.items.filter((i) => !dismissed[`${r.key}|${i.property.id}`]) }))
    .filter((r) => r.items.length > 0), [leads, properties, demands, minScore, dismissed]);

  // Available filter options derived from matched results
  const { ownerOptions, areaOptions } = useMemo(() => {
    const owners = new Set();
    const areas = new Set();
    for (const r of rawRows) {
      const owner = r.lead?.ownerName || r.lead?.claimedBy;
      if (owner) owners.add(owner);
      for (const it of r.items) {
        const ak = normalizeAreaKey(it.property.areaKey || it.property.area);
        if (ak) areas.add(ak);
      }
    }
    return {
      ownerOptions: [...owners].sort((a, b) => a.localeCompare(b, 'ar')),
      areaOptions: [...areas]
    };
  }, [rawRows]);

  const rows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rawRows.map((r) => {
      if (q) {
        const nameMatch = String(r.name || '').toLowerCase().includes(q);
        const phoneMatch = String(r.phone || '').includes(q);
        if (!nameMatch && !phoneMatch) return null;
      }
      if (ownerFilter !== 'all') {
        const owner = r.lead?.ownerName || r.lead?.claimedBy || '';
        if (ownerFilter === 'unassigned' ? owner : owner !== ownerFilter) return null;
      }
      let items = r.items;
      if (areaFilter !== 'all') {
        items = items.filter((it) => normalizeAreaKey(it.property.areaKey || it.property.area) === areaFilter);
      }
      if (sendFilter !== 'all') {
        items = items.filter((it) => {
          const wasSent = Boolean(r.lead && sentAt(r.lead, it.property.id));
          return sendFilter === 'sent' ? wasSent : !wasSent;
        });
      }
      if (items.length === 0) return null;
      return { ...r, items };
    }).filter(Boolean);
  }, [rawRows, searchQuery, ownerFilter, areaFilter, sendFilter]);

  const stats = useMemo(() => {
    let unsent = 0;
    let sent = 0;
    for (const r of rows) {
      for (const it of r.items) {
        if (r.lead && sentAt(r.lead, it.property.id)) sent += 1;
        else unsent += 1;
      }
    }
    return { buyers: rows.length, unsent, sent };
  }, [rows]);

  const hasFilters = Boolean(searchQuery.trim() || sendFilter !== 'all' || areaFilter !== 'all' || ownerFilter !== 'all');
  const clearFilters = () => {
    setSearchQuery('');
    setSendFilter('all');
    setAreaFilter('all');
    setOwnerFilter('all');
  };

  const toggleExpand = (key) => setExpandedBuyers((prev) => ({ ...prev, [key]: !prev[key] }));

  const dismiss = (row, property) => {
    if (row.lead && onUpdateLead) {
      const list = [...new Set([...(row.lead.details?.matchDismissed || []), property.id])].slice(-50);
      onUpdateLead(row.lead.id, { details: { ...(row.lead.details || {}), matchDismissed: list } }, row.lead.version);
      return;
    }
    const next = { ...dismissed, [`${row.key}|${property.id}`]: true };
    setDismissed(next);
    try { localStorage.setItem(DISMISS_KEY, JSON.stringify(next)); } catch { /* private mode: this visit only */ }
  };

  const send = (row, item) => {
    const lead = row.lead;
    const { property } = item;
    const digits = String(row.phone || '').replace(/[^0-9*]/g, '');
    if (!digits || digits.includes('*') || digits.length < 8) {
      triggerToast?.(isAr ? 'رقم العميل غير متوفر أو محجوب لصلاحيات حسابك' : 'The phone is unavailable or masked for your role', 'error');
      return;
    }
    const text = generateWhatsAppMessage('new_unit', { name: row.name, id: lead?.id }, property);
    window.open(`https://wa.me/${formatWhatsAppPhone(digits)}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    if (lead && onUpdateLead) {
      const nowIso = new Date().toISOString();
      const title = isAr ? property.title_ar : property.title_en;
      onUpdateLead(lead.id, {
        lastContactedAt: nowIso,
        activityLogs: [{ timestamp: nowIso, action: `${SENT_MARK}${property.id}] — ${title} (${item.score}% توافق)` }, ...(lead.activityLogs || [])]
      });
    }
    triggerToast?.(isAr ? 'اتفتح واتساب واتسجّل الإرسال في سجل العميل' : 'WhatsApp opened and logged in the client history', 'success');
  };

  const when = (iso) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short' });
  };

  return (
    <div className="smh">
      <header className="smh__head">
        <div>
          <h2 className="smh__title"><Sparkles size={20} aria-hidden="true" />{isAr ? 'المطابقات الذكية' : 'Smart matches'}</h2>
          <p className="smh__sub">
            {isAr
              ? `${countPhrase('buyer', stats.buyers, true)} · ${stats.unsent} فرصة جاهزة للإرسال${stats.sent > 0 ? ` · ${stats.sent} تم إرسالها` : ''}`
              : `${stats.buyers} buyers · ${stats.unsent} ready to send${stats.sent > 0 ? ` · ${stats.sent} sent` : ''}`}
          </p>
        </div>
        <div className="smh__tabs" role="group" aria-label={isAr ? 'قوة المطابقة' : 'Match strength'}>
          <button type="button" className={minScore === IDEAL ? 'is-on' : ''} aria-pressed={minScore === IDEAL} onClick={() => setMinScore(IDEAL)}>{isAr ? 'مثالية +85' : 'Best 85+'}</button>
          <button type="button" className={minScore === MATCH_THRESHOLD ? 'is-on' : ''} aria-pressed={minScore === MATCH_THRESHOLD} onClick={() => setMinScore(MATCH_THRESHOLD)}>{isAr ? 'كل الفرص +70' : 'All 70+'}</button>
        </div>
      </header>

      {/* Search & Filter Command Bar */}
      <div className="smh__toolbar">
        <label className="smh__search">
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={isAr ? 'بحث بالاسم أو التليفون...' : 'Search name or phone...'}
            aria-label={isAr ? 'بحث في المطابقات' : 'Search matches'}
          />
        </label>

        <div className="smh__filters">
          <select
            className="ui-select smh__select"
            aria-label={isAr ? 'حالة الإرسال' : 'Send status'}
            value={sendFilter}
            onChange={(e) => setSendFilter(e.target.value)}
          >
            <option value="all">{isAr ? 'كل الفرص' : 'All opportunities'}</option>
            <option value="unsent">{isAr ? 'لم يُرسل بعد' : 'Not sent yet'}</option>
            <option value="sent">{isAr ? 'تم الإرسال' : 'Already sent'}</option>
          </select>

          {areaOptions.length > 0 && (
            <select
              className="ui-select smh__select"
              aria-label={isAr ? 'المنطقة' : 'Area'}
              value={areaFilter}
              onChange={(e) => setAreaFilter(e.target.value)}
            >
              <option value="all">{isAr ? 'كل المناطق' : 'All areas'}</option>
              {areaOptions.map((ak) => (
                <option key={ak} value={ak}>{areaName(ak)}</option>
              ))}
            </select>
          )}

          {ownerOptions.length > 0 && (
            <select
              className="ui-select smh__select"
              aria-label={isAr ? 'المسؤول' : 'Agent'}
              value={ownerFilter}
              onChange={(e) => setOwnerFilter(e.target.value)}
            >
              <option value="all">{isAr ? 'كل المسؤولين' : 'All agents'}</option>
              <option value="unassigned">{isAr ? 'بدون مسؤول' : 'Unassigned'}</option>
              {ownerOptions.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          )}

          {hasFilters && (
            <button type="button" className="ui-btn ui-btn--ghost ui-btn--sm" onClick={clearFilters}>
              <RotateCcw size={13} aria-hidden="true" />
              <span>{isAr ? 'مسح' : 'Reset'}</span>
            </button>
          )}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="smh__empty">
          <Sparkles size={32} aria-hidden="true" />
          <h3>{hasFilters ? (isAr ? 'لا توجد نتائج تطابق الفلتر الحالي' : 'No matches for current filters') : (isAr ? 'مفيش ترشيحات بالنسبة دي دلوقتي' : 'No matches at this strength')}</h3>
          <p>{hasFilters ? (isAr ? 'جرّب مسح الفلاتر أو تغيير كلمة البحث.' : 'Try clearing filters or changing your search.') : (isAr ? 'العقار المباع أو المخفي أو من غير سعر مش بيتعرض، ولا العميل اللي قفل أو خسر. أضف عقارات أو نزّل النسبة.' : 'Add listings or lower the strength.')}</p>
        </div>
      ) : (
        <ul className="smh__list">
          {rows.map((row) => {
            const isExpanded = Boolean(expandedBuyers[row.key]);
            const visibleItems = isExpanded ? row.items : row.items.slice(0, INITIAL_UNITS);
            const extraCount = row.items.length - visibleItems.length;
            const pct = row.lead?.commissionPct > 0 && row.lead?.commissionPct <= 20 ? row.lead.commissionPct : BUYER_COMMISSION_PCT;

            return (
              <li key={row.key} className="smh__buyer">
                <div className="smh__buyer-head">
                  <div className="smh__buyer-id">
                    <span className="smh__avatar" aria-hidden="true">{initialsOf(row.name)}</span>
                    <div className="smh__who">
                      <button type="button" className="smh__name" onClick={() => row.lead && onOpenLead?.(row.lead)} disabled={!row.lead}>{row.name}</button>
                      <PhoneText leadId={row.lead?.id} value={formatPhoneNumber(row.phone)} surface="matching" isAr={isAr} className="smh__phone" />
                    </div>
                  </div>
                  <div className="smh__buyer-meta">
                    <span className="smh__budget">
                      {row.budget ? `${shortMoney(row.budget, isAr)} ${isAr ? 'ج.م' : 'EGP'}` : (isAr ? 'بدون ميزانية' : 'No budget')}
                    </span>
                    {row.missing?.length > 0 && (
                      <button type="button" className="smh__missing" onClick={() => row.lead && onOpenLead?.(row.lead)} title={isAr ? 'افتح ملف العميل وكمّل طلبه' : 'Open the client to complete the request'}>
                        {isAr ? `ناقص ${row.missing.length}` : `Missing ${row.missing.length}`}
                      </button>
                    )}
                  </div>
                </div>

                <ul className="smh__units">
                  {visibleItems.map((item) => {
                    const { property } = item;
                    const sent = row.lead ? sentAt(row.lead, property.id) : '';
                    const price = Number(property.price || 0);
                    const estComm = price > 0 ? Math.round(price * (pct / 100)) : 0;

                    return (
                      <li key={property.id} className="smh__unit">
                        <div className="smh__unit-top">
                          <strong className="smh__unit-title">{isAr ? property.title_ar : property.title_en}</strong>
                          <span className={`smh__score ${item.score >= IDEAL ? 'is-ideal' : ''}`}>{item.score}%</span>
                        </div>
                        <div className="smh__unit-info">
                          <p className="smh__unit-meta">
                            {[property.size ? `${property.size} م²` : '', areaName(property.areaKey || property.area), price > 0 ? `${shortMoney(price, isAr)} ج.م` : ''].filter(Boolean).join(' · ')}
                          </p>
                          {estComm > 0 && (
                            <span className="smh__comm" title={isAr ? `عمولة متوقعة (${pct}%): ${estComm.toLocaleString('en-US')} ج.م` : `Expected commission (${pct}%): ${estComm.toLocaleString('en-US')} EGP`}>
                              <Banknote size={11} aria-hidden="true" />
                              <span>{isAr ? 'عمولة:' : 'Comm:'} {shortMoney(estComm, isAr)}</span>
                            </span>
                          )}
                        </div>
                        {item.reasons?.length > 0 && <p className="smh__reasons">{item.reasons.slice(0, 3).join(' · ')}</p>}
                        <div className="smh__actions">
                          <button type="button" className="ui-btn ui-btn--primary ui-btn--sm" onClick={() => send(row, item)}>
                            <Send size={14} aria-hidden="true" />{sent ? (isAr ? 'ابعت تاني' : 'Send again') : (isAr ? 'ابعت واتساب' : 'Send')}
                          </button>
                          {row.lead && (
                            <button type="button" className="ui-btn ui-btn--secondary ui-btn--sm" onClick={() => setVisitFor({ ...row.lead, details: { ...row.lead.details, targetPropertyId: property.id } })}>
                              <Car size={14} aria-hidden="true" />{isAr ? 'احجز معاينة' : 'Book a viewing'}
                            </button>
                          )}
                          <button type="button" className="ui-btn ui-btn--ghost ui-btn--sm" onClick={() => dismiss(row, property)} title={isAr ? 'مش مناسب للعميل ده' : 'Not for this buyer'}>
                            <EyeOff size={14} aria-hidden="true" />{isAr ? 'مش مناسب' : 'Skip'}
                          </button>
                          {sent && <span className="smh__sent"><CheckCircle2 size={13} aria-hidden="true" />{isAr ? `اتبعت ${when(sent)}` : `Sent ${when(sent)}`}</span>}
                        </div>
                      </li>
                    );
                  })}
                </ul>
                {(extraCount > 0 || (isExpanded && row.items.length > INITIAL_UNITS)) && (
                  <button type="button" className="smh__expand" onClick={() => toggleExpand(row.key)}>
                    {isExpanded ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
                    <span>
                      {isExpanded
                        ? (isAr ? 'عرض أقل' : 'Show less')
                        : (isAr ? `عرض ${extraCount} عقار آخر` : `Show ${extraCount} more`)}
                    </span>
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <SiteVisitModal
        isOpen={Boolean(visitFor)}
        onClose={() => setVisitFor(null)}
        lead={visitFor}
        properties={properties}
        lang={lang}
        triggerToast={triggerToast}
        onScheduleVisit={(leadId, visitDetails) => {
          const target = leads.find((l) => l.id === leadId);
          if (!target || !onUpdateLead) return;
          const nowIso = new Date().toISOString();
          const entry = outcomeEntry({ outcomeId: 'viewing_booked', note: `${visitDetails.visitDate} ${visitDetails.visitTime}`, date: nowIso });
          onUpdateLead(leadId, {
            siteVisit: visitDetails,
            followUp: `معاينة مجدولة يوم ${visitDetails.visitDate} الساعة ${visitDetails.visitTime}`,
            ...outcomePatchFor(target, entry),
            lastActivityAt: nowIso
          }, target.version);
          triggerToast?.(isAr ? 'تم حجز المعاينة وتحديث حالة العميل' : 'Viewing booked and client updated', 'success');
        }}
      />
    </div>
  );
}
