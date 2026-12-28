import { useMemo, useState } from 'react';
import { Target, Pencil, Check, Users, Building } from 'lucide-react';
import { useGoals } from '../../hooks/useGoals';
import { GOAL_KEYS, SIDES, STATUS_LABEL, goalProgress, goalLeads, myGoalRows } from '../../utils/goals';
import { useReportList } from '../../hooks/useReportList';
import { PLAN_KEYS, yearActuals } from '../../utils/yearPlan';
import { EmptyState } from '../ui';
import ReportListDrawer from './ReportListDrawer';
import ReportNumber from './ReportNumber';
import SideReports from './SideReports';
import './goals-panel.css';
import './performance-report.css';

const num = (n) => Number(n || 0).toLocaleString('en-US');
const keyName = (id, isAr) => { const k = GOAL_KEYS.find((g) => g.id === id); return isAr ? k.ar : k.en; };
const sideIcon = (id) => (id === 'seller' ? Building : Users);

/** One goal: the bar, a marker where the month's pace says it should be, and where it is heading. onOpen(key, name) opens the clients behind it */
function GoalBar({ row, isAr, onOpen }) {
  const L = (ar, en) => (isAr ? ar : en);
  const label = STATUS_LABEL[row.status];
  return (
    <li className={`gl-row is-${row.status}`}>
      <div className="gl-row__top">
        <span>{keyName(row.key, isAr)}</span>
        <b><ReportNumber n={row.actual} label={keyName(row.key, isAr)} onOpen={onOpen && (() => onOpen(row.key, keyName(row.key, isAr)))} /> <small>/ {num(row.target)}</small></b>
      </div>
      <div className="gl-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, row.pct)} aria-label={keyName(row.key, isAr)}>
        <i style={{ width: `${Math.min(100, row.pct)}%` }} />
        {row.status !== 'done' && <em style={{ insetInlineStart: `${Math.min(100, row.expectedPct)}%` }} title={L('المفروض توصله دلوقتي', 'Where the pace says you should be')} />}
      </div>
      <div className="gl-row__meta">
        <span className="gl-chip">{isAr ? label.ar : label.en}</span>
        <span>{row.pct}% {L('من الهدف', 'of the goal')}{row.status !== 'done' && ` · ${L('المتوقع آخر الشهر', 'on track for')} ${num(row.projected)}`}</span>
      </div>
    </li>
  );
}

/** A salesperson's own goals for the month, one block per side that has a target set (nothing when none are set for them) */
export function MyGoals({ leads = [], uid, lang = 'ar' }) {
  const isAr = lang !== 'en';
  const { goals } = useGoals();
  const [now] = useState(() => Date.now());
  const mine = useMemo(() => myGoalRows(leads, goals, uid, now), [leads, goals, uid, now]);
  if (!mine.length) return null;
  return (
    <section className="gl-card" aria-label={isAr ? 'هدفي الشهر ده' : 'My goals this month'}>
      <h3><Target size={18} aria-hidden="true" /> {isAr ? 'هدفي الشهر ده' : 'My goals this month'}</h3>
      {mine.map(({ side, rows }) => {
        const Icon = sideIcon(side.id);
        return (
          <div key={side.id} className="gl-side">
            {mine.length > 1 && <h4 className="gl-side__title"><Icon size={14} aria-hidden="true" /> {isAr ? side.ar : side.en}</h4>}
            <ul className="gl-list">{rows.map((r) => <GoalBar key={r.key} row={r} isAr={isAr} />)}</ul>
          </div>
        );
      })}
    </section>
  );
}

/**
 * The team's goals for the month on the dashboard, split by buyer/seller: each goal's bar and pace, and
 * who is behind it. Nothing but a link to set them when none exist yet.
 */
export function TeamGoals({ leads = [], lang = 'ar', onOpenGoals }) {
  const isAr = lang !== 'en';
  const L = (ar, en) => (isAr ? ar : en);
  const { goals, ready } = useGoals();
  const [now] = useState(() => Date.now());
  const progress = useMemo(() => goalProgress(leads, goals, now), [leads, goals, now]);
  if (!ready) return null;
  const sides = SIDES.map((side) => ({ side, ...progress[side.id] })).filter((s) => s.team.length || s.people.some((p) => p.rows.some((r) => r.status === 'behind')));
  if (!sides.length) {
    return onOpenGoals ? (
      <section className="gl-card" aria-label={L('هدف الشهر', 'Goals this month')}>
        <h3><Target size={18} aria-hidden="true" /> {L('هدف الشهر', 'Goals this month')}</h3>
        <p className="gl-empty">{L('لسه مفيش هدف متحدد للشهر ده.', 'No goal is set for this month yet.')} <button type="button" className="gl-link" onClick={onOpenGoals}>{L('حدّد الهدف', 'Set the goals')}</button></p>
      </section>
    ) : null;
  }
  return (
    <section className="gl-card" aria-label={L('هدف الشهر', 'Goals this month')}>
      <h3><Target size={18} aria-hidden="true" /> {L('هدف الشهر', 'Goals this month')}</h3>
      {sides.map(({ side, team, people }) => {
        const Icon = sideIcon(side.id);
        const behind = people.filter((p) => p.rows.some((r) => r.status === 'behind'));
        return (
          <div key={side.id} className="gl-side">
            <h4 className="gl-side__title"><Icon size={14} aria-hidden="true" /> {isAr ? side.ar : side.en}</h4>
            {team.length > 0 && <ul className="gl-list">{team.map((r) => <GoalBar key={r.key} row={r} isAr={isAr} />)}</ul>}
            {behind.length > 0 && (
              <p className="gl-behind">
                {L('متأخرين عن الإيقاع', 'Behind pace')}: {behind.map((p) => p.name || L('بدون اسم', 'unnamed')).join('، ')}
              </p>
            )}
          </div>
        );
      })}
      {onOpenGoals && <p className="gl-note"><button type="button" className="gl-link" onClick={onOpenGoals}>{L('التفاصيل', 'Details')}</button></p>}
    </section>
  );
}

/** The goals editor: each side's team target, then each person's (collapsed), for both buyer and seller */
function Editor({ goals, people, isAr, onSave, onCancel, saving }) {
  const L = (ar, en) => (isAr ? ar : en);
  const [draft, setDraft] = useState(() => ({
    team: Object.fromEntries(SIDES.map((s) => [s.id, { ...(goals.team?.[s.id] || {}) }])),
    people: Object.fromEntries(Object.entries(goals.people).map(([u, t]) => [u, Object.fromEntries(SIDES.map((s) => [s.id, { ...(t?.[s.id] || {}) }]))]))
  }));
  const setTeam = (sideId, k, v) => setDraft((d) => ({ ...d, team: { ...d.team, [sideId]: { ...d.team[sideId], [k]: v } } }));
  const setPerson = (uid, sideId, k, v) => setDraft((d) => ({
    ...d,
    people: { ...d.people, [uid]: { ...(d.people[uid] || {}), [sideId]: { ...(d.people[uid]?.[sideId] || {}), [k]: v } } }
  }));
  const field = (value, onChange, id) => (
    <label key={id}><span>{keyName(id, isAr)}</span><input type="text" inputMode="numeric" value={value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder="—" /></label>
  );
  const save = () => {
    // capacity isn't split by side; carry each person's existing capacity through untouched
    const peopleOut = Object.fromEntries(Object.entries(draft.people).map(([uid, sidesVal]) => [uid, { ...sidesVal, ...(goals.people[uid]?.capacity ? { capacity: goals.people[uid].capacity } : {}) }]));
    // keep what this form does not edit: capacity, the year plan and the daily contact target
    const { buyer: _buyer, seller: _seller, ...kept } = goals.team || {};
    onSave({ team: { ...draft.team, ...kept }, people: peopleOut });
  };
  return (
    <div className="gl-editor">
      {SIDES.map((side) => {
        const Icon = sideIcon(side.id);
        return (
          <div key={side.id} className="gl-side">
            <h4 className="gl-side__title"><Icon size={14} aria-hidden="true" /> {L('هدف الفريق كله (شهريًا) — ', 'Team goals (monthly) — ') + (isAr ? side.ar : side.en)}</h4>
            <div className="gl-fields">{GOAL_KEYS.map((k) => field(draft.team[side.id][k.id], (v) => setTeam(side.id, k.id, v), k.id))}</div>
          </div>
        );
      })}
      <h4>{L('هدف كل بياع', 'Per salesperson')}</h4>
      {people.length === 0 && <p className="gl-note">{L('مفيش أعضاء فريق متسجلين.', 'No team members yet.')}</p>}
      {people.map((p) => (
        <details key={p.uid} className="gl-person">
          <summary>{p.name || p.uid.slice(0, 6)}{SIDES.some((s) => Object.keys(draft.people[p.uid]?.[s.id] || {}).some((k) => draft.people[p.uid][s.id][k])) ? ' •' : ''}</summary>
          {SIDES.map((side) => {
            const Icon = sideIcon(side.id);
            return (
              <div key={side.id} className="gl-side">
                <h5 className="gl-side__title"><Icon size={13} aria-hidden="true" /> {isAr ? side.ar : side.en}</h5>
                <div className="gl-fields">{GOAL_KEYS.map((k) => field(draft.people[p.uid]?.[side.id]?.[k.id], (v) => setPerson(p.uid, side.id, k.id, v), k.id))}</div>
              </div>
            );
          })}
        </details>
      ))}
      <p className="gl-note">{L('الهدف بيتكرر كل شهر. سيب الخانة فاضية لو مفيش هدف.', 'Goals repeat every month. Leave a field empty for no goal.')}</p>
      <div className="gl-actions">
        <button type="button" className="gl-btn gl-btn--primary" onClick={save} disabled={saving}><Check size={16} aria-hidden="true" /> {saving ? L('بيحفظ…', 'Saving…') : L('حفظ الأهداف', 'Save goals')}</button>
        <button type="button" className="gl-btn" onClick={onCancel} disabled={saving}>{L('إلغاء', 'Cancel')}</button>
      </div>
    </div>
  );
}

/** «الأهداف»: this month's team and per-person goals against the pace, split buyer/seller; managers edit them */
export default function GoalsPanel({ side: openSide, onSide, leads = [], members = [], me, canManage = false, lang = 'ar', onOpenLead, triggerToast }) {
  const isAr = lang !== 'en';
  const L = (ar, en) => (isAr ? ar : en);
  const drawer = useReportList();
  const { goals, ready, save } = useGoals();
  const [now] = useState(() => Date.now());
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const progress = useMemo(() => goalProgress(leads, goals, now), [leads, goals, now]);
  const monthName = new Date(`${progress.win.from}T12:00:00Z`).toLocaleDateString('ar-EG-u-nu-latn', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const people = useMemo(() => {
    const byUid = new Map(members.filter((m) => m.uid).map((m) => [m.uid, { uid: m.uid, name: m.name || m.email || '' }]));
    for (const side of SIDES) for (const p of progress[side.id].people) if (!byUid.has(p.uid)) byUid.set(p.uid, { uid: p.uid, name: p.name });
    return [...byUid.values()];
  }, [members, progress]);
  const planYear = progress.win.from.slice(0, 4);
  const planMonth = Number(progress.win.from.slice(5, 7)) - 1;
  const plan = goals.team?.plan?.[planYear];
  const done = useMemo(() => (plan ? yearActuals(leads, Number(planYear)) : null), [plan, leads, planYear]);
  const hasGoals = SIDES.some((s) => progress[s.id].team.length > 0 || progress[s.id].people.length > 0);

  const onSave = async (draft) => {
    setSaving(true);
    const ok = await save(draft, me?.uid);
    setSaving(false);
    if (ok) { setEditing(false); triggerToast?.(L('اتحفظت الأهداف', 'Goals saved'), 'success'); } else triggerToast?.(L('الأهداف ماتحفظتش. حدّث الصفحة وجرّب تاني (أو محتاج صلاحية مدير مبيعات).', 'Not saved. Needs a sales manager.'), 'error');
  };

  return (
    <section className="gl-panel">
      <header className="gl-head">
        <div>
          <h3><Target size={20} aria-hidden="true" /> {L('أهداف', 'Goals')} {monthName}</h3>
          <p>{L(`النهارده يوم ${progress.win.day} من ${progress.win.days} — يعني المفروض تكون وصلت لحوالي ${Math.round((progress.win.day / progress.win.days) * 100)}% من كل هدف.`, `Day ${progress.win.day} of ${progress.win.days}.`)}</p>
        </div>
        {canManage && !editing && <button type="button" className="gl-btn" onClick={() => setEditing(true)}><Pencil size={16} aria-hidden="true" /> {hasGoals ? L('تعديل الأهداف', 'Edit goals') : L('حدد الأهداف', 'Set goals')}</button>}
      </header>

      {plan && (
        <p className="gl-note">
          {L('من خطة السنة، مطلوب الشهر ده: ', 'From the year plan, this month: ')}
          {PLAN_KEYS.filter((k) => plan[k.id]).map((k) => `${isAr ? k.ar : k.en} ${num(done[k.id][planMonth])} ${L('من', 'of')} ${num(plan[k.id][planMonth])}`).join(' · ')}
        </p>
      )}

      {editing && <Editor goals={goals} people={people} isAr={isAr} onSave={onSave} onCancel={() => setEditing(false)} saving={saving} />}

      {!editing && !hasGoals && ready && (
        <EmptyState title={L('لسه مفيش أهداف للشهر', 'No goals set yet')} description={canManage ? L('دوس «حدد الأهداف» وحط هدف للفريق ولكل بياع، لعملاء الشراء وعروض البيع كل واحد لوحده.', 'Press "Set goals".') : L('المدير هيحدد الأهداف.', 'A manager will set them.')} />
      )}

      {!editing && hasGoals && <SideReports side={openSide} onSide={onSide} isAr={isAr}>{(s) => {
        const { team, people: sidePeople } = progress[s.id];
        const opener = (who, uid) => (key, name) => drawer.show(`${who}: ${name}`, goalLeads(leads, s.id, key, { uid, now }));
        const nameOf = (p) => p.name || people.find((x) => x.uid === p.uid)?.name || p.uid.slice(0, 6);
        if (!team.length && !sidePeople.length) return <EmptyState title={L('لسه مفيش أهداف للقسم ده', 'No goals for this side yet')} />;
        return (
          <>
            {team.length > 0 && (
              <div className="gl-card">
                <h4>{L('الفريق كله', 'Whole team')}</h4>
                <ul className="gl-list">{team.map((r) => <GoalBar key={r.key} row={r} isAr={isAr} onOpen={opener(L('الفريق كله', 'Whole team'))} />)}</ul>
              </div>
            )}
            {sidePeople.filter((p) => p.rows.length).map((p) => (
              <div key={p.uid} className="gl-card">
                <h4>{nameOf(p)}</h4>
                <ul className="gl-list">{p.rows.map((r) => <GoalBar key={r.key} row={r} isAr={isAr} onOpen={opener(nameOf(p), p.uid)} />)}</ul>
              </div>
            ))}
          </>
        );
      }}</SideReports>}
      <ReportListDrawer list={drawer.list} leads={leads} onClose={drawer.close} onOpenLead={onOpenLead} isAr={isAr} />
    </section>
  );
}
