import { useState } from 'react';
import { Phone, MessageSquare, TrendingUp, TrendingDown, ChevronDown } from 'lucide-react';
import { Badge, Button, Meter } from '../../ui';
import PhoneText from '../PhoneText';
import { LEAD_SCORE_HIGH, leadCreatedMs, toMs } from '../../../utils/crmLeadViews';
import { attributionFacts } from '../../../utils/attributionTouches';
import { shortMoney } from '../../../utils/pipelineCards';
import './client-360.css';

const day = (ms, isAr) => (ms ? new Date(ms).toLocaleDateString(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

/**
 * The client at a glance, beside every tab on a desk screen: how to reach them, how serious they look and why,
 * what they did on the platform, where they came from. On a phone everything under the number folds.
 */
export default function ClientSideCard({
  lead, isAr, phoneText, callHref, waHref, onCall, onWhatsApp, holder, score, account, activity, insights,
  historyLoading, missing = [], onFill, onOpenActivity
}) {
  const L = (ar, en) => (isAr ? ar : en);
  const [open, setOpen] = useState(() => typeof window === 'undefined' || window.matchMedia('(min-width: 1000px)').matches);
  const next = toMs(lead.nextFollowUpAt);
  const facts = [
    [L('المسؤول', 'Owner'), holder ? `${holder}${lead.autoAssigned && !(lead.activityLogs || []).some((e) => String(e?.action || '').startsWith('تعيين المسؤول')) ? L(' (توزيع تلقائي)', ' (auto)') : ''}` : L('من غير مسؤول', 'Unassigned')],
    [L('المتابعة الجاية', 'Next follow-up'), next ? day(next, isAr) : L('مش محددة', 'Not set')],
    [L('اتضاف', 'Added'), day(leadCreatedMs(lead), isAr)],
    ...(isAr ? attributionFacts(lead) : [])
  ].filter(([, v]) => v);
  const stats = [
    [activity?.requests || 0, L('طلبات', 'Requests')],
    [insights?.viewed.length || 0, L('عقارات شافها', 'Listings seen')],
    [insights?.favorites || 0, L('في المفضلة', 'Saved')],
    [activity?.downloads.length || 0, L('تحميلات', 'Downloads')]
  ];
  const gap = insights?.gapPct;
  const tags = Array.isArray(lead.tags) ? lead.tags.filter(Boolean) : [];

  return (
    <aside className="c360-side" aria-label={L('العميل باختصار', 'Client at a glance')}>
      <div className="c360-contact">
        <span className="c360-phone"><PhoneText leadId={lead.id} value={phoneText} surface="drawer" isAr={isAr} /></span>
        {callHref && (
          <div className="c360-actions">
            <a href={callHref} onClick={onCall} className="ui-btn ui-btn--primary ui-btn--sm"><Phone size={16} aria-hidden="true" />{L('اتصال', 'Call')}</a>
            <a href={waHref} target="_blank" rel="noopener noreferrer" onClick={onWhatsApp} className="ui-btn ui-btn--secondary ui-btn--sm"><MessageSquare size={16} aria-hidden="true" />{L('واتساب', 'WhatsApp')}</a>
          </div>
        )}
      </div>

      <button type="button" className="c360-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span>{L('العميل باختصار', 'At a glance')}</span>
        <Badge tone={score.score >= LEAD_SCORE_HIGH ? 'success' : 'warning'}>{L('جدية', 'Score')} {score.score}%</Badge>
        <ChevronDown size={16} aria-hidden="true" />
      </button>

      <div className="c360-body" hidden={!open}>
        <section className="c360-sec">
          <Meter value={score.score} tone={score.score >= LEAD_SCORE_HIGH ? 'success' : 'warning'} label={L('الجدية', 'Score')} valueText={`${score.score}%`} />
          {score.parts.length > 0 && <ul className="c360-why">{score.parts.map((p) => <li key={p.why}><span>{p.why}</span><b dir="ltr" className={p.points < 0 ? 'is-minus' : undefined}>{p.points > 0 ? `+${p.points}` : p.points}</b></li>)}</ul>}
          {tags.length > 0 && <div className="c360-tags">{tags.map((t) => <Badge key={t}>{t}</Badge>)}</div>}
        </section>

        <section className="c360-sec">
          <h3>{L('على المنصة', 'On the platform')}</h3>
          <dl className="c360-stats">{stats.map(([n, label]) => <div key={label}><dd>{n}</dd><dt>{label}</dt></div>)}</dl>
          {gap != null && (
            <p className={`c360-gap ${gap > 0 ? 'is-up' : 'is-down'}`}>
              {gap > 0 ? <TrendingUp size={16} aria-hidden="true" /> : <TrendingDown size={16} aria-hidden="true" />}
              <span>{gap > 0
                ? L(`العقارات اللي بيفتحها متوسطها ${shortMoney(insights.avgPrice)}، أعلى من ميزانيته بـ ${gap}%`, `Opens listings averaging ${shortMoney(insights.avgPrice, false)}, ${gap}% above budget`)
                : L(`العقارات اللي بيفتحها متوسطها ${shortMoney(insights.avgPrice)}، أقل من ميزانيته بـ ${Math.abs(gap)}%`, `Opens listings averaging ${shortMoney(insights.avgPrice, false)}, ${Math.abs(gap)}% below budget`)}</span>
            </p>
          )}
          <p className="c360-why">
            {account === 'yes'
              ? (activity?.registeredAt ? L(`سجّل حساب ${day(activity.registeredAt, true)}`, `Registered ${day(activity.registeredAt, false)}`) : L('له حساب على المنصة', 'Has an account'))
              : account === 'no' ? L('مالوش حساب على المنصة', 'No account') : L('مش معروف له حساب ولا لأ', 'Account not checked')}
            {historyLoading && L(' · بنجيب طلباته القديمة…', ' · loading older requests…')}
          </p>
          <Button size="sm" variant="ghost" onClick={onOpenActivity}>{L('كل طلباته ونشاطه', 'All requests and activity')}</Button>
        </section>

        <section className="c360-sec">
          <h3>{L('بيانات الملف', 'File')}</h3>
          <dl className="c360-facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          {missing.length > 0 && (
            <button type="button" className="crm-ld__role-missing" onClick={onFill}>
              {L(`ناقص: ${missing.map((m) => m.ar).join(' · ')}`, `Missing: ${missing.length}`)}
            </button>
          )}
        </section>
      </div>
    </aside>
  );
}
