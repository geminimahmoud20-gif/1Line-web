import { useEffect, useRef } from 'react';
import { useTasks } from '../../hooks/useTasks';
import { dueReminders } from '../../utils/nextStep';
import { dueLabel, newAssignmentsFor } from '../../utils/tasks';
import { playNotificationChime } from '../../utils/notificationHub';
import { showSystemAlert } from '../../utils/newLeadAlerts';

const KEY = 'crm_task_reminded';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
const write = (m) => { try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* private mode */ } };

const taskTargetData = (t) => ({
  url: t.leadId ? `/crm?lead=${encodeURIComponent(t.leadId)}` : '/crm?tab=tasks',
  leadId: t.leadId ? String(t.leadId) : ''
});

const openTaskTarget = (t) => {
  if (typeof window === 'undefined') return;
  if (t.leadId) {
    window.dispatchEvent(new CustomEvent('oneline_open_lead', { detail: { leadId: t.leadId } }));
  }
};

/**
 * Reminds the signed-in person of their own tasks shortly BEFORE they are due: a toast while the CRM is open,
 * plus a system/mobile notification (via Service Worker) when the tab is in the background.
 * Each task+due value is announced once.
 */
export default function TaskReminders({ uid, triggerToast }) {
  const { tasks, ready } = useTasks();
  const ref = useRef({ tasks, triggerToast });
  useEffect(() => { ref.current = { tasks, triggerToast }; });

  // A colleague gives this person a task while the CRM is open: say so once (what was already there at the start is not news)
  const known = useRef(null);
  useEffect(() => {
    if (!uid || !ready) return;
    const mine = newAssignmentsFor(tasks, uid);
    if (known.current === null) { known.current = new Set(mine.map((t) => t.id)); return; }
    for (const t of mine) {
      if (known.current.has(t.id)) continue;
      known.current.add(t.id);
      const text = `${t.title}${t.leadName ? ` — ${t.leadName}` : ''} (${dueLabel(t, true)})`;
      playNotificationChime();
      triggerToast?.(`${t.createdByName || 'زميلك'} كلّفك بمهمة: ${text}`, 'info');
      if (typeof document !== 'undefined' && document.hidden) {
        showSystemAlert(`كلّفك ${t.createdByName || 'زميلك'} بمهمة`, {
          body: text,
          tag: `assigned-${t.id}`,
          data: taskTargetData(t),
          onClick: () => openTaskTarget(t)
        });
      }
    }
  }, [tasks, ready, uid, triggerToast]);

  useEffect(() => {
    if (!uid || !ready) return undefined;
    const tick = () => {
      const { tasks: all, triggerToast: toast } = ref.current;
      const reminded = read();
      const due = dueReminders(all, uid, Date.now(), reminded);
      if (due.length) {
        playNotificationChime();
        for (const t of due.slice(0, 3)) {
          const text = `${t.title}${t.leadName ? ` — ${t.leadName}` : ''} (${dueLabel(t, true)})`;
          toast?.(`تذكير: ${text}`, 'info');
          if (typeof document !== 'undefined' && document.hidden) {
            showSystemAlert('تذكير بمهمة', {
              body: text,
              tag: `task-${t.id}`,
              data: taskTargetData(t),
              onClick: () => openTaskTarget(t)
            });
          }
          reminded[t.id] = t.dueAt;
        }
        for (const t of due.slice(3)) reminded[t.id] = t.dueAt;
      }
      // keep the memory small: only ids still open (safe now because ready === true)
      const open = new Set(all.map((t) => t.id));
      let changed = due.length > 0;
      for (const id of Object.keys(reminded)) {
        if (!open.has(id)) {
          delete reminded[id];
          changed = true;
        }
      }
      if (changed) write(reminded);
    };
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, [uid, ready]);

  return null;
}
