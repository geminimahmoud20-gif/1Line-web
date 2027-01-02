import {
  Calendar, Car, Clock, Edit3, Trash2, ChevronRight, ChevronLeft,
  AlertTriangle, FolderOpen, MoreHorizontal, Hourglass,
  CopyPlus, FileText, Flame, Phone, MessageSquare, Archive, Banknote
} from 'lucide-react';
import PhoneText from './PhoneText';
import { formatPhoneNumber } from '../../utils/crmNoteSanitizer';
import { clientRoleOf } from '../../utils/clientRole';
import { boardColumnOf, PROGRESS_STAGE_IDS } from '../../utils/dealStages';
import { isAccountLead } from '../../utils/crmLeadViews';
import { STALE_DAYS, shortMoney } from '../../utils/pipelineCards';
import { BIG_DEAL, signalText } from '../../utils/dealSignals';
import { leadCommission } from '../../utils/commission';

const PROGRESS_COUNT = PROGRESS_STAGE_IDS.length;

/** «23 نوفمبر»: the day first and the month by name, so it can't be read backwards */
const dayMonth = (value, isAr) => {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value || '') : d.toLocaleDateString(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short' });
};

export default function KanbanCard({
  lead,
  stage,
  stagesForLead,
  stageIndex,
  isAr,
  filterType,
  budget,
  propType,
  area,
  typeBadge,
  inStage,
  stalled,
  signal,
  isOverdue,
  isUrgent,
  isPropRejected,
  situation,
  sameNumber,
  ownerName,
  noOwner,
  isDragging,
  onDragStart,
  onDragEnd,
  onOpenLead,
  onOpenEditLead,
  onWhatsAppClick,
  isPhone,
  callHref,
  onCallClick,
  nextLabel,
  onMoveToNextStage,
  onMoveToPrevStage,
  onMoveToSpecificStage,
  onScheduleVisit,
  onInspectLead,
  onArchive,
  onAskDelete,
  onUpdateLead,
  onClassify,
  clientTypes,
  placeMenu
}) {
  const closeMenu = (e) => e.currentTarget.closest('details')?.removeAttribute('open');
  const leadName = lead.name?.trim() || (isAr ? 'عميل بدون اسم' : 'Unnamed lead');
  const rawSize = lead.details?.minSize || lead.details?.size || lead.size;
  const subtitleParts = [propType, area, rawSize ? `${rawSize}${isAr ? 'م²' : 'm²'}` : null].filter(Boolean);
  const comm = leadCommission(lead);

  // One concise status line: prioritize actionable signal, else last situation
  const pulse = signal && (!situation || signal.id !== 'new_overdue')
    ? {
        tone: signal.tone,
        text: signalText(signal, isAr),
        hint: `${signalText(signal, isAr)} — ${signal.next}`,
        isAlert: true
      }
    : situation
    ? {
        tone: situation.tone,
        text: situation.label,
        hint: situation.label,
        isAlert: false
      }
    : null;

  return (
    <article
      draggable
      onDragStart={(e) => onDragStart(e, lead.id)}
      onDragEnd={onDragEnd}
      onClick={(e) => {
        if (e.target.closest('button, a, details, summary, input, select')) return;
        if (onOpenLead) onOpenLead(lead);
        else onOpenEditLead?.(lead);
      }}
      data-stage={stage.id}
      className={`kb-card animate-fadeIn ${isDragging ? 'is-dragging' : ''} ${isOverdue ? 'is-overdue' : ''}${signal ? ` has-signal is-${signal.tone}` : ''}${isUrgent ? ' is-urgent' : ''}`}
      aria-label={`${leadName} — ${isAr ? stage.title_ar : stage.title_en}`}
    >
      {/* Top Row: Name/Subtitle on start, Menu on end */}
      <div className="kb-card-head">
        <div className="kb-card-identity">
          <button
            type="button"
            className="kb-name"
            onClick={() => (onOpenLead ? onOpenLead(lead) : onOpenEditLead?.(lead))}
            title={leadName}
          >
            {leadName}
          </button>
          <p className="kb-meta" title={subtitleParts.join(' · ')}>
            {subtitleParts.join(' · ')}
          </p>
        </div>

        <details className="kb-more" onToggle={placeMenu}>
          <summary className="kb-btn kb-btn--icon kb-card-menu-btn" aria-label={isAr ? 'إجراءات أخرى' : 'More actions'}>
            <MoreHorizontal size={15} aria-hidden="true" />
          </summary>
          <div className="kb-menu">
            <button type="button" onClick={(e) => { closeMenu(e); onInspectLead(lead); }}>
              <FileText size={14} aria-hidden="true" />
              <span>{lead.siteVisitReport ? (isAr ? 'عرض تقرير الفحص والتثمين 📋' : 'View Inspection Report') : (isAr ? 'استمارة الفحص الميداني والتثمين 📋' : 'Field Inspection & Valuation 📋')}</span>
            </button>
            {stageIndex >= 0 && stageIndex < PROGRESS_COUNT - 1 && (
              <button type="button" onClick={(e) => { closeMenu(e); onMoveToNextStage(lead); }}>
                {isAr ? <ChevronLeft size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                {isAr ? `انقل لـ«${stagesForLead[stageIndex + 1].title_ar}»` : `Move to ${stagesForLead[stageIndex + 1].title_en}`}
              </button>
            )}
            <div className="kb-menu-header">
              <span className="kb-menu-header-label">
                {isAr ? 'نقل مباشر إلى مرحلة:' : 'Direct Move to:'}
              </span>
              {stagesForLead
                .filter((s, idx) => s.id !== boardColumnOf(lead.status) && !(stageIndex >= 0 && stageIndex < PROGRESS_COUNT - 1 && idx === stageIndex + 1))
                .map((targetStage) => (
                <button
                  key={targetStage.id}
                  type="button"
                  onClick={(e) => {
                    closeMenu(e);
                    onMoveToSpecificStage(lead, targetStage.id);
                  }}
                >
                  <span className="kb-menu-dot" data-stage-id={targetStage.id} aria-hidden="true" />
                  <span>{isAr ? targetStage.title_ar : targetStage.title_en}</span>
                </button>
              ))}
            </div>

            <button type="button" onClick={(e) => { closeMenu(e); onScheduleVisit(lead); }}>
              <Car size={14} aria-hidden="true" />{isAr ? 'حجز موعد معاينة' : 'Schedule visit'}
            </button>
            {onOpenEditLead && (
              <button type="button" onClick={(e) => { closeMenu(e); onOpenEditLead(lead); }}>
                <Edit3 size={14} aria-hidden="true" />{isAr ? 'تعديل البيانات' : 'Edit'}
              </button>
            )}
            <button type="button" disabled={stageIndex <= 0 || stageIndex >= PROGRESS_COUNT} onClick={(e) => { closeMenu(e); onMoveToPrevStage(lead); }}>
              {isAr ? <ChevronRight size={14} aria-hidden="true" /> : <ChevronLeft size={14} aria-hidden="true" />}{isAr ? 'إرجاع للمرحلة السابقة' : 'Previous stage'}
            </button>
            {onUpdateLead && onArchive && (
              <button type="button" onClick={(e) => { closeMenu(e); onArchive(lead); }}>
                <Archive size={14} aria-hidden="true" />
                {isAr ? 'أرشفة (إخفاء، مش مسح)' : 'Archive (hide)'}
              </button>
            )}
            {onAskDelete && (
              <button type="button" className="is-danger" onClick={(e) => { closeMenu(e); onAskDelete(lead); }}>
                <Trash2 size={14} aria-hidden="true" />{isAr ? 'حذف العميل' : 'Delete'}
              </button>
            )}
          </div>
        </details>
      </div>

      {/* Value & Commission Strip: Budget + Expected Commission */}
      <div className="kb-card-value-strip">
        {budget > 0 ? (
          <span className="kb-price-tag" title={`${budget.toLocaleString('en-US')} ${isAr ? 'ج.م' : 'EGP'}`}>
            <bdi>{shortMoney(budget, isAr)}</bdi>
            <small>{isAr ? 'ج.م' : 'EGP'}</small>
          </span>
        ) : (
          <span className="kb-price-empty">{isAr ? 'بدون ميزانية' : 'No budget'}</span>
        )}
        {comm.commission > 0 && (
          <span
            className="kb-comm-pill"
            title={isAr
              ? `العمولة المتوقعة: ${comm.commission.toLocaleString('en-US')} ج.م (${comm.pct}% بدون رسوم العقود)`
              : `Expected commission: ${comm.commission.toLocaleString('en-US')} EGP (${comm.pct}% excl. contract fees)`}
          >
            <Banknote size={11} aria-hidden="true" />
            <span>{isAr ? 'عمولة:' : 'Comm:'} <bdi>{shortMoney(comm.commission, isAr)}</bdi> {isAr ? 'ج.م' : 'EGP'}</span>
          </span>
        )}
      </div>

      {/* Contact Row: Unbroken Phone + Follow-up/Visit Date */}
      <div className="kb-card-contact-line">
        <span className="kb-card-contact-item">
          <Phone size={12} className="kb-row-icon" aria-hidden="true" />
          <PhoneText leadId={lead.id} value={formatPhoneNumber(lead.whatsapp || lead.phone)} surface="kanban" isAr={isAr} className="kb-phone" />
        </span>
        {lead.siteVisit ? (
          <span className="kb-card-date-chip" title={`${lead.siteVisit.visitDate} (${lead.siteVisit.visitTime})`}>
            <Car size={11} aria-hidden="true" />
            <span>{isAr ? 'معاينة' : 'Viewing'} <bdi>{dayMonth(lead.siteVisit.visitDate, isAr)}</bdi></span>
          </span>
        ) : (lead.nextFollowUpAt && signal?.id !== 'follow_overdue') ? (
          <span className="kb-card-date-chip" title={new Date(lead.nextFollowUpAt).toLocaleString(isAr ? 'ar-EG-u-nu-latn' : 'en-US')}>
            <Calendar size={11} aria-hidden="true" />
            <span>{isAr ? 'متابعة' : 'Follow up'} <bdi>{dayMonth(lead.nextFollowUpAt, isAr)}</bdi></span>
          </span>
        ) : null}
      </div>

      {/* Single Unified Status / Alert Line */}
      {pulse && (
        <div className={`kb-pulse is-${pulse.tone}`} title={pulse.hint}>
          {pulse.isAlert
            ? (stalled && signal?.id === 'stalled' ? <Hourglass size={12} aria-hidden="true" /> : <AlertTriangle size={12} aria-hidden="true" />)
            : <span className="kb-pulse__dot" aria-hidden="true" />}
          <span className="kb-pulse__text">{pulse.text}</span>
        </div>
      )}

      {/* Compact Single-Line Tags */}
      <div className="kb-card-top kb-card-tags">
        {(filterType === 'all' || filterType === 'investor' || filterType === 'account') && <span className="kb-type">{typeBadge.label}</span>}
        {filterType === 'seller' && <span className="kb-type">{isAr ? clientRoleOf(lead).ar : clientRoleOf(lead).en}</span>}
        {(lead.temperature === 'hot' || lead.temperature === 'warm') && (
          <span className={`kb-temp-pill is-${lead.temperature}`}>
            {lead.temperature === 'hot' && <Flame size={10} aria-hidden="true" />}
            {lead.temperature === 'hot' ? (isAr ? 'ساخن' : 'Hot') : (isAr ? 'دافئ' : 'Warm')}
          </span>
        )}
        {budget >= BIG_DEAL && !signal?.label.includes('صفقة') && (
          <span className="kb-high-value-pill" title={isAr ? 'صفقة كبرى (≥ 5 مليون ج)' : 'High value (5M+)'}>
            {isAr ? 'صفقة كبيرة' : 'Large deal'}
          </span>
        )}
        {isPropRejected && (
          <span className="kb-high-value-pill kb-high-value-pill--danger">
            {isAr ? 'مرفوض' : 'Rejected'}
          </span>
        )}
        {(sameNumber.has(lead.id) || lead.returningClient) && (
          <span className="kb-dup" title={isAr ? 'مكرر / راجع' : 'Duplicate / Returning'}>
            <CopyPlus size={10} aria-hidden="true" />
            {lead.returningClient ? (isAr ? 'راجع' : 'Returning') : `${sameNumber.get(lead.id).length + 1}`}
          </span>
        )}
        {ownerName && <span className="kb-owner">{ownerName}</span>}
        {noOwner && <span className="kb-owner is-none">{isAr ? 'من غير مسؤول' : 'No owner'}</span>}
        {inStage && !signal && (
          <span className={`kb-time${stalled ? ' is-stalled' : ''}`} title={STALE_DAYS[stage.id] ? `${inStage} / ${STALE_DAYS[stage.id]}d` : inStage}>
            <Clock size={10} aria-hidden="true" />
            {inStage}
          </span>
        )}
      </div>

      {isAccountLead(lead) && onUpdateLead && (
        <div className="kb-classify" role="group" aria-label={isAr ? 'حدّد نوع العميل' : 'Set the client type'}>
          <span>{isAr ? 'عايز إيه؟' : 'Wants to:'}</span>
          {clientTypes.map((t) => (
            <button key={t.id} type="button" onClick={() => onClassify(lead, t.id)}>{isAr ? t.ar : t.en}</button>
          ))}
        </div>
      )}

      {/* Compact Action Footer */}
      <div className="kb-actions">
        {callHref && (
          <a className="kb-btn kb-btn--call" href={callHref} onClick={() => onCallClick(lead)} title={isAr ? 'اتصال' : 'Call'}>
            <Phone size={13} aria-hidden="true" /><span>{isAr ? 'اتصال' : 'Call'}</span>
          </a>
        )}
        <button type="button" className="kb-btn kb-btn--wa" onClick={() => onWhatsAppClick(lead)} title={isAr ? 'واتساب' : 'WhatsApp'}>
          <MessageSquare size={13} aria-hidden="true" /><span>{isAr ? 'واتساب' : 'WhatsApp'}</span>
        </button>
        {onOpenLead && !(isPhone && callHref) && (
          <button type="button" className="kb-btn" onClick={() => onOpenLead(lead)} title={isAr ? 'فتح ملف العميل' : 'Open client profile'}>
            <FolderOpen size={13} aria-hidden="true" /><span>{isAr ? 'الملف' : 'Profile'}</span>
          </button>
        )}
        {stageIndex >= 0 && stageIndex < PROGRESS_COUNT - 1 && (
          <button
            type="button"
            className="kb-btn kb-btn--next"
            onClick={() => onMoveToNextStage(lead)}
            title={isAr ? `نقل إلى «${stagesForLead[stageIndex + 1].title_ar}»` : `Advance to ${stagesForLead[stageIndex + 1].title_en}`}
          >
            {isAr ? <ChevronLeft size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />}
            <span>{!isPhone ? (isAr ? 'التالي' : 'Next') : (isAr ? `انقل: ${nextLabel}` : `To ${nextLabel}`)}</span>
          </button>
        )}
      </div>
    </article>
  );
}
