import {
  Calendar, Car, Clock, Edit3, Trash2, ChevronRight, ChevronLeft,
  AlertTriangle, FolderOpen, MoreHorizontal, ShieldAlert, Hourglass,
  CopyPlus, FileText, Flame, Phone, Wallet, MessageSquare, Archive
} from 'lucide-react';
import PhoneText from './PhoneText';
import { formatPhoneNumber } from '../../utils/crmNoteSanitizer';
import { pipelineKind } from '../../utils/leadPipeline';
import { clientRoleOf } from '../../utils/clientRole';
import { boardColumnOf, PROGRESS_STAGE_IDS } from '../../utils/dealStages';
import { leadScore, isAccountLead } from '../../utils/crmLeadViews';
import { STALE_DAYS, relativeTimeLabel } from '../../utils/pipelineCards';
import { BIG_DEAL } from '../../utils/dealSignals';

const PROGRESS_COUNT = PROGRESS_STAGE_IDS.length;

const leadInitials = (name) => {
  const clean = String(name || '').trim();
  if (!clean) return '؟';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return clean.slice(0, 2).toUpperCase();
};

export default function KanbanCard({
  lead,
  stage,
  stagesForLead,
  stageIndex,
  isAr,
  now,
  filterType,
  budget,
  propType,
  area,
  typeBadge,
  inStage,
  stalled,
  signal,
  isOverdue,
  isPropRejected,
  situation,
  sameNumber,
  ownerName,
  isDragging,
  onDragStart,
  onDragEnd,
  onOpenLead,
  onOpenEditLead,
  onWhatsAppClick,
  onMoveToNextStage,
  onMoveToPrevStage,
  onMoveToSpecificStage,
  onScheduleVisit,
  onInspectLead,
  onArchive,
  onDeleteLead,
  onUpdateLead,
  onClassify,
  clientTypes,
  placeMenu
}) {
  const closeMenu = (e) => e.currentTarget.closest('details')?.removeAttribute('open');
  const leadName = lead.name?.trim() || (isAr ? 'عميل بدون اسم' : 'Unnamed lead');
  const cleanNote = lead.notes
    ? String(lead.notes).split('\n').map((s) => s.trim()).find((s) => s && !s.startsWith('['))
    : '';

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
      className={`kb-card animate-fadeIn ${isDragging ? 'is-dragging' : ''} ${isOverdue ? 'is-overdue' : ''}${signal ? ` has-signal is-${signal.tone}` : ''}`}
      aria-label={`${leadName} — ${isAr ? stage.title_ar : stage.title_en}`}
    >
      <div className="kb-card-head">
        <span className="kb-avatar" data-stage={stage.id} aria-hidden="true">
          {leadInitials(leadName)}
        </span>
        <div className="kb-card-identity">
          <button
            type="button"
            className="kb-name"
            onClick={() => (onOpenLead ? onOpenLead(lead) : onOpenEditLead?.(lead))}
            title={isAr ? 'فتح المعاينة السريعة للعميل' : 'Open lead'}
          >
            {leadName}
          </button>
          <p className="kb-meta">
            {propType && (
              <>
                <span>{propType}</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span>{area}</span>
            {(() => {
              const rawSize = lead.details?.minSize || lead.details?.size || lead.size;
              const rawFin = lead.details?.financing || lead.financing;
              const finLabel = rawFin === 'cash' || rawFin === 'كاش'
                ? (isAr ? 'كاش' : 'Cash')
                : (rawFin === 'installments' || rawFin === 'تقسيط' ? (isAr ? 'تقسيط' : 'Installments') : '');
              return (
                <>
                  {rawSize && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{rawSize} {isAr ? 'م²' : 'm²'}</span>
                    </>
                  )}
                  {finLabel && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{finLabel}</span>
                    </>
                  )}
                </>
              );
            })()}
            {pipelineKind(lead) !== 'seller' && (
              <><span aria-hidden="true" className="kb-meta-score-sep">·</span><span className="kb-meta-score" title={leadScore(lead).reasons.join(' • ')}>{isAr ? `اهتمام ${leadScore(lead).score}%` : `${leadScore(lead).score}% score`}</span></>
            )}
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
            {onUpdateLead && (
              <button type="button" onClick={(e) => { closeMenu(e); onArchive(lead); }}>
                <Archive size={14} aria-hidden="true" />
                {isAr ? 'أرشفة (إخفاء، مش مسح)' : 'Archive (hide)'}
              </button>
            )}
            {onDeleteLead && (
              <button type="button" className="is-danger" onClick={(e) => { closeMenu(e); onDeleteLead(lead); }}>
                <Trash2 size={14} aria-hidden="true" />{isAr ? 'حذف العميل' : 'Delete'}
              </button>
            )}
          </div>
        </details>
      </div>

      <div className="kb-card-rows">
        <div className="kb-card-row">
          <Wallet size={13} className="kb-row-icon" aria-hidden="true" />
          {budget > 0 ? (
            <span className="kb-value-amount"><bdi>{budget.toLocaleString('en-US')}</bdi><small>{isAr ? 'ج.م' : 'EGP'}</small></span>
          ) : (
            <span className="kb-value-empty">{pipelineKind(lead) === 'seller' ? (isAr ? 'السعر المطلوب: —' : 'Asking price: —') : (isAr ? 'الميزانية: —' : 'Budget: —')}</span>
          )}
        </div>
        <div className="kb-card-row">
          <Phone size={13} className="kb-row-icon" aria-hidden="true" />
          <PhoneText leadId={lead.id} value={formatPhoneNumber(lead.whatsapp || lead.phone)} surface="kanban" isAr={isAr} className="kb-phone" />
        </div>
        {lead.nextFollowUpAt && (
          <p className="kb-flag"><Calendar size={13} aria-hidden="true" />{isAr ? 'متابعة:' : 'Follow-up:'} {new Date(lead.nextFollowUpAt).toLocaleString(isAr ? 'ar-EG-u-nu-latn' : 'en-US', { dateStyle: 'short', timeStyle: 'short' })}</p>
        )}
        {lead.siteVisit && (
          <p className="kb-flag"><Car size={13} aria-hidden="true" />{isAr ? 'معاينة:' : 'Visit:'} {lead.siteVisit.visitDate} ({lead.siteVisit.visitTime})</p>
        )}
      </div>

      {situation && (
        <div
          className={`kb-situation is-${situation.tone}`}
          title={`${situation.label}${situation.at ? ` · ${relativeTimeLabel(situation.at, now, isAr)}` : ''}`}
        >
          <span className="kb-situation__dot" aria-hidden="true" />
          <span className="kb-situation__text">
            <strong className="kb-situation__prefix">{isAr ? 'آخر نتيجة:' : 'Last:'}</strong> {situation.label}
          </span>
          {situation.at && (
            <span className="kb-situation__time">{relativeTimeLabel(situation.at, now, isAr)}</span>
          )}
        </div>
      )}

      {signal && (!situation || signal.id !== 'new_overdue') && (
        <p className={`kb-reason is-${signal.tone}`}>
          <span className="kb-reason__why">{stalled && signal.id === 'stalled' ? <Hourglass size={12} aria-hidden="true" /> : <AlertTriangle size={12} aria-hidden="true" />}{signal.label}{signal.days ? (isAr ? ` · ${signal.days} يوم` : ` · ${signal.days}d`) : ''}</span>
          <span className="kb-reason__next">{signal.next}</span>
        </p>
      )}

      {cleanNote && <span className="kb-note" title={cleanNote}>{cleanNote}</span>}

      <div className="kb-card-top kb-card-tags">
        {(filterType === 'all' || filterType === 'investor' || filterType === 'account') && <span className="kb-type">{typeBadge.label}</span>}
        {filterType === 'seller' && <span className="kb-type">{isAr ? clientRoleOf(lead).ar : clientRoleOf(lead).en}</span>}
        {(lead.temperature === 'hot' || lead.temperature === 'warm') && (
          <span className={`kb-temp-pill is-${lead.temperature}`}>
            {lead.temperature === 'hot' && <Flame size={11} aria-hidden="true" />}
            {lead.temperature === 'hot' ? (isAr ? 'ساخن' : 'Hot') : (isAr ? 'دافئ' : 'Warm')}
          </span>
        )}
        {lead.brokerId && (
          <span className="kb-type" title={isAr ? 'الصفقة دي جايه عن طريق وسيط؛ شوف ملفه من تبويب ملف الوسيط' : 'This deal came through a broker'}>
            {isAr ? 'عن طريق وسيط' : 'Via broker'}
          </span>
        )}
        {(sameNumber.has(lead.id) || lead.returningClient) && (
          <span className="kb-dup" title={isAr ? (lead.returningClient ? 'عميل راجع: اتحوّل لنفس الموظف اللي كان معاه طلبه القديم.' : 'نفس رقم الموبايل عنده طلبات تانية: غالبًا نفس الشخص. افتح «مكررين بالرقم» في العملاء عشان تدمجهم.') : 'The same phone has other requests: probably the same person. Merge them from the Leads tab.'}>
            <CopyPlus size={11} aria-hidden="true" />
            {lead.returningClient
              ? (isAr ? 'عميل راجع' : 'Returning client')
              : (isAr ? `نفس الرقم · ${sameNumber.get(lead.id).length + 1} طلبات` : `Same number · ${sameNumber.get(lead.id).length + 1}`)}
          </span>
        )}
        {budget >= BIG_DEAL && (
          <span
            className="kb-high-value-pill"
            title={isAr ? 'صفقة كبرى (≥ 5 مليون ج) تتطلب اعتماد المؤسس' : 'High value (5M+) requires Founder sign-off'}
          >
            <ShieldAlert size={11} aria-hidden="true" />
            {isAr ? 'صفقة كبرى +5 مليون' : '5M+ deal'}
          </span>
        )}
        {isPropRejected && (
          <span
            className="kb-high-value-pill kb-high-value-pill--danger"
            title={isAr ? 'تم رفض العقار المربوط بهذا العميل من الإدارة' : 'Property was rejected by management'}
          >
            <ShieldAlert size={11} aria-hidden="true" />
            {isAr ? 'العقار مرفوض' : 'Property rejected'}
          </span>
        )}
        {ownerName && <span className="kb-owner">{ownerName}</span>}
        {inStage && !signal && (
          <span
            className={`kb-time${stalled ? ' is-stalled' : ''}`}
            title={isAr ? `في المرحلة دي ${inStage}${STALE_DAYS[stage.id] ? ` (الحد ${STALE_DAYS[stage.id]} أيام)` : ''}` : `In this stage ${inStage}`}
          >
            {stalled ? <Hourglass size={11} aria-hidden="true" /> : <Clock size={11} aria-hidden="true" />}
            {isAr ? (inStage === 'النهارده' ? 'النهارده' : inStage) : inStage}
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

      <div className="kb-actions">
        <button type="button" className="kb-btn kb-btn--wa" onClick={() => onWhatsAppClick(lead)} title={isAr ? 'محادثة فورية عبر واتساب' : 'WhatsApp'}>
          <MessageSquare size={14} aria-hidden="true" /><span>{isAr ? 'واتساب' : 'WhatsApp'}</span>
        </button>
        {onOpenLead && (
          <button type="button" className="kb-btn" onClick={() => onOpenLead(lead)} title={isAr ? 'افتح ملف العميل وسجّل مكالمة' : 'Open the lead'}>
            <FolderOpen size={14} aria-hidden="true" /><span>{isAr ? 'فتح' : 'Open'}</span>
          </button>
        )}
        {stageIndex >= 0 && stageIndex < PROGRESS_COUNT - 1 && (
          <button
            type="button"
            className="kb-btn kb-btn--next"
            onClick={() => onMoveToNextStage(lead)}
            title={isAr ? `نقل سريع لـ«${stagesForLead[stageIndex + 1].title_ar}»` : `Advance to ${stagesForLead[stageIndex + 1].title_en}`}
          >
            {isAr ? <ChevronLeft size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
            <span>{isAr ? 'التالي' : 'Next'}</span>
          </button>
        )}
      </div>
    </article>
  );
}

