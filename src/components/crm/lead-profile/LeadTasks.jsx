import { useMemo, useState } from 'react';
import { CalendarPlus, Camera, CheckCircle2, Circle, Home, ListChecks, MapPin, Phone, Trash2 } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useTasks } from '../../../hooks/useTasks';
import { TaskForm, PriorityPicker } from '../TasksPanel';
import { parseTaskNote } from '../../../utils/tasks';
import '../tasks-panel.css';
import { bucketOf, dueLabel, buildTask, dueFromPreset, archiveTaskPatch, taskDeleteLogText } from '../../../utils/tasks';
import { Badge } from '../../ui';
import TaskDoneFlow from '../TaskDoneFlow';
import { userDisplayName } from '../../../utils/assignees';
import { isSellerLead } from '../../../utils/crmLeadViews';
import { addTask, updateTask, removeTask } from '../../../firebaseLazy';

/** The open tasks behind one client, and a quick way to add the next one */
export default function LeadTasks({ lead, isAr, triggerToast, onUpdateLead, title, members = [], canAssign = false, activeRole, formOpen = false }) {
  const { currentUser } = useAuth();
  const { tasks } = useTasks();
  const me = useMemo(() => ({
    uid: currentUser?.uid || 'crm-user',
    name: userDisplayName(currentUser) || (isAr ? 'مسؤول المبيعات' : 'Sales Advisor')
  }), [currentUser, isAr]);
  const open = useMemo(() => tasks.filter((t) => String(t.leadId) === String(lead?.id) && t.status !== 'done')
    .sort((a, b) => String(a.dueAt || '9999').localeCompare(String(b.dueAt || '9999'))), [tasks, lead?.id]);
  const [flowTask, setFlowTask] = useState(null);
  const [now] = useState(() => Date.now()); // both places render it with key={lead.id}, so each client gets a fresh one
  if (!lead?.id) return null;
  // A manager adding a task from a client's file gives it to the person who holds the client (shown in their list)
  const ownerUid = lead.ownerUid && lead.ownerUid !== me.uid && members.some((m) => m.uid === lead.ownerUid) ? lead.ownerUid : '';
  const isSeller = isSellerLead(lead || {}) || lead?.type === 'seller';

  const done = (t) => setFlowTask(t);
  const canDelete = (t) => canAssign || t.createdBy === me.uid;
  const remove = async (t) => {
    if (!window.confirm(isAr ? 'متأكد إنك عايز تحذف المهمة دي؟' : 'Delete this task?')) return;
    // An overdue task is archived (kept, marked done-by-archive) instead of hard-deleted, so it never
    // disappears from the client's record without a trace
    const overdue = bucketOf(t, Date.now()) === 'overdue';
    const ok = overdue ? await updateTask(t.id, archiveTaskPatch(t, me, Date.now())) : await removeTask(t.id);
    if (!ok) {
      triggerToast?.(isAr ? 'ماتحذفتش' : 'Not deleted', 'error');
      return;
    }
    onUpdateLead?.(lead.id, {
      lastActivityAt: new Date().toISOString(),
      _logAction: overdue ? `${taskDeleteLogText(t)} — اتحفظت كمؤرشفة بدل الحذف لأنها كانت متأخرة` : taskDeleteLogText(t)
    }, lead.version);
    triggerToast?.(
      overdue
        ? (isAr ? 'كانت متأخرة، فاتحفظت كمؤرشفة بدل ما تتمسح' : 'It was overdue, so it was archived instead of deleted')
        : (isAr ? 'تم حذف المهمة' : 'Task deleted'),
      'success'
    );
  };

  const handleQuickAdd = async (quickTitle, kind = 'call') => {
    const day = dueFromPreset('tomorrow');
    const payload = buildTask({
      title: `${quickTitle} — ${String(lead.name || '').split(' ').slice(0, 2).join(' ')}`,
      dueAt: `${day}T11:00`,
      priority: 'high',
      kind,
      lead,
      assignee: null,
      me
    });
    if (!payload) return;
    const id = await addTask(payload);
    if (id) {
      triggerToast?.(isAr ? `اتضافت المهمة: ${quickTitle}` : 'Task created', 'success');
    }
  };

  return (
    <section className="crm-ld__block" aria-labelledby="crm-ld-tasks">
      <div className="crm-ld__block-head">
        <h3 id="crm-ld-tasks" className="crm-ld__h"><ListChecks size={16} aria-hidden="true" />{title || (isAr ? 'مهام العميل' : 'Client tasks')}</h3>
        {open.length > 0 && <Badge tone="accent">{isAr ? `${open.length} مهام مجدولة` : `${open.length} tasks`}</Badge>}
      </div>
      {open.length > 0 && (
        <ul className="tk-lt-list">
          {open.map((t) => (
            <li key={t.id} className="tk-lt-item">
              <button
                type="button"
                onClick={() => done(t)}
                aria-label={isAr ? 'تمّت' : 'Done'}
                className="tk-lt-check"
              >
                {bucketOf(t, now) === 'done' ? <CheckCircle2 size={18} aria-hidden="true" /> : <Circle size={18} aria-hidden="true" />}
              </button>
              <span className="tk-lt-title">
                {t.title}
                {parseTaskNote(t.note).plainNote && <small className="tk-lt-assignee">{parseTaskNote(t.note).plainNote}</small>}
                {t.assigneeUid !== me.uid && (
                  <small className="tk-lt-assignee">
                    {isAr ? `عند ${t.assigneeName || 'زميل'}${t.seenAt ? ' · شافها' : ' · لسه ما شافهاش'}` : `${t.assigneeName || 'Colleague'}${t.seenAt ? ' · seen' : ' · not seen yet'}`}
                  </small>
                )}
              </span>
              <PriorityPicker
                priority={t.priority || 'normal'}
                isAr={isAr}
                onSelect={async (newPr) => {
                  const ok = await updateTask(t.id, { priority: newPr, updatedAt: new Date().toISOString() });
                  if (ok) triggerToast?.(isAr ? 'تم تعديل أولوية المهمة' : 'Priority updated', 'success');
                }}
              />
              <small className={`tk-lt-due ${bucketOf(t, now) === 'overdue' ? 'is-overdue' : ''}`}>
                {dueLabel(t, isAr, now)}
              </small>
              {canDelete(t) && (
                <button
                  type="button"
                  className="tk-lt-delete"
                  onClick={() => remove(t)}
                  aria-label={isAr ? 'حذف المهمة' : 'Delete task'}
                  title={isAr ? 'حذف المهمة' : 'Delete task'}
                >
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {open.length === 0 && (
        <div className="tk-lt-quick">
          <span className="tk-lt-quick-label">
            {isAr ? 'مفيش خطوة جاية. ضيفها بدوسة:' : 'No next step yet. Add one:'}
          </span>
          <div className="tk-lt-quick-row">
            {isSeller ? (
              <>
                <button
                  type="button"
                  className="ui-btn ui-btn--secondary ui-btn--sm"
                  onClick={() => handleQuickAdd(isAr ? 'تأكيد السعر والمساحة' : 'Confirm Price & Size', 'call')}
                >
                  <Phone size={16} aria-hidden="true" />{isAr ? 'تأكيد السعر والمساحة' : 'Confirm Price & Size'}
                </button>
                <button
                  type="button"
                  className="ui-btn ui-btn--secondary ui-btn--sm"
                  onClick={() => handleQuickAdd(isAr ? 'طلب صور ومواصفات العقار' : 'Request Photos & Specs', 'whatsapp')}
                >
                  <Camera size={16} aria-hidden="true" />{isAr ? 'طلب صور العقار' : 'Request Photos'}
                </button>
                <button
                  type="button"
                  className="ui-btn ui-btn--secondary ui-btn--sm"
                  onClick={() => handleQuickAdd(isAr ? 'تحديد موعد معاينة وتثمين' : 'Schedule Inspection & Valuation', 'visit')}
                >
                  <MapPin size={16} aria-hidden="true" />{isAr ? 'تحديد موعد معاينة وتثمين' : 'Schedule Inspection'}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="ui-btn ui-btn--secondary ui-btn--sm"
                  onClick={() => handleQuickAdd(isAr ? 'الاتصال واستكشاف الاحتياج' : 'Call & Discovery', 'call')}
                >
                  <Phone size={16} aria-hidden="true" />{isAr ? 'استكشاف الاحتياج' : 'Call & Discovery'}
                </button>
                <button
                  type="button"
                  className="ui-btn ui-btn--secondary ui-btn--sm"
                  onClick={() => handleQuickAdd(isAr ? 'ترشيح 3 وحدات مطابقة' : 'Send 3 Matched Units', 'whatsapp')}
                >
                  <Home size={16} aria-hidden="true" />{isAr ? 'ترشيح 3 وحدات' : 'Send Matches'}
                </button>
                <button
                  type="button"
                  className="ui-btn ui-btn--secondary ui-btn--sm"
                  onClick={() => handleQuickAdd(isAr ? 'حجز موعد معاينة ميدانية' : 'Book Viewing', 'visit')}
                >
                  <CalendarPlus size={16} aria-hidden="true" />{isAr ? 'حجز موعد معاينة' : 'Book Viewing'}
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {flowTask && <TaskDoneFlow key={flowTask.id} task={flowTask} lead={lead} me={me} isAr={isAr} onUpdateLead={onUpdateLead} triggerToast={triggerToast} onClose={() => setFlowTask(null)} activeRole={activeRole} canCancel={canDelete(flowTask)} />}
      <TaskForm key={lead.id} isAr={isAr} me={me} members={members} canAssign={canAssign} defaultAssigneeUid={ownerUid} lead={lead} triggerToast={triggerToast} compact={!formOpen} startWithNote={formOpen} />
    </section>
  );
}
