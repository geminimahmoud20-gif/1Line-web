import { Ban, Copy, CopyPlus, Plane, AlertTriangle } from 'lucide-react';
import { Avatar, Badge } from '../ui';
import { cx } from '../ui/cx';
import AccountBadge from './AccountBadge';
import LeadTableRowActions from './LeadTableRowActions';
import PhoneText from './PhoneText';
import { Highlight, NextStep, OwnerPick, ReplyBadge, StagePick, StageTrack, VisitBadge, WaitBadge, hasNextStep, waitText } from './leadCells';
import { clientRoleOf } from '../../utils/clientRole';
import { formatBudget } from '../../utils/crmLabels';
import { isOverdue, isSellerLead, isViewingLead, localDayKey, waitingMs } from '../../utils/crmLeadViews';
import { formatPhoneNumber } from '../../utils/crmNoteSanitizer';
import { churnRisk } from '../../utils/churnRisk';

/**
 * One client on a phone or tablet, read top to bottom: who, what they want, where they are and what is next, then the
 * buttons under the thumb. The table's columns choice applies here too.
 */
export default function LeadCard({
  lead: l, facts: f, isAr, now, searchQuery, selected, active, selecting, columns, situation, account, dupes, task,
  onCardClick, onOpen, onPlan, onToggle, onMerge, onCopyPhone, stageProps, ownerProps, rowActions
}) {
  const L = (ar, en) => (isAr ? ar : en);
  const phone = l.phone || l.whatsapp;
  const waiting = waitingMs(l, now) > 0;
  const expat = l.cityOrExpat && l.cityOrExpat !== 'سوهاج' ? l.cityOrExpat : '';
  const viewing = isViewingLead(l);
  // A follow-up gets its own line; with none, a small «حدد متابعة» sits with the badges
  const hasNext = hasNextStep(l, task, now, isAr);
  const risk = churnRisk(l, { hasOpenTask: !!task, now });
  return (
    <article
      data-lead-id={l.id}
      data-stage={l.status || 'new'}
      data-selected={selected || undefined}
      className={cx('lc clt-row', active && 'is-kbd-active', isOverdue(l, localDayKey(now)) && 'is-overdue')}
      aria-current={active ? 'true' : undefined}
      onClick={onCardClick}
    >
      {columns.status && <StageTrack stage={l.status || 'new'} />}
      <header className="lc-head">
        <span className={cx('clt-face', l.temperature && `is-${l.temperature}`)}><Avatar name={f.name || '؟'} size="lg" toned /></span>
        <div className="lc-id">
          <button type="button" className="clt-name" dir="auto" onClick={() => onOpen(l)}>{f.name ? <Highlight text={f.name} query={searchQuery} /> : L('عميل بدون اسم', 'Unnamed lead')}</button>
          <div className="clt-line clt-sub">
            {phone && (
              <span className="lc-phone">
                <PhoneText leadId={l.id} value={formatPhoneNumber(phone)} surface="leads" isAr={isAr} render={(t) => <Highlight text={t} query={searchQuery} />} />
                <button type="button" className="clt-copy" onClick={() => onCopyPhone(l)} aria-label={L('نسخ رقم الهاتف', 'Copy phone')}><Copy size={14} /></button>
              </span>
            )}
            <span className={cx('clt-source', f.sourceKey === 'ads' && 'is-ads')} title={f.campaign || undefined}><f.SourceIcon size={13} aria-hidden="true" />{f.source}</span>
            {f.age > 60000 && !waiting && <span>{L(`من ${waitText(f.age, true)}`, `${waitText(f.age, false)} ago`)}</span>}
          </div>
        </div>
        <label className={cx('lc-check', (selected || selecting) && 'is-on')}>
          <input type="checkbox" checked={selected} onChange={onToggle} aria-label={L(`تحديد ${l.name || 'العميل'}`, `Select ${l.name || 'lead'}`)} />
        </label>
      </header>

      {columns.requirements && (f.budget || f.ask.length > 0) && (
        <p className="lc-ask">
          {f.budget && <strong><bdi>{formatBudget(f.budget, isAr)}</bdi></strong>}
          <span>{f.ask.join(' · ')}</span>
        </p>
      )}

      <div className="lc-tags">
        <WaitBadge lead={l} now={now} isAr={isAr} />
        <ReplyBadge lead={l} now={now} isAr={isAr} />
        {viewing && <VisitBadge lead={l} now={now} isAr={isAr} />}
        <AccountBadge status={account} isAr={isAr} />
        {isSellerLead(l) && <Badge tone={clientRoleOf(l).tone}>{isAr ? clientRoleOf(l).ar : clientRoleOf(l).en}</Badge>}
        {expat && <Badge tone="info" icon={<Plane size={12} aria-hidden="true" />}>{expat}</Badge>}
        {dupes > 0 && <button type="button" className="clt-dupe" onClick={() => onMerge(l)}><CopyPlus size={13} aria-hidden="true" />{L(`نفس العميل · ${dupes + 1} طلبات`, `Same client · ${dupes + 1} requests`)}</button>}
        {risk?.level === 'high' && <Badge tone="danger" icon={<AlertTriangle size={12} aria-hidden="true" />} title={risk.reasons.join(' · ')}>{L('خطر فقدان', 'At risk')}</Badge>}
        {f.lost && <Badge tone="danger" icon={<Ban size={12} aria-hidden="true" />}>{f.lost}</Badge>}
        {columns.status && situation && !waiting && <span className={`clt-situation is-${situation.tone}`}>{situation.label}{situation.at ? ` · ${waitText(now - situation.at, isAr)}` : ''}</span>}
        {columns.nextAction && !hasNext && <NextStep lead={l} task={null} now={now} isAr={isAr} onPlan={onPlan} />}
      </div>

      <div className="lc-state">
        {columns.status && <StagePick lead={l} {...stageProps} />}
        {columns.agent && <OwnerPick lead={l} {...ownerProps} />}
      </div>

      {columns.nextAction && hasNext && <NextStep lead={l} task={task} now={now} isAr={isAr} onPlan={onPlan} />}

      <footer className="lc-acts"><LeadTableRowActions lead={l} isAr={isAr} labels {...rowActions} /></footer>
    </article>
  );
}
