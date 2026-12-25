import { addTaskWithId, fetchLeadById, updateTask } from '../firebaseLazy';
import { useAuth } from '../context/AuthContext';
import { useProperties } from '../context/PropertiesContext';
import { useTasks } from './useTasks';
import { buildTask, completion } from '../utils/tasks';
import { canAssignTasks } from '../utils/accessModel';
import { isManagerRole } from '../utils/stageGate';
import { userDisplayName } from '../utils/assignees';
import { validateStageTransition } from '../services/stateMachineEngine';
import { bookingPatch, isVisitTask, lostBooking, viewingPatch, visitTaskId, visitTitle } from '../utils/viewings';

const SETTLE_MS = 4000;

/**
 * Booking a viewing and moving it on, the same from every screen: the client's record (with the result and the
 * stage) and the one task that carries the day. Nothing is said to be saved unless the client's record was.
 * { book(lead, form) → siteVisit | false, step(viewing, 'sent'|'reminded'|'confirmed'|'done'|'no_show'|'cancelled', reason) → bool }
 */
export default function useViewingActions({ onUpdateLead, triggerToast, isAr = true, activeRole }) {
  const { currentUser } = useAuth();
  const { tasks } = useTasks();
  const { leads: known = [] } = useProperties();
  // The record as it is now: the screen may hold it from before the last save
  const fresh = (lead) => known.find((l) => String(l.id) === String(lead?.id)) || lead;
  const role = activeRole || currentUser?.role;
  const me = { uid: currentUser?.uid || '', name: userDisplayName(currentUser) };
  const mayAssign = role === 'super_admin' || canAssignTasks(currentUser?.perms || []);
  const openVisitOf = (leadId) => tasks.filter((t) => isVisitTask(t) && t.status === 'open' && String(t.leadId) === String(leadId));

  // Two people can book the same client in the same moment. The record keeps the last one; whoever lost is told,
  // and their task is closed or moved to the hour that stands, so no reminder comes for a viewing nobody has
  const settle = async (lead, mine) => {
    const stands = (await fetchLeadById(lead.id))?.lead?.siteVisit;
    const fix = lostBooking(mine, stands);
    if (!fix) return;
    await updateTask(mine.taskId, fix.close ? completion(me) : { dueAt: fix.dueAt, updatedAt: new Date().toISOString() });
    triggerToast?.(isAr ? `زميلك حجز لنفس العميل في نفس اللحظة. الميعاد المسجّل: ${stands.visitDate} الساعة ${stands.visitTime}.` : `A colleague booked this client at the same moment. The viewing on record: ${stands.visitDate} ${stands.visitTime}.`, 'error');
  };

  const book = async (given, form) => {
    const lead = fresh(given);
    if (!onUpdateLead || !me.uid) return false;
    const now = Date.now();
    const mine = openVisitOf(lead.id);
    const old = mine.find((t) => t.id === lead.siteVisit?.taskId) || mine[0];
    const taskId = old?.id || visitTaskId(lead.id, now);
    const patch = bookingPatch(lead, form, me, {
      now, taskId, isManager: isManagerRole(role),
      mayMove: (next) => validateStageTransition(next, 'site_visit', { userRole: role, isFounderApproved: next.isFounderApproved || role === 'super_admin' }).allowed
    });
    if ((await onUpdateLead(lead.id, patch, lead.version)) === false) return false;
    const task = buildTask({
      title: visitTitle(lead, patch.siteVisit), kind: 'visit', priority: 'high', dueAt: `${form.day}T${form.time}`, note: patch.siteVisit.notes, lead,
      assignee: mayAssign && form.assignee?.uid ? form.assignee : me, me, now
    });
    const saved = !task ? false : old
      ? await updateTask(old.id, { title: task.title, dueAt: task.dueAt, note: task.note, updatedAt: task.updatedAt, ...(mayAssign ? { assigneeUid: task.assigneeUid, assigneeName: task.assigneeName } : {}) })
      : await addTaskWithId(taskId, task);
    if (!saved) triggerToast?.(isAr ? 'الميعاد اتسجل في ملف العميل، بس مهمة التذكير ماتحفظتش. ضيفها من «مهامي».' : 'The viewing is saved, but its reminder task is not. Add it in My tasks.', 'error');
    if (saved) setTimeout(() => { settle(lead, patch.siteVisit).catch(() => {}); }, SETTLE_MS);
    return patch.siteVisit;
  };

  const step = async (v, kind, reason = '') => {
    if (!v?.lead || !onUpdateLead) return false;
    const lead = fresh(v.lead);
    const patch = viewingPatch({ ...v, lead }, kind, me, { reason });
    if (!patch || (await onUpdateLead(lead.id, patch, lead.version)) === false) return false;
    if (['done', 'no_show', 'cancelled'].includes(kind)) {
      const task = v.task || tasks.find((t) => t.id === lead.siteVisit?.taskId);
      if (task?.status === 'open') await updateTask(task.id, completion(me));
    }
    return true;
  };

  return { book, step, me, mayAssign };
}
