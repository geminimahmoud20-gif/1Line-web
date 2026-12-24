import {
  Ban, CalendarClock, ChevronDown, CircleHelp, Clock, Copy, CopyPlus, FileUp, Globe, Megaphone, MessageCircle, PenLine,
  Plane, Plus, Share2, Timer, Users
} from 'lucide-react';
import { Avatar, Badge, Skeleton } from '../ui';
import { cx } from '../ui/cx';
import AccountBadge from './AccountBadge';
import DeskOptions from './DeskOptions';
import LeadTableRowActions from './LeadTableRowActions';
import PhoneText from './PhoneText';
import { addTask } from '../../firebaseLazy';
import { handoffToCrmTask, validateStageTransition } from '../../services/stateMachineEngine';
import { assigneeValue, assignmentUpdates, personFor } from '../../utils/assignees';
import { auditPhoneCopy } from '../../utils/contactAudit';
import { campaignLabel, formatBudget, formatFollowUp } from '../../utils/crmLabels';
import {
  LEAD_SCORE_HIGH, LEAD_SOURCES, LOST_REASONS, escalationLevel, getLeadVisitDate, getLeadVisitSlot, isDueToday, isOverdue,
  isViewingLead, leadCampaign, leadCreatedMs, leadScore, leadSourceKey, localDayKey, responseSlaMs, waitingMs
} from '../../utils/crmLeadViews';
import { formatPhoneNumber } from '../../utils/crmNoteSanitizer';
import { requestKind } from '../../utils/clientFile';
import { leadSituation } from '../../utils/leadSituation';
import { ALL_STATUSES, STAGE_NAMES } from '../../utils/stages';
import { guardStage, lastOutcomeLabel, outcomesOf } from '../../utils/stageGate';
import { bucketOf, dueLabel, generatePlaybookTasksForStage } from '../../utils/tasks';
import './leads-table.css';

const FIVE_MIN = 5 * 60 * 1000;
const STAGES = ALL_STATUSES.map((value) => ({ value, ...STAGE_NAMES[value] }));
const TEMPERATURES = [['', 'مش محددة', 'Not set'], ['hot', 'ساخن', 'Hot'], ['warm', 'دافئ', 'Warm'], ['cold', 'بارد', 'Cold']];
const SOURCE_ICONS = { website: Globe, whatsapp: MessageCircle, ads: Megaphone, broker: Users, referral: Share2, import: FileUp, manual: PenLine, other: CircleHelp };
const nowIso = () => new Date().toISOString();

const waitText = (ms, isAr) => {
  const m = Math.floor(ms / 60000);
  if (m < 60) return isAr ? `${m} د` : `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return isAr ? `${h} س` : `${h}h`;
  return isAr ? `${Math.floor(h / 24)} يوم` : `${Math.floor(h / 24)}d`;
};

function Highlight({ text, query }) {
  const q = String(query || '').trim();
  if (!q || !text) return text || null;
  const parts = String(text).split(new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'));
  return parts.map((part, i) => (part.toLowerCase() === q.toLowerCase() ? <mark key={i} className="clt-mark">{part}</mark> : part));
}

/** How long a new client has waited for a first reply: a countdown in the first five minutes, then the time gone */
function WaitBadge({ lead, now, isAr }) {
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
      tone={escalated || waited > responseSlaMs(lead) ? 'danger' : 'warning'}
      icon={icon}
      title={isAr ? `${escalated ? 'متصعّد للمدير. ' : ''}وقت من غير أول رد${ad ? '. عميل إعلان: المطلوب خلال ١٥ دقيقة' : ''}` : `${escalated ? 'Escalated. ' : ''}Time without a first reply`}
    >
      {isAr ? `بدون رد ${waitText(waited, true)}` : `No reply ${waitText(waited, false)}`}
    </Badge>
  );
}

function VisitBadge({ lead, now, isAr }) {
  const vd = getLeadVisitDate(lead);
  if (!vd) return null;
  const slot = getLeadVisitSlot(lead);
  const key = localDayKey(vd);
  const today = localDayKey(now);
  const tomorrow = localDayKey(now + 86400000);
  const text = String(vd);
  const when = `${vd}${slot ? ` · ${slot}` : ''}`;
  const icon = <CalendarClock size={12} aria-hidden="true" />;
  if (key === today || text.includes(today) || text.includes('اليوم')) return <Badge tone="danger" icon={icon}>{isAr ? 'معاينة النهارده' : 'Viewing today'} · {when}</Badge>;
  if (key === tomorrow || text.includes(tomorrow) || text.includes('بكرة') || text.includes('غدا')) return <Badge tone="warning" icon={icon}>{isAr ? 'معاينة بكرة' : 'Viewing tomorrow'} · {when}</Badge>;
  if (key && key < today) return <Badge icon={icon}>{isAr ? 'معاينة فاتت' : 'Past viewing'} · {when}</Badge>;
  return <Badge tone="accent" icon={icon}>{isAr ? 'معاينة' : 'Viewing'} · {when}</Badge>;
}

/** «المتابعة»: the client's next task (red when late), else the follow-up date and its note */
function NextStep({ lead, task, now, isAr, onOpen }) {
  const day = localDayKey(now);
  const note = formatFollowUp(lead.nextActionNote || lead.followUp, isAr);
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
    <button type="button" className={cx('clt-next', overdue && 'is-overdue', today && 'is-today', !text && !when && 'is-empty')} onClick={() => onOpen(lead)} title={text || (isAr ? 'حدد متابعة' : 'Add a follow-up')}>
      {text || when
        ? <>{when && <span className="clt-next__when"><Clock size={13} aria-hidden="true" />{when}</span>}{text && <span className="clt-next__text">{text}</span>}</>
        : <><Plus size={14} aria-hidden="true" />{isAr ? 'حدد متابعة' : 'Add follow-up'}</>}
    </button>
  );
}

const Pick = ({ className, children }) => <span className={cx('clt-pick', className)}>{children}<ChevronDown size={14} aria-hidden="true" /></span>;

/**
 * The clients list: one two-line row per client on a desk screen, a short card on a phone.
 * A tap on the row opens the client file; the stage, temperature and owner change in place.
 */
export default function LeadsTable({
  rows, searching, empty, allSelected, onToggleAll, selectedIds, onToggleOne, columns, showSchedule, compact, now, isAr, lang, searchQuery,
  activeRole, canEdit, canCloseDeals, kbdIndex, setKbdIndex, nextTaskByLead, duplicateIds, listingByLead, accountOf, teamMembers,
  getLocalizedArea, getLocalizedPropertyType, onOpen, onMerge, onLost, onBlocked, onUpdateLead, triggerToast, rowActions
}) {
  const L = (ar, en) => (isAr ? ar : en);

  const setTemperature = (lead, next) => {
    if (!canEdit || !onUpdateLead || next === (lead.temperature || '')) return;
    onUpdateLead(lead.id, { temperature: next, lastActivityAt: nowIso() }, lead.version);
    const [, ar, en] = TEMPERATURES.find(([id]) => id === next);
    triggerToast?.(L(`تم ضبط درجة الاهتمام: ${ar}`, `Temperature: ${en}`), 'info');
  };

  const setStage = (l, next) => {
    const prev = l.status || 'new';
    if (!guardStage(l, { status: next, ...(next === 'lost' ? { lostReason: 'pending' } : {}) }, { role: activeRole, toast: triggerToast })) return;
    if (next === 'lost') { onLost(l); return; }
    const check = validateStageTransition(l, next, { userRole: activeRole, isFounderApproved: l.isFounderApproved || activeRole === 'super_admin' });
    if (!check.allowed) {
      onBlocked({ isOpen: true, blockerInfo: check, lead: l });
      triggerToast?.(check.missingDeliverable, 'error');
      return;
    }
    if (!onUpdateLead) return;
    const at = nowIso();
    const updates = {
      status: next,
      ...(l.status === 'lost' ? { lostReason: null, lostNote: null, lostAt: null } : {}),
      statusUpdatedAt: at,
      lastActivityAt: at
    };
    if (check.nextTask) {
      updates.latestHandoffTask = check.nextTask;
      const task = handoffToCrmTask(check.nextTask, l, null);
      if (task) addTask(task).catch(() => {});
    }
    generatePlaybookTasksForStage(l, next, null).forEach((t) => addTask(t).catch(() => {}));
    onUpdateLead(l.id, updates, l.version);
    const name = STAGES.find((s) => s.value === next)?.[isAr ? 'ar' : 'en'] || next;
    triggerToast?.(L(`تم تغيير مرحلة (${l.name || 'العميل'}) إلى: ${name}`, `Status changed to ${name}`), 'info', {
      onUndo: () => onUpdateLead(l.id, { status: prev, _undo: true, statusUpdatedAt: nowIso(), lastActivityAt: nowIso() }, (l.version || 0) + 1),
      undoLabel: L('تراجع', 'Undo'),
      duration: 6000
    });
  };

  const setOwner = (l, choice) => {
    if (!onUpdateLead) return;
    const prev = assigneeValue(l);
    const shown = personFor(choice, teamMembers)?.name || choice;
    onUpdateLead(l.id, { ...assignmentUpdates(l, choice, teamMembers), lastActivityAt: nowIso() }, l.version);
    triggerToast?.(L(`تم تعيين (${l.name || 'العميل'}) للمسؤول: ${shown}`, `Assigned ${l.name || 'lead'} to ${shown}`), 'success', {
      onUndo: () => onUpdateLead(l.id, { ...assignmentUpdates(l, prev, teamMembers), lastActivityAt: nowIso() }, (l.version || 0) + 1),
      undoLabel: L('تراجع', 'Undo'),
      duration: 6000
    });
  };

  const copyPhone = async (l) => {
    try {
      await navigator.clipboard.writeText(l.phone || l.whatsapp);
      auditPhoneCopy(l.id, 'leads');
      triggerToast?.(L('تم نسخ الرقم بنجاح', 'Phone copied'), 'success');
    } catch {
      triggerToast?.(L('تعذّر نسخ الرقم', 'Could not copy phone'), 'error');
    }
  };

  if (searching) return <div className="clt-wrap clt-loading"><Skeleton lines={6} height={40} /></div>;
  if (!rows.length) return <div className="clt-wrap">{empty}</div>;

  return (
    <div className="clt-wrap">
      <table className={cx('clt', compact && 'is-compact')} data-kbd="leads">
        <thead>
          <tr>
            <th className="clt-check"><input type="checkbox" checked={allSelected} aria-label={L('تحديد كل العملاء الظاهرين', 'Select all visible leads')} onChange={onToggleAll} /></th>
            <th>{L('العميل', 'Client')}</th>
            {columns.requirements && <th>{L('الطلب', 'Request')}</th>}
            {showSchedule && <th>{L('الميعاد المطلوب', 'Requested time')}</th>}
            {columns.score && <th>{L('الجدية', 'Score')}</th>}
            {columns.status && <th>{L('المرحلة', 'Stage')}</th>}
            {columns.lastOutcome && <th>{L('آخر نتيجة', 'Last outcome')}</th>}
            {columns.nextAction && <th>{L('المتابعة', 'Follow-up')}</th>}
            {columns.agent && <th>{L('المسؤول', 'Owner')}</th>}
            <th><span className="clt-sr">{L('الإجراءات', 'Actions')}</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((l, i) => {
            const selected = selectedIds.includes(l.id);
            const temp = l.temperature || '';
            const stage = l.status || 'new';
            const d = l.details || {};
            const dupes = (duplicateIds.get(l.id) || []).length;
            const created = leadCreatedMs(l);
            const age = created ? now - created : 0;
            const sourceKey = leadSourceKey(l);
            const SourceIcon = SOURCE_ICONS[sourceKey] || CircleHelp;
            const source = LEAD_SOURCES.find((x) => x.id === sourceKey);
            const campaign = leadCampaign(l);
            const campaignText = campaign ? [campaignLabel(campaign.campaign), campaign.ad].filter(Boolean).join(' · ') : '';
            const tags = Array.isArray(l.tags) ? l.tags : [];
            const lost = l.status === 'lost' && l.lostReason ? (LOST_REASONS.find((x) => x.id === l.lostReason)?.[isAr ? 'ar' : 'en'] || l.lostReason) : '';
            const budget = d.budget || d.expectedPrice || l.budget;
            const propertyType = d.propertyType || l.propertyType;
            const area = d.area || l.area || d.district || '';
            const financing = { cash: L('كاش', 'Cash'), 'كاش': L('كاش', 'Cash'), installments: L('تقسيط', 'Installments'), 'تقسيط': L('تقسيط', 'Installments') }[d.financing || l.financing] || '';
            const size = d.minSize || d.size || l.size;
            // What they asked for: the unit when known, else the kind of request, in words
            const ask = [propertyType ? getLocalizedPropertyType(propertyType) : requestKind(l, isAr), area ? getLocalizedArea(area) : '', size ? `${size} ${L('م²', 'm²')}` : '', financing].filter(Boolean).join(' · ');
            const notes = String(l.notes || '').trim();
            const situation = columns.status ? leadSituation(l, listingByLead.get(String(l.id)) || null) : null;
            const score = columns.score ? leadScore(l) : null;
            const outcome = columns.lastOutcome ? lastOutcomeLabel(l) : '';
            const outcomeAt = outcome ? outcomesOf(l).at(-1)?.at : 0;
            return (
              <tr
                key={l.id}
                data-lead-id={l.id}
                data-stage={stage}
                data-selected={selected || undefined}
                className={cx('clt-row', i === kbdIndex && 'is-kbd-active', isOverdue(l, localDayKey(now)) && 'is-overdue')}
                aria-current={i === kbdIndex ? 'true' : undefined}
                onClick={(e) => {
                  // A tap anywhere on the row opens the file; controls keep their own behaviour
                  if (e.target.closest('button, a, input, select, label')) return;
                  setKbdIndex(i);
                  onOpen(l);
                }}
              >
                <td className="clt-check"><input type="checkbox" checked={selected} onChange={() => onToggleOne(l.id)} aria-label={L(`تحديد ${l.name || 'العميل'}`, `Select ${l.name || 'lead'}`)} /></td>

                <td className="clt-client">
                  <div className="clt-who">
                    <span className={cx('clt-face', temp && `is-${temp}`)}><Avatar name={l.name || '؟'} /></span>
                    <div className="clt-who__text">
                      <div className="clt-line">
                        <button type="button" className="clt-name" onClick={() => onOpen(l)}>{l.name?.trim() ? <Highlight text={l.name.trim()} query={searchQuery} /> : L('عميل بدون اسم', 'Unnamed lead')}</button>
                        <AccountBadge status={accountOf(l)} isAr={isAr} />
                        {l.cityOrExpat && l.cityOrExpat !== 'سوهاج' && <Badge tone="info" icon={<Plane size={12} aria-hidden="true" />}>{l.cityOrExpat}</Badge>}
                        <WaitBadge lead={l} now={now} isAr={isAr} />
                      </div>
                      <div className="clt-line clt-sub">
                        <PhoneText leadId={l.id} value={formatPhoneNumber(l.phone || l.whatsapp)} surface="leads" isAr={isAr} render={(t) => <Highlight text={t} query={searchQuery} />} />
                        {(l.phone || l.whatsapp) && <button type="button" className="clt-copy" onClick={() => copyPhone(l)} aria-label={L('نسخ رقم الهاتف', 'Copy phone')} title={L('نسخ رقم الهاتف', 'Copy phone')}><Copy size={13} /></button>}
                        <span className={cx('clt-source', sourceKey === 'ads' && 'is-ads')} title={campaignText || undefined}><SourceIcon size={12} aria-hidden="true" />{source ? L(source.ar, source.en) : ''}</span>
                        {/* The «بدون رد» badge already gives the time for someone still waiting */}
                        {age > 60000 && !(waitingMs(l, now) > 0) && <span>{L(`من ${waitText(age, true)}`, `${waitText(age, false)} ago`)}</span>}
                      </div>
                      {(dupes > 0 || lost || (!compact && (tags.length > 0 || campaignText))) && (
                        <div className="clt-line">
                          {dupes > 0 && <button type="button" className="clt-dupe" onClick={() => onMerge(l)} title={L('نفس الرقم له طلبات تانية. اضغط للدمج، أو افتح الملف تشوف كل طلباته', 'Same phone has other requests. Click to merge')}><CopyPlus size={12} aria-hidden="true" />{L(`نفس العميل · ${dupes + 1} طلبات`, `Same client · ${dupes + 1} requests`)}</button>}
                          {lost && <Badge tone="danger" icon={<Ban size={12} aria-hidden="true" />} title={l.lostNote || ''}>{lost}</Badge>}
                          {!compact && campaignText && <span className="clt-sub">{campaignText}</span>}
                          {!compact && tags.slice(0, 3).map((t) => <Badge key={t}>{t}</Badge>)}
                          {!compact && tags.length > 3 && <Badge title={tags.join(' · ')}>+{tags.length - 3}</Badge>}
                        </div>
                      )}
                    </div>
                  </div>
                </td>

                {columns.requirements && (
                  <td className="clt-ask">
                    {budget && <strong><bdi>{formatBudget(budget, isAr)}</bdi></strong>}
                    <span>{ask}</span>
                    {!compact && notes && <span className="clt-notes" title={notes}>{notes}</span>}
                    {!showSchedule && isViewingLead(l) && <VisitBadge lead={l} now={now} isAr={isAr} />}
                  </td>
                )}

                {showSchedule && <td className="clt-visit">{getLeadVisitDate(l) ? <VisitBadge lead={l} now={now} isAr={isAr} /> : <span className="clt-dim">{L('من غير ميعاد', 'No time set')}</span>}</td>}

                {columns.score && (
                  <td className="clt-score">
                    <span className={cx('clt-pct', score.score >= LEAD_SCORE_HIGH && 'is-high')} title={score.reasons.join(' • ')}>{score.score}%</span>
                    <Pick className={cx('is-temp', temp && `is-${temp}`)}>
                      <select className="ui-select clt-select" value={temp} disabled={!canEdit} onChange={(e) => setTemperature(l, e.target.value)} aria-label={L(`درجة اهتمام ${l.name || 'العميل'}`, `Temperature of ${l.name || 'lead'}`)}>
                        {TEMPERATURES.map(([id, ar, en]) => <option key={id} value={id}>{L(ar, en)}</option>)}
                      </select>
                    </Pick>
                  </td>
                )}

                {columns.status && (
                  <td className="clt-stage">
                    <Pick className="is-stage">
                      <select className="ui-select clt-select" data-triage="stage" value={stage} disabled={!canEdit} onChange={(e) => setStage(l, e.target.value)} aria-label={L(`حالة ${l.name || 'العميل'}`, `Status of ${l.name || 'lead'}`)}>
                        {STAGES.map((st) => <option key={st.value} value={st.value} disabled={(st.value === 'closing' || st.value === 'closed') && !canCloseDeals && l.status !== st.value}>{L(st.ar, st.en)}</option>)}
                      </select>
                    </Pick>
                    {situation && <span className={`clt-situation is-${situation.tone}`}>{situation.label}{situation.at ? ` · ${waitText(now - situation.at, isAr)}` : ''}</span>}
                  </td>
                )}

                {columns.lastOutcome && <td className="clt-outcome">{outcome ? <><strong>{outcome}</strong>{outcomeAt > 0 && <small>{waitText(now - outcomeAt, isAr)}</small>}</> : <span className="clt-dim">—</span>}</td>}

                {columns.nextAction && <td className="clt-follow"><NextStep lead={l} task={nextTaskByLead.get(String(l.id)) || null} now={now} isAr={isAr} onOpen={onOpen} /></td>}

                {columns.agent && (
                  <td className="clt-owner">
                    <Pick>
                      <select className="ui-select clt-select" disabled={!canEdit} value={assigneeValue(l)} onChange={(e) => setOwner(l, e.target.value)} aria-label={L(`المسؤول عن ${l.name || 'العميل'}`, `Owner of ${l.name || 'lead'}`)}>
                        <DeskOptions role={activeRole} current={assigneeValue(l)} lang={lang} people={teamMembers} />
                      </select>
                    </Pick>
                  </td>
                )}

                <td className="clt-acts"><LeadTableRowActions lead={l} isAr={isAr} {...rowActions} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
