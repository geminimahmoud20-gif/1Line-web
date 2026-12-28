/* eslint-disable react-refresh/only-export-components -- the pieces a client's row and card share, with the small helpers they need */
import { CalendarClock, ChevronDown, CircleHelp, Clock, FileUp, Globe, Megaphone, MessageCircle, PenLine, Plus, Share2, Timer, UserX, Users } from 'lucide-react';
import { Avatar, Badge } from '../ui';
import { cx } from '../ui/cx';
import DeskOptions from './DeskOptions';
import { assigneeLabel, assigneeValue } from '../../utils/assignees';
import { VIEWING_SLOTS } from '../../config/siteConfig';
import { requestKind } from '../../utils/clientFile';
import { campaignLabel, formatFollowUp } from '../../utils/crmLabels';
import { outcomesOf } from '../../utils/stageGate';
import {
  LEAD_SOURCES, LOST_REASONS, awaitingReplyMs, escalationLevel, isReplyLate, getLeadVisitDate, getLeadVisitSlot, isDueToday, isOverdue, leadCampaign, leadCreatedMs,
  leadSourceKey, localDayKey, responseSlaMs, waitingMs
} from '../../utils/crmLeadViews';
import { getLiveLeadDesks } from '../../utils/rbacRules';
import { ALL_STATUSES, PIPELINE, STAGE_NAMES, STAGE_RANK } from '../../utils/stages';
import { bucketOf, dueLabel } from '../../utils/tasks';

const FIVE_MIN = 5 * 60 * 1000;
export const STAGES = ALL_STATUSES.map((value) => ({ value, ...STAGE_NAMES[value] }));
export const TEMPERATURES = [['', 'مش محددة', 'Not set'], ['hot', 'ساخن', 'Hot'], ['warm', 'دافئ', 'Warm'], ['cold', 'بارد', 'Cold']];
const SOURCE_ICONS = { website: Globe, whatsapp: MessageCircle, ads: Megaphone, broker: Users, referral: Share2, import: FileUp, manual: PenLine, other: CircleHelp };

export const waitText = (ms, isAr) => {
  const m = Math.floor(ms / 60000);
  if (m < 60) return isAr ? `${m} د` : `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return isAr ? `${h} س` : `${h}h`;
  return isAr ? `${Math.floor(h / 24)} يوم` : `${Math.floor(h / 24)}d`;
};

export function Highlight({ text, query }) {
  const q = String(query || '').trim();
  if (!q || !text) return text || null;
  const parts = String(text).split(new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'));
  return parts.map((part, i) => (part.toLowerCase() === q.toLowerCase() ? <mark key={i} className="clt-mark">{part}</mark> : part));
}

/** How long a new client has waited for a first reply: a countdown in the first five minutes, then the time gone */
export function WaitBadge({ lead, now, isAr }) {
  const waited = waitingMs(lead, now);
  if (!(waited > 0)) return null;
  const icon = <Timer size={12} aria-hidden="true" />;
  if (waited < FIVE_MIN) {
    const left = FIVE_MIN - waited;
    const clock = `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, '0')}`;
    return <Badge tone={left < 60000 ? 'danger' : 'warning'} icon={icon} title={isAr ? 'الرد في أول 5 دقايق بيفرق: كلّمه دلوقتي' : 'Reply within the first 5 minutes'}><bdi dir="ltr">{clock}</bdi> {isAr ? 'للرد' : 'to reply'}</Badge>;
  }
  const escalated = escalationLevel(lead, now) === 2;
  const ad = responseSlaMs(lead) < 3600000;
  return (
    <Badge
      tone={escalated || isReplyLate(lead, now) ? 'danger' : 'warning'}
      icon={icon}
      title={isAr ? `${escalated ? 'متصعّد للمدير. ' : ''}وقت من غير أول رد${ad ? '. عميل إعلان: المطلوب خلال ١٥ دقيقة من مواعيد العمل' : ''}` : `${escalated ? 'Escalated. ' : ''}Time without a first reply`}
    >
      {isAr ? `بدون رد ${waitText(waited, true)}` : `No reply ${waitText(waited, false)}`}
    </Badge>
  );
}

/** A client we know wrote on WhatsApp and nobody has answered yet */
export function ReplyBadge({ lead, now, isAr }) {
  const waited = awaitingReplyMs(lead, now);
  if (!waited) return null;
  return <Badge tone="danger" icon={<MessageCircle size={12} aria-hidden="true" />} title={lead.lastWhatsAppMessage || undefined}>{isAr ? `بعت ومستني رد ${waitText(waited, true)}` : `Wrote, waiting ${waitText(waited, false)}`}</Badge>;
}

export function VisitBadge({ lead, now, isAr }) {
  const vd = getLeadVisitDate(lead);
  if (!vd) return null;
  const slotId = getLeadVisitSlot(lead);
  const slot = VIEWING_SLOTS[slotId]?.[isAr ? 'ar' : 'en'] || slotId;
  const key = localDayKey(vd);
  const today = localDayKey(now);
  const tomorrow = localDayKey(now + 86400000);
  const text = String(vd);
  // The site saves «2026-12-26»; a typed one («الخميس») stays as it was written
  const day = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Intl.DateTimeFormat(isAr ? 'ar-EG-u-nu-latn' : 'en', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(text)) : text;
  const when = `${day}${slot ? ` · ${slot}` : ''}`;
  const icon = <CalendarClock size={12} aria-hidden="true" />;
  if (key === today || text.includes(today) || text.includes('اليوم')) return <Badge tone="danger" icon={icon}>{isAr ? 'معاينة النهارده' : 'Viewing today'} · {when}</Badge>;
  if (key === tomorrow || text.includes(tomorrow) || text.includes('بكرة') || text.includes('غدا')) return <Badge tone="warning" icon={icon}>{isAr ? 'معاينة بكرة' : 'Viewing tomorrow'} · {when}</Badge>;
  if (key && key < today) return <Badge icon={icon}>{isAr ? 'معاينة فاتت' : 'Past viewing'} · {when}</Badge>;
  return <Badge tone="accent" icon={icon}>{isAr ? 'معاينة' : 'Viewing'} · {when}</Badge>;
}

// A brand-new client starts with this placeholder note; once he has clearly moved past «new», it no longer
// means anything (he was long since contacted) and must not be shown as if it were still true.
const isStalePendingContact = (lead) => lead.followUp === 'Pending Contact' && !lead.nextActionNote && ((lead.status && lead.status !== 'new') || outcomesOf(lead).length > 0);

/** Is there anything for NextStep to say */
export const hasNextStep = (lead, task, now, isAr) => Boolean(task || lead.nextFollowUpAt || isOverdue(lead, localDayKey(now)) || (!isStalePendingContact(lead) && formatFollowUp(lead.nextActionNote || lead.followUp, isAr)));

/** «المتابعة»: the client's next task (red when late), else the follow-up date and its note */
export function NextStep({ lead, task, now, isAr, onPlan }) {
  const day = localDayKey(now);
  const note = isStalePendingContact(lead) ? '' : formatFollowUp(lead.nextActionNote || lead.followUp, isAr);
  const overdue = task ? bucketOf(task, now) === 'overdue' : isOverdue(lead, day);
  const today = !overdue && (task ? bucketOf(task, now) === 'today' : isDueToday(lead, day));
  const at = lead.nextFollowUpAt ? new Date(lead.nextFollowUpAt) : null;
  const when = task
    ? dueLabel(task, isAr, now)
    : overdue ? (isAr ? 'متأخرة' : 'Overdue')
      : today ? (isAr ? 'النهارده' : 'Today')
        : at && !Number.isNaN(at.getTime()) ? new Intl.DateTimeFormat(isAr ? 'ar-EG-u-nu-latn' : 'en', { day: 'numeric', month: 'short' }).format(at) : '';
  const text = task ? task.title : note;
  return (
    <button type="button" className={cx('clt-next', overdue && 'is-overdue', today && 'is-today', !text && !when && 'is-empty')} onClick={() => onPlan(lead)} title={text || (isAr ? 'حدد متابعة' : 'Add a follow-up')}>
      {text || when
        ? <>{when && <span className="clt-next__when"><Clock size={13} aria-hidden="true" />{when}</span>}{text && <span className="clt-next__text">{text}</span>}</>
        : <><Plus size={14} aria-hidden="true" />{isAr ? 'حدد متابعة' : 'Add follow-up'}</>}
    </button>
  );
}

/** A pill that shows its value as plain text; the native list sits over it, so the phone opens its own picker */
export function Pick({ className, text, lead, disabled, children, ...select }) {
  return (
    <span className={cx('clt-pick', className, disabled && 'is-off')}>
      {lead}
      <span className="clt-pick__text" dir="auto">{text}</span>
      {!disabled && <ChevronDown size={14} aria-hidden="true" />}
      <select className="clt-select" disabled={disabled} {...select}>{children}</select>
    </span>
  );
}

export function StagePick({ lead: l, isAr, canEdit, canCloseDeals, onChange }) {
  const stage = l.status || 'new';
  const name = STAGES.find((s) => s.value === stage)?.[isAr ? 'ar' : 'en'] || stage;
  return (
    <Pick className="is-stage" lead={<i className="clt-dot" aria-hidden="true" />} text={name} disabled={!canEdit} data-triage="stage" value={stage} onChange={(e) => onChange(l, e.target.value)} aria-label={isAr ? `حالة ${l.name || 'العميل'}` : `Status of ${l.name || 'lead'}`}>
      {STAGES.map((st) => <option key={st.value} value={st.value} disabled={(st.value === 'closing' || st.value === 'closed') && !canCloseDeals && stage !== st.value}>{isAr ? st.ar : st.en}</option>)}
    </Pick>
  );
}

export function OwnerPick({ lead: l, isAr, lang, canEdit, role, people, onChange }) {
  const value = assigneeValue(l);
  const none = value === 'Unassigned';
  const name = none ? (isAr ? 'من غير مسؤول' : 'Unassigned') : assigneeLabel(value, people, isAr, getLiveLeadDesks()) || l.ownerName || l.claimedBy || value;
  return (
    <Pick className={cx('is-owner', none && 'is-none')} lead={none ? <UserX size={16} aria-hidden="true" /> : <Avatar name={name} size="sm" toned />} text={name} disabled={!canEdit} value={value} onChange={(e) => onChange(l, e.target.value)} aria-label={isAr ? `المسؤول عن ${l.name || 'العميل'}` : `Owner of ${l.name || 'lead'}`}>
      <DeskOptions role={role} current={value} lang={lang} people={people} />
    </Pick>
  );
}

/** Where the client is on the way to a deal: one step per stage, filled up to the one they are in */
export function StageTrack({ stage }) {
  const at = STAGE_RANK[stage];
  return <span className={cx('clt-track', at === undefined && 'is-out')} aria-hidden="true">{PIPELINE.map((s, i) => <i key={s} className={i <= at ? 'is-done' : undefined} />)}</span>;
}

/** What a row and a card both show, worked out once from the client's record */
export function leadFacts(l, { isAr, now, compact, getLocalizedArea, getLocalizedPropertyType }) {
  const L = (ar, en) => (isAr ? ar : en);
  const d = l.details || {};
  const created = leadCreatedMs(l);
  const sourceKey = leadSourceKey(l);
  const source = LEAD_SOURCES.find((x) => x.id === sourceKey);
  const campaign = leadCampaign(l);
  const propertyType = d.propertyType || l.propertyType;
  const area = d.area || l.area || d.district || '';
  const size = d.minSize || d.size || l.size;
  const financing = { cash: L('كاش', 'Cash'), 'كاش': L('كاش', 'Cash'), installments: L('تقسيط', 'Installments'), 'تقسيط': L('تقسيط', 'Installments') }[d.financing || l.financing] || '';
  return {
    name: l.name?.trim() || '',
    age: created ? now - created : 0,
    sourceKey,
    SourceIcon: SOURCE_ICONS[sourceKey] || CircleHelp,
    source: source ? L(source.ar, source.en) : '',
    campaign: campaign ? [campaignLabel(campaign.campaign), campaign.ad].filter(Boolean).join(' · ') : '',
    tags: Array.isArray(l.tags) ? l.tags : [],
    lost: l.status === 'lost' && l.lostReason ? (LOST_REASONS.find((x) => x.id === l.lostReason)?.[isAr ? 'ar' : 'en'] || l.lostReason) : '',
    budget: d.budget || d.expectedPrice || l.budget,
    // What they asked for: the unit when known, else the kind of request, in words
    ask: [propertyType ? getLocalizedPropertyType(propertyType) : requestKind(l, isAr), area ? getLocalizedArea(area) : '', size ? `${size} ${L('م²', 'm²')}` : '', financing].filter(Boolean),
    notes: compact ? '' : String(l.notes || '').trim()
  };
}
