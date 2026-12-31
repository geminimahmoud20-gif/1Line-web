import { useEffect, useMemo, useState } from 'react';
import { loadSettings, saveSettings, addTaskWithId } from '../../firebaseLazy';
import { listTeamMembers } from '../../firebaseService';
import { useTasks } from '../../hooks/useTasks';
import { useAuth } from '../../context/AuthContext';
import { sellersOf, chooseSeller, ownerFields, loadOf, OPEN_STAGES } from '../../../api/_assign-core.js';
import { routeLeadAutomatically } from '../../utils/leadRoutingEngine';
import { cadenceTasks } from '../../utils/followUpCadence';
import { isUnassigned } from '../../utils/crmLeadViews';
import { Badge, Button, useConfirm, RollingText } from '../ui';
import './automation.css';
import CadenceEditor from './CadenceEditor';
import StageRulesTable from './StageRulesTable';

const formatRunTime = (iso, isAr) => {
  if (!iso) return isAr ? 'لم يتم التشغيل بعد' : 'Not run yet';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return isAr ? 'غير معروف' : 'Unknown';
  return d.toLocaleString(isAr ? 'ar-EG' : 'en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
};

/**
 * Automation that really runs:
 *  • Staff alerts are sent by the server (api/notify) when a visitor submits a request;
 *    this card explains where they are configured.
 *  • "Distribute now" assigns the open, unassigned leads with the same routing rules a new
 *    website lead gets (VIP / commercial / area keywords / round-robin), picks the lightest-load
 *    salesperson on that team via chooseSeller, saves each one, and creates follow-up cadence
 *    tasks with deterministic IDs (addTaskWithId) when enabled.
 *  • "Create missing follow-ups" backfills cadence tasks for assigned open leads that have no tasks yet.
 */
export default function AutomationTab({ isAr, leads = [], onUpdateLead, triggerToast }) {
  const confirm = useConfirm();
  const { currentUser } = useAuth();
  const { tasks } = useTasks();
  const [running, setRunning] = useState(false);
  const [backfilling, setBackfilling] = useState(false);
  const pending = useMemo(() => leads.filter(isUnassigned), [leads]);

  const [autoAssign, setAutoAssign] = useState(null);
  const [cadence, setCadence] = useState(null);
  const [reassign, setReassign] = useState(null);
  const [settings, setSettings] = useState(null); // settings/automation as saved: the follow-up steps
  const [lastRun, setLastRun] = useState(null);
  const [members, setMembers] = useState([]);
  const [teams, setTeams] = useState([]);

  useEffect(() => {
    let alive = true;
    loadSettings('automation')
      .then((s) => {
        if (!alive) return;
        setSettings(s || {});
        setAutoAssign(s?.autoAssign !== false);
        setCadence(s?.cadence !== false);
        setReassign(s?.reassignUnanswered === true);
        if (s?.lastManualRunAt) {
          setLastRun({
            at: s.lastManualRunAt,
            assigned: Number(s.lastManualAssigned || 0),
            tasks: Number(s.lastManualTasksCreated || 0)
          });
        }
      })
      .catch(() => {
        if (!alive) return;
        setAutoAssign(true);
        setCadence(true);
        setReassign(false);
      });

    loadSettings('access')
      .then((cfg) => {
        if (alive && Array.isArray(cfg?.teams)) setTeams(cfg.teams);
      })
      .catch(() => {});

    listTeamMembers()
      .then((r) => {
        if (alive && r?.ok && Array.isArray(r.members)) setMembers(r.members);
      })
      .catch(() => {});

    return () => { alive = false; };
  }, []);

  const sellers = useMemo(() => sellersOf(members), [members]);
  const sellerCount = members.length ? sellers.length : null;

  // Open assigned leads that currently have zero tasks in crm_tasks
  const needingCadence = useMemo(() => {
    const withTask = new Set((tasks || []).map((t) => t.leadId).filter(Boolean));
    return leads.filter(
      (l) => l && l.id && !l.isArchived && l.ownerUid && OPEN_STAGES.includes(l.status || 'new') && !withTask.has(l.id)
    );
  }, [leads, tasks]);

  const toggleReassign = async () => {
    const next = !reassign;
    setReassign(next);
    if (!(await saveSettings('automation', { reassignUnanswered: next }))) {
      setReassign(!next);
      triggerToast(isAr ? 'مقدرناش نحفظ الإعداد' : 'Could not save the setting', 'error');
    }
  };

  const toggleCadence = async () => {
    const next = !cadence;
    setCadence(next);
    if (!(await saveSettings('automation', { cadence: next }))) {
      setCadence(!next);
      triggerToast(isAr ? 'مقدرناش نحفظ الإعداد' : 'Could not save the setting', 'error');
    }
  };

  const saveSteps = async (fields) => {
    const ok = await saveSettings('automation', fields);
    if (ok) setSettings((s) => ({ ...s, ...fields }));
    triggerToast(ok ? (isAr ? 'اتحفظت' : 'Saved') : (isAr ? 'مقدرناش نحفظ الإعداد' : 'Could not save the setting'), ok ? 'success' : 'error');
    return ok;
  };

  const toggleAutoAssign = async () => {
    const next = !autoAssign;
    setAutoAssign(next);
    const saved = await saveSettings('automation', { autoAssign: next });
    if (!saved) {
      setAutoAssign(!next);
      triggerToast(isAr ? 'مقدرناش نحفظ الإعداد' : 'Could not save the setting', 'error');
    }
  };

  const buildSellerLoads = (sourceLeads) => {
    const stats = {};
    for (const l of sourceLeads) {
      if (!l || l.isArchived || !l.ownerUid) continue;
      const st = l.status || 'new';
      if (!OPEN_STAGES.includes(st)) continue;
      const cur = stats[l.ownerUid] || { open: 0, fresh: 0 };
      cur.open += 1;
      if (st === 'new' && !l.firstContactedAt) cur.fresh += 1;
      stats[l.ownerUid] = cur;
    }
    const counts = {};
    for (const s of sellers) {
      counts[s.uid] = loadOf(stats[s.uid]);
    }
    return counts;
  };

  const distributeNow = async () => {
    if (!onUpdateLead || pending.length === 0) return;
    const ok = await confirm({
      message: isAr
        ? `توزيع ${pending.length} عميل غير مُسند على الفرق${autoAssign !== false && sellers.length ? ' والبياعين' : ''} حسب قواعد التوزيع؟ كل عميل هيتسجل عليه الفريق وسبب التوزيع${cadence !== false ? ' ومهام المتابعة التلقائية' : ''}.`
        : `Assign ${pending.length} unassigned leads to teams${autoAssign !== false && sellers.length ? ' and salespeople' : ''} using the routing rules?`,
      tone: 'danger'
    });
    if (!ok) return;

    setRunning(true);
    let working = [...leads];
    const counts = buildSellerLoads(working);
    const perTeam = {};
    let tasksCreated = 0;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const createdBy = currentUser?.uid || 'automation';

    for (const lead of pending) {
      const routed = routeLeadAutomatically({ ...lead, assignedTo: 'Unassigned' }, working);
      if (!routed.assignedTo || routed.assignedTo === 'Unassigned') continue;

      const seller = autoAssign !== false && sellers.length > 0
        ? chooseSeller({ ...lead, assignedTo: routed.assignedTo }, sellers, counts, teams)
        : null;

      const patch = {
        assignedTo: routed.assignedTo,
        routingReason_ar: routed.routingReason_ar,
        routingReason_en: routed.routingReason_en,
        lastActivityAt: nowIso,
        ...(seller ? ownerFields(seller, routed, nowIso) : {})
      };

      let updated = true;
      try {
        const res = await Promise.resolve(onUpdateLead(lead.id, patch, lead.version));
        if (res === false) updated = false;
      } catch {
        updated = false;
      }
      if (!updated) continue;

      if (seller) {
        counts[seller.uid] = (counts[seller.uid] || 0) + 3; // 1 open + 2 fresh weight
      }

      if (cadence !== false && seller?.uid) {
        const sellerObj = {
          uid: seller.uid,
          name: seller.name || (seller.email ? seller.email.split('@')[0] : '') || seller.uid
        };
        const generated = cadenceTasks({ lead, seller: sellerObj, now: nowMs, createdBy, settings });
        for (const { id, task } of generated) {
          const saved = await addTaskWithId(id, task).catch(() => false);
          if (saved) tasksCreated += 1;
        }
      }

      working = working.map((l) => (l.id === lead.id ? { ...l, ...patch } : l));
      perTeam[patch.assignedTo] = (perTeam[patch.assignedTo] || 0) + 1;
    }

    const done = Object.values(perTeam).reduce((a, b) => a + b, 0);
    if (done > 0) {
      const runInfo = { at: nowIso, assigned: done, tasks: tasksCreated };
      setLastRun(runInfo);
      saveSettings('automation', {
        lastManualRunAt: nowIso,
        lastManualAssigned: done,
        lastManualTasksCreated: tasksCreated
      }).catch(() => {});
    }

    setRunning(false);
    const summary = Object.entries(perTeam).map(([team, n]) => `${team}: ${n}`).join(' • ');
    triggerToast(
      done
        ? (isAr
            ? `اتوزع ${done} عميل (${summary})${tasksCreated ? ` + ${tasksCreated} مهمة متابعة` : ''}`
            : `Assigned ${done} leads (${summary})${tasksCreated ? ` + ${tasksCreated} follow-up tasks` : ''}`)
        : (isAr ? 'مفيش فريق نشط ينفع يستلم (راجع الفرق في الصلاحيات)' : 'No active team can take them (check teams)'),
      done ? 'success' : 'info'
    );
  };

  const backfillCadence = async () => {
    if (needingCadence.length === 0 || cadence === false) return;
    setBackfilling(true);
    let created = 0;
    const nowMs = Date.now();
    const createdBy = currentUser?.uid || 'automation';

    for (const l of needingCadence) {
      const seller = { uid: l.ownerUid, name: l.ownerName || l.claimedBy || '' };
      const generated = cadenceTasks({ lead: l, seller, now: nowMs, createdBy, settings });
      for (const { id, task } of generated) {
        const saved = await addTaskWithId(id, task).catch(() => false);
        if (saved) created += 1;
      }
    }

    setBackfilling(false);
    triggerToast(
      created
        ? (isAr ? `اتنشأت ${created} مهمة متابعة تلقائية لـ ${needingCadence.length} عميل` : `Created ${created} follow-up tasks for ${needingCadence.length} leads`)
        : (isAr ? 'مفيش مهام جديدة اتضافت' : 'No new tasks were added'),
      created ? 'success' : 'info'
    );
  };

  return (
    <div className="crm-table-container">
      <h3>{isAr ? 'الأتمتة والتنبيهات' : 'Automation & alerts'}</h3>
      <p className="crm-auto-sub">
        {isAr ? 'اللي بيشتغل لوحده في المنظومة، وحالة التشغيل الفعلي.' : 'What runs automatically, and live operational status.'}
      </p>

      <div className="crm-auto-kpis">
        <div className="crm-auto-kpi">
          <span className="crm-auto-kpi__label">{isAr ? 'عملاء غير مُسندين' : 'Unassigned leads'}</span>
          <strong className="crm-auto-kpi__val"><RollingText text={pending.length} /></strong>
        </div>
        <div className="crm-auto-kpi">
          <span className="crm-auto-kpi__label">{isAr ? 'بياعين في التوزيع' : 'Sellers in rotation'}</span>
          <strong className="crm-auto-kpi__val">{sellerCount == null ? '—' : <RollingText text={sellerCount} />}</strong>
        </div>
        <div className="crm-auto-kpi">
          <span className="crm-auto-kpi__label">{isAr ? 'عملاء بدون مهام متابعة' : 'Leads without tasks'}</span>
          <strong className="crm-auto-kpi__val"><RollingText text={needingCadence.length} /></strong>
        </div>
        <div className="crm-auto-kpi">
          <span className="crm-auto-kpi__label">{isAr ? 'آخر توزيع يدوي' : 'Last manual run'}</span>
          <strong className="crm-auto-kpi__val">{formatRunTime(lastRun?.at, isAr)}</strong>
        </div>
      </div>

      <div className="crm-auto-grid">
        <div className="crm-auto-card">
          <div className="crm-auto-card__head">
            <h4 className="crm-auto-card__title">
              {isAr ? 'تنبيه واتساب للفريق عند كل طلب جديد' : 'WhatsApp alert on every new request'}
            </h4>
            <Badge tone="info">{isAr ? 'على الخادم' : 'Server-side'}</Badge>
          </div>
          <p className="crm-auto-card__desc">
            {isAr
              ? 'السيرفر بيبعت رسالة لرقم الإدارة أول ما زائر يسجّل طلب: نوع الطلب والمنطقة ورابط الطلب في الـ CRM، من غير رقم العميل. بيشتغل لما يكون FIREBASE_SERVICE_ACCOUNT ومتغيرات WHATSAPP_* متسجلين في Vercel. وجوه الـ CRM فيه صوت وإشعار على الجهاز لكل عميل جديد.'
              : 'The server messages the management number when a visitor submits a request (type, area and a CRM link, never the client phone). Needs FIREBASE_SERVICE_ACCOUNT and WHATSAPP_* in Vercel. The CRM also plays a sound and shows a desktop notification.'}
          </p>
        </div>

        <div className="crm-auto-card">
          <div className="crm-auto-card__head">
            <h4 className="crm-auto-card__title">
              {isAr ? 'التوزيع التلقائي وجدول المتابعة' : 'Automatic routing & follow-up cadence'}
            </h4>
            <Badge tone={autoAssign !== false ? 'success' : 'neutral'}>
              {autoAssign !== false ? (isAr ? 'مفعّل' : 'Active') : (isAr ? 'متوقف' : 'Paused')}
            </Badge>
          </div>
          <p className="crm-auto-card__desc">
            {isAr
              ? 'كل عميل جديد من الموقع بيتوزع لوحده: ميزانية 5 مليون أو أكتر للـ VIP، والتجاري لفريقه، وبعدين حسب كلمات المنطقة، والباقي بالدور على الأقل حِملاً. القواعد والفرق بتتظبط من شاشة الصلاحيات.'
              : 'Every new website lead is routed automatically: 5M+ budgets to VIP, commercial to its team, then area keywords, then lightest-load round-robin.'}
          </p>
          <div className="crm-auto-assign">
            <label className="crm-auto-assign__row">
              <input type="checkbox" checked={autoAssign !== false} disabled={autoAssign === null} onChange={toggleAutoAssign} />
              <span>{isAr ? 'وزّع كل عميل جديد من الموقع على بياع بالاسم (الأقل عملاء مفتوحين في فريقه)' : 'Give each new website client to a salesperson by name (fewest open clients on their team)'}</span>
            </label>
            {sellerCount === 0 && (
              <p className="crm-auto-assign__warn" role="alert">
                {isAr ? 'مفيش بياعين بحسابات على فرق (دور يقدر يعدّل العملاء ومش مدير)، فالتوزيع على البياعين مش هيشتغل. ضيف بياعين من الفريق والصلاحيات.' : 'No salespeople with an account on a team, so assigning to a person will not run. Add some in Team & roles.'}
              </p>
            )}
            <label className="crm-auto-assign__row">
              <input type="checkbox" checked={cadence !== false} disabled={cadence === null} onChange={toggleCadence} />
              <span>{isAr ? 'اعمل للمسؤول عن كل عميل جديد مهام متابعة لوحدها، بالخطوات اللي تحت' : 'Give the owner of each new client follow-up tasks, with the steps below'}</span>
            </label>
            <label className="crm-auto-assign__row">
              <input type="checkbox" checked={reassign === true} disabled={reassign === null} onChange={toggleReassign} />
              <span>{isAr ? 'لو عميل اتوزّع تلقائي ومحدش رد عليه خلال ١٥ دقيقة من مواعيد العمل، حوّله مرة واحدة لبياع تاني وسجّل السبب في ملفه' : 'If an auto-assigned client is not answered in 15 minutes of office hours, move it once to another salesperson and log why'}</span>
            </label>
            {sellerCount > 0 && (
              <p className="crm-auto-assign__note">
                {isAr ? `${sellerCount} بياع في التوزيع. بيتسجّل كل توزيع في سجل المراجعة.` : `${sellerCount} salespeople in rotation. Each assignment is in the audit log.`}
              </p>
            )}
          </div>

          {lastRun && (
            <p className="crm-auto-meta">
              {isAr
                ? `آخر توزيع يدوي (${formatRunTime(lastRun.at, true)}): تم توزيع ${lastRun.assigned} عميل وإنشاء ${lastRun.tasks} مهمة متابعة.`
                : `Last manual run (${formatRunTime(lastRun.at, false)}): ${lastRun.assigned} leads assigned, ${lastRun.tasks} tasks created.`}
            </p>
          )}

          <div className="crm-auto-actions">
            <Button type="button" onClick={distributeNow} disabled={running || !onUpdateLead || pending.length === 0}>
              {running
                ? (isAr ? 'جاري التوزيع...' : 'Assigning...')
                : pending.length === 0
                  ? (isAr ? 'مفيش عملاء غير مُسندين' : 'No unassigned leads')
                  : (isAr ? `وزّع ${pending.length} عميل غير مُسند دلوقتي` : `Assign ${pending.length} unassigned leads now`)}
            </Button>

            {cadence !== false && needingCadence.length > 0 && (
              <Button type="button" variant="secondary" onClick={backfillCadence} disabled={backfilling}>
                {backfilling
                  ? (isAr ? 'جاري الإنشاء...' : 'Creating...')
                  : (isAr ? `أنشئ مهام متابعة لـ ${needingCadence.length} عميل` : `Create follow-ups for ${needingCadence.length} leads`)}
              </Button>
            )}
          </div>
        </div>
      </div>
      {settings && cadence !== false && (
        <section className="crm-auto-card crm-auto-steps" aria-labelledby="cad-steps">
          <h4 id="cad-steps" className="crm-auto-card__title">{isAr ? 'خطوات المتابعة' : 'Follow-up steps'}</h4>
          <CadenceEditor isAr={isAr} settings={settings} onSave={saveSteps} />
          <label className="crm-auto-assign__row">
            <input type="checkbox" checked={settings.cadenceStop !== false} onChange={() => saveSteps({ cadenceStop: settings.cadenceStop === false })} />
            <span>{isAr ? 'اقفل باقي الخطوات لوحدها لما العميل يرد: يبعت واتساب بعد ما كلمناه، أو يتسجّل إن حد وصله. «لم يرد» مش بتقفلها.' : 'Close the remaining steps once the client answers: a WhatsApp after we contacted them, or a logged result that reached them. “No answer” does not.'}</span>
          </label>
        </section>
      )}
      <StageRulesTable isAr={isAr} />
    </div>
  );
}
