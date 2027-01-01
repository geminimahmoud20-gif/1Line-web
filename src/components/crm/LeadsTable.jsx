import { useEffect, useRef } from 'react';
import { Ban, Copy, CopyPlus, Plane, AlertTriangle } from 'lucide-react';
import { Avatar, Badge, Skeleton } from '../ui';
import { cx } from '../ui/cx';
import AccountBadge from './AccountBadge';
import LeadCard from './LeadCard';
import LeadTableRowActions from './LeadTableRowActions';
import PhoneText from './PhoneText';
import { Highlight, NextStep, OwnerPick, Pick, ReplyBadge, STAGES, StagePick, StageTrack, TEMPERATURES, VisitBadge, WaitBadge, leadFacts, waitText } from './leadCells';
import { useAuth } from '../../context/AuthContext';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { addTask, removeTask } from '../../firebaseLazy';
import { handoffToCrmTask, validateStageTransition } from '../../services/stateMachineEngine';
import { assigneeValue, assignmentUpdates, personFor } from '../../utils/assignees';
import { auditPhoneCopy } from '../../utils/contactAudit';
import { churnRisk } from '../../utils/churnRisk';
import { clientRoleOf } from '../../utils/clientRole';
import { formatBudget } from '../../utils/crmLabels';
import { LEAD_SCORE_HIGH, getLeadVisitDate, isOverdue, isSellerLead, isViewingLead, leadScore, localDayKey, scoreWhy, waitingMs } from '../../utils/crmLeadViews';
import { formatPhoneNumber } from '../../utils/crmNoteSanitizer';
import { leadSituation } from '../../utils/leadSituation';
import { guardStage, lastOutcomeLabel, outcomesOf } from '../../utils/stageGate';
import { saveStageMove } from '../../utils/stageMove';
import { generatePlaybookTasksForStage } from '../../utils/tasks';
import './stage-colors.css';
import './leads-table.css';

const nowIso = () => new Date().toISOString();

/**
 * The clients list: a row per client on a desk screen, a card (LeadCard) on a phone or tablet.
 * A tap on either opens the client file; the stage, temperature and owner change in place.
 */
export default function LeadsTable({
  rows, searching, empty, allSelected, onToggleAll, selectedIds, onToggleOne, columns, showSchedule, compact, now, isAr, lang, searchQuery,
  activeRole, canEdit, canCloseDeals, kbdIndex, setKbdIndex, nextTaskByLead, duplicateIds, listingByLead, accountOf, teamMembers,
  getLocalizedArea, getLocalizedPropertyType, onOpen, onPlan, onMerge, onLost, onBlocked, onUpdateLead, triggerToast, rowActions
}) {
  const L = (ar, en) => (isAr ? ar : en);
  const cards = useMediaQuery('(max-width: 1023px)');
  const { currentUser } = useAuth();
  const latestRows = useRef(rows);
  useEffect(() => { latestRows.current = rows; }, [rows]);

  const setTemperature = (lead, next) => {
    if (!canEdit || !onUpdateLead || next === (lead.temperature || '')) return;
    onUpdateLead(lead.id, { temperature: next, lastActivityAt: nowIso() }, lead.version);
    const [, ar, en] = TEMPERATURES.find(([id]) => id === next);
    triggerToast?.(L(`تم ضبط درجة الاهتمام: ${ar}`, `Temperature: ${en}`), 'info');
  };

  const setStage = async (l, next) => {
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
    if (check.nextTask) updates.latestHandoffTask = check.nextTask;
    const saved = await saveStageMove({
      lead: l, updates, onUpdateLead, addTask, removeTask, latest: (id) => latestRows.current.find((r) => r.id === id),
      tasks: [handoffToCrmTask(check.nextTask, l, currentUser), ...generatePlaybookTasksForStage(l, next, currentUser)]
    });
    if (!saved) return;
    const name = STAGES.find((s) => s.value === next)?.[isAr ? 'ar' : 'en'] || next;
    triggerToast?.(L(`تم تغيير مرحلة (${l.name || 'العميل'}) إلى: ${name}`, `Status changed to ${name}`), 'info', {
      onUndo: async () => {
        if (await saved.undo() === 'moved') triggerToast?.(isAr ? 'العميل اتنقل تاني بعد الخطوة دي. ارجع في آخر نقلة بس.' : 'The client has moved again since. Only the latest move can be undone.', 'error');
      },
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

  const openRow = (l, i) => (e) => {
    // A tap anywhere on the client opens the file; controls keep their own behaviour
    if (e.target.closest('button, a, input, select, label')) return;
    setKbdIndex(i);
    onOpen(l);
  };
  const situationOf = (l) => leadSituation(l, listingByLead.get(String(l.id)) || null);
  const stageProps = { isAr, canEdit, canCloseDeals, onChange: setStage };
  const ownerProps = { isAr, lang, canEdit, role: activeRole, people: teamMembers, onChange: setOwner };

  if (cards) {
    return (
      <div className="lcs" data-kbd="leads">
        {rows.map((l, i) => (
          <LeadCard
            key={l.id}
            lead={l}
            facts={leadFacts(l, { isAr, now, compact: true, getLocalizedArea, getLocalizedPropertyType })}
            isAr={isAr}
            now={now}
            searchQuery={searchQuery}
            selected={selectedIds.includes(l.id)}
            active={i === kbdIndex}
            selecting={selectedIds.length > 0}
            columns={columns}
            situation={situationOf(l)}
            account={accountOf(l)}
            dupes={(duplicateIds.get(l.id) || []).length}
            task={nextTaskByLead.get(String(l.id)) || null}
            onCardClick={openRow(l, i)}
            onOpen={onOpen}
            onPlan={onPlan}
            onToggle={() => onToggleOne(l.id)}
            onMerge={onMerge}
            onCopyPhone={copyPhone}
            stageProps={stageProps}
            ownerProps={ownerProps}
            rowActions={rowActions}
          />
        ))}
      </div>
    );
  }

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
            const f = leadFacts(l, { isAr, now, compact, getLocalizedArea, getLocalizedPropertyType });
            const dupes = (duplicateIds.get(l.id) || []).length;
            const situation = columns.status ? situationOf(l) : null;
            const score = columns.score ? leadScore(l) : null;
            const outcome = columns.lastOutcome ? lastOutcomeLabel(l) : '';
            const outcomeAt = outcome ? outcomesOf(l).at(-1)?.at : 0;
            const waiting = waitingMs(l, now) > 0;
            const risk = churnRisk(l, { hasOpenTask: nextTaskByLead.has(String(l.id)), now });
            return (
              <tr
                key={l.id}
                data-lead-id={l.id}
                data-stage={stage}
                data-selected={selected || undefined}
                className={cx('clt-row', i === kbdIndex && 'is-kbd-active', isOverdue(l, localDayKey(now)) && 'is-overdue')}
                aria-current={i === kbdIndex ? 'true' : undefined}
                onClick={openRow(l, i)}
              >
                <td className="clt-check"><input type="checkbox" checked={selected} onChange={() => onToggleOne(l.id)} aria-label={L(`تحديد ${l.name || 'العميل'}`, `Select ${l.name || 'lead'}`)} /></td>

                <td className="clt-client">
                  <div className="clt-who">
                    <span className={cx('clt-face', temp && `is-${temp}`)}><Avatar name={f.name || '؟'} toned /></span>
                    <div className="clt-who__text">
                      <div className="clt-line">
                        <button type="button" className="clt-name" dir="auto" onClick={() => onOpen(l)}>{f.name ? <Highlight text={f.name} query={searchQuery} /> : L('عميل بدون اسم', 'Unnamed lead')}</button>
                        <AccountBadge status={accountOf(l)} isAr={isAr} />
                        {/* In the mixed "الكل" view a seller/owner row must say so plainly, not read like a buyer's ask */}
                        {isSellerLead(l) && <Badge tone={clientRoleOf(l).tone}>{isAr ? clientRoleOf(l).ar : clientRoleOf(l).en}</Badge>}
                        {risk?.level === 'high' && <Badge tone="danger" icon={<AlertTriangle size={12} aria-hidden="true" />} title={risk.reasons.join(' · ')}>{L('خطر فقدان', 'At risk')}</Badge>}
                        {l.cityOrExpat && l.cityOrExpat !== 'سوهاج' && <Badge tone="info" icon={<Plane size={12} aria-hidden="true" />}>{l.cityOrExpat}</Badge>}
                        <WaitBadge lead={l} now={now} isAr={isAr} />
                        <ReplyBadge lead={l} now={now} isAr={isAr} />
                      </div>
                      <div className="clt-line clt-sub">
                        <PhoneText leadId={l.id} value={formatPhoneNumber(l.phone || l.whatsapp)} surface="leads" isAr={isAr} render={(t) => <Highlight text={t} query={searchQuery} />} />
                        {(l.phone || l.whatsapp) && <button type="button" className="clt-copy" onClick={() => copyPhone(l)} aria-label={L('نسخ رقم الهاتف', 'Copy phone')} title={L('نسخ رقم الهاتف', 'Copy phone')}><Copy size={13} /></button>}
                        <span className={cx('clt-source', f.sourceKey === 'ads' && 'is-ads')} title={f.campaign || undefined}><f.SourceIcon size={12} aria-hidden="true" />{f.source}</span>
                        {/* The «بدون رد» badge already gives the time for someone still waiting */}
                        {f.age > 60000 && !waiting && <span>{L(`من ${waitText(f.age, true)}`, `${waitText(f.age, false)} ago`)}</span>}
                      </div>
                      {(dupes > 0 || f.lost || (!compact && (f.tags.length > 0 || f.campaign))) && (
                        <div className="clt-line">
                          {dupes > 0 && <button type="button" className="clt-dupe" onClick={() => onMerge(l)} title={L('نفس الرقم له طلبات تانية. اضغط للدمج، أو افتح الملف تشوف كل طلباته', 'Same phone has other requests. Click to merge')}><CopyPlus size={12} aria-hidden="true" />{L(`نفس العميل · ${dupes + 1} طلبات`, `Same client · ${dupes + 1} requests`)}</button>}
                          {f.lost && <Badge tone="danger" icon={<Ban size={12} aria-hidden="true" />} title={l.lostNote || ''}>{f.lost}</Badge>}
                          {!compact && f.campaign && <span className="clt-sub">{f.campaign}</span>}
                          {!compact && f.tags.slice(0, 3).map((t) => <Badge key={t}>{t}</Badge>)}
                          {!compact && f.tags.length > 3 && <Badge title={f.tags.join(' · ')}>+{f.tags.length - 3}</Badge>}
                        </div>
                      )}
                    </div>
                  </div>
                </td>

                {columns.requirements && (
                  <td className="clt-ask">
                    {f.budget && <strong><bdi>{formatBudget(f.budget, isAr)}</bdi></strong>}
                    <span className="clt-ask__spec" title={f.ask.join(' · ')}>{f.ask.join(' · ')}</span>
                    {f.notes && <span className="clt-notes" title={f.notes}>{f.notes}</span>}
                    {!showSchedule && isViewingLead(l) && <VisitBadge lead={l} now={now} isAr={isAr} />}
                  </td>
                )}

                {showSchedule && <td className="clt-visit">{getLeadVisitDate(l) ? <VisitBadge lead={l} now={now} isAr={isAr} /> : <span className="clt-dim">{L('من غير ميعاد', 'No time set')}</span>}</td>}

                {columns.score && (
                  <td className="clt-score">
                    <span className={cx('clt-pct', score.score >= LEAD_SCORE_HIGH && 'is-high')} title={scoreWhy(score.parts)}>{score.score}%</span>
                    <Pick className={cx('is-temp', temp && `is-${temp}`)} text={TEMPERATURES.find(([id]) => id === temp)?.[isAr ? 1 : 2] || temp} value={temp} disabled={!canEdit} onChange={(e) => setTemperature(l, e.target.value)} aria-label={L(`درجة اهتمام ${l.name || 'العميل'}`, `Temperature of ${l.name || 'lead'}`)}>
                      {TEMPERATURES.map(([id, ar, en]) => <option key={id} value={id}>{L(ar, en)}</option>)}
                    </Pick>
                  </td>
                )}

                {columns.status && (
                  <td className="clt-stage">
                    <StagePick lead={l} {...stageProps} />
                    <StageTrack stage={stage} />
                    {situation && !waiting && !columns.lastOutcome && <span className={`clt-situation is-${situation.tone}`}>{situation.label}{situation.at ? ` · ${waitText(now - situation.at, isAr)}` : ''}</span>}
                  </td>
                )}

                {columns.lastOutcome && <td className="clt-outcome">{outcome ? <><strong>{outcome}</strong>{outcomeAt > 0 && <small>{waitText(now - outcomeAt, isAr)}</small>}</> : <span className="clt-dim">—</span>}</td>}

                {columns.nextAction && <td className="clt-follow"><NextStep lead={l} task={nextTaskByLead.get(String(l.id)) || null} now={now} isAr={isAr} onPlan={onPlan} /></td>}

                {columns.agent && <td className="clt-owner"><OwnerPick lead={l} {...ownerProps} /></td>}

                <td className="clt-acts"><LeadTableRowActions lead={l} isAr={isAr} {...rowActions} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
