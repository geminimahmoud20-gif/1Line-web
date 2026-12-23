import { useEffect, useState } from 'react';
import { loadSettings, saveSettings, addTask } from '../../firebaseLazy';
import { listTeamMembers } from '../../firebaseService';
import { sellersOf } from '../../../api/_assign-core.js';
import { routeLeadAutomatically } from '../../utils/leadRoutingEngine';
import { cadenceTasks } from '../../utils/followUpCadence';
import { isUnassigned } from '../../utils/crmLeadViews';
import { Badge, Button, useConfirm } from '../ui';
import './automation.css';
import StageRulesTable from './StageRulesTable';

/**
 * Automation that really runs:
 *  • Staff alerts are sent by the server (api/notify) when a visitor submits a request;
 *    this card explains where they are configured.
 *  • "Distribute now" assigns the open, unassigned leads with the same routing rules a new
 *    website lead gets (VIP / commercial / area keywords / round-robin), saves each one, and
 *    creates follow-up cadence tasks when enabled.
 */
export default function AutomationTab({ isAr, leads = [], onUpdateLead, triggerToast }) {
  const confirm = useConfirm();
  const [running, setRunning] = useState(false);
  const pending = leads.filter(isUnassigned);

  // «توزيع تلقائي على البياعين» (api/assign.js): on unless settings/automation says autoAssign: false
  const [autoAssign, setAutoAssign] = useState(null);
  const [sellerCount, setSellerCount] = useState(null);
  useEffect(() => {
    let alive = true;
    loadSettings('automation').then((s) => { if (alive) setAutoAssign(s?.autoAssign !== false); }).catch(() => alive && setAutoAssign(true));
    listTeamMembers().then((r) => { if (alive && r?.ok && Array.isArray(r.members)) setSellerCount(sellersOf(r.members).length); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  // «متابعة تلقائية»: the first week's tasks for the new owner (api/assign.js), on unless cadence: false
  const [cadence, setCadence] = useState(null);
  useEffect(() => {
    let alive = true;
    loadSettings('automation').then((s) => { if (alive) setCadence(s?.cadence !== false); }).catch(() => alive && setCadence(true));
    return () => { alive = false; };
  }, []);

  // «تحويل تلقائي»: an auto-assigned client nobody answers in 15 minutes moves once to someone else (scripts/reassign-unanswered.mjs).
  const [reassign, setReassign] = useState(null);
  useEffect(() => {
    let alive = true;
    loadSettings('automation').then((s) => { if (alive) setReassign(s?.reassignUnanswered === true); }).catch(() => alive && setReassign(false));
    return () => { alive = false; };
  }, []);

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
  const toggleAutoAssign = async () => {
    const next = !autoAssign;
    setAutoAssign(next);
    const saved = await saveSettings('automation', { autoAssign: next });
    if (!saved) {
      setAutoAssign(!next);
      triggerToast(isAr ? 'مقدرناش نحفظ الإعداد' : 'Could not save the setting', 'error');
    }
  };

  const distributeNow = async () => {
    if (!onUpdateLead || pending.length === 0) return;
    const ok = await confirm({ message: isAr
      ? `توزيع ${pending.length} عميل غير مُسند على الفرق حسب قواعد التوزيع؟ كل عميل هيتسجل عليه الفريق وسبب التوزيع${cadence !== false ? ' ومهام المتابعة التلقائية' : ''}.`
      : `Assign ${pending.length} unassigned leads to teams using the routing rules?`, tone: 'danger' });
    if (!ok) return;
    setRunning(true);
    let working = [...leads];
    const perTeam = {};
    const nowIso = new Date().toISOString();
    for (const lead of pending) {
      const routed = routeLeadAutomatically({ ...lead, assignedTo: 'Unassigned' }, working);
      if (!routed.assignedTo || routed.assignedTo === 'Unassigned') continue;
      onUpdateLead(lead.id, {
        assignedTo: routed.assignedTo,
        routingReason_ar: routed.routingReason_ar,
        routingReason_en: routed.routingReason_en,
        lastActivityAt: nowIso
      });
      if (cadence !== false) {
        const tasks = cadenceTasks({
          leadId: lead.id,
          leadName: lead.name || (isAr ? 'عميل جديد' : 'New client'),
          ownerName: routed.assignedTo,
          now: Date.now()
        });
        for (const t of tasks) {
          addTask(t).catch(() => {});
        }
      }
      working = working.map((l) => (l.id === lead.id ? { ...l, assignedTo: routed.assignedTo } : l));
      perTeam[routed.assignedTo] = (perTeam[routed.assignedTo] || 0) + 1;
    }
    setRunning(false);
    const done = Object.values(perTeam).reduce((a, b) => a + b, 0);
    const summary = Object.entries(perTeam).map(([team, n]) => `${team}: ${n}`).join(' • ');
    triggerToast(done
      ? (isAr ? `اتوزع ${done} عميل — ${summary}` : `Assigned ${done} leads — ${summary}`)
      : (isAr ? 'مفيش فريق نشط ينفع يستلم (راجع الفرق في الصلاحيات)' : 'No active team can take them (check teams)'), done ? 'success' : 'info');
  };

  return (
    <div className="crm-table-container">
      <h3>{isAr ? 'الأتمتة والتنبيهات' : 'Automation & alerts'}</h3>
      <p className="crm-auto-sub">
        {isAr ? 'اللي بيشتغل لوحده في المنظومة، ومنين يتظبط.' : 'What runs automatically, and where it is configured.'}
      </p>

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
              {isAr ? 'التوزيع التلقائي للعملاء' : 'Automatic lead routing'}
            </h4>
            <Badge tone={autoAssign !== false ? 'success' : 'neutral'}>
              {autoAssign !== false ? (isAr ? 'مفعّل' : 'Active') : (isAr ? 'متوقف' : 'Paused')}
            </Badge>
          </div>
          <p className="crm-auto-card__desc">
            {isAr
              ? 'كل عميل جديد من الموقع بيتوزع لوحده: ميزانية 5 مليون أو أكتر للفريق المخصص للـ VIP، والتجاري لفريقه، وبعدين حسب كلمات المنطقة لكل فريق، والباقي بالدور على الأقل حِملاً. القواعد والفرق بتتظبط من شاشة الصلاحيات.'
              : 'Every new website lead is routed automatically: 5M+ budgets to the VIP team, commercial to its team, then team area keywords, then round-robin. Teams and rules live in the roles screen.'}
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
              <span>{isAr ? 'اعمل للبياع الجديد مهام متابعة تلقائي (اتصال النهارده، واتساب بكرة، اتصال تاني بعد ٣ أيام)' : 'Give the new owner follow-up tasks (call today, WhatsApp tomorrow, second call in 3 days)'}</span>
            </label>
            <label className="crm-auto-assign__row">
              <input type="checkbox" checked={reassign === true} disabled={reassign === null} onChange={toggleReassign} />
              <span>{isAr ? 'لو عميل اتوزّع تلقائي ومحدش رد عليه خلال ١٥ دقيقة (من 9 صباحًا لـ 9 مساءً)، حوّله مرة واحدة لبياع تاني وسجّل السبب في ملفه' : 'If an auto-assigned client is not answered in 15 minutes (9am–9pm), move it once to another salesperson and log why'}</span>
            </label>
            {sellerCount > 0 && <p className="crm-auto-assign__note">{isAr ? `${sellerCount} بياع في التوزيع. بيتسجّل كل توزيع في سجل المراجعة.` : `${sellerCount} salespeople in rotation. Each assignment is in the audit log.`}</p>}
          </div>
          <Button type="button" onClick={distributeNow} disabled={running || !onUpdateLead || pending.length === 0}>
            {pending.length === 0
              ? (isAr ? 'مفيش عملاء غير مُسندين' : 'No unassigned leads')
              : (isAr ? `وزّع ${pending.length} عميل غير مُسند دلوقتي` : `Assign ${pending.length} unassigned leads now`)}
          </Button>
        </div>
      </div>
      <StageRulesTable isAr={isAr} />
    </div>
  );
}
