// =============================================================
//  Scheduling for a bulk task («مهمة جماعية»): the same task, for many selected clients at once, each
//  at its own moment - staggered by a fixed gap, never landing outside the day's work hours.
//  Pure (tests/unit/bulk-tasks.test.mjs). Used by src/components/crm/BulkTaskModal.jsx.
// =============================================================
const pad = (n) => String(n).padStart(2, '0');
const toMinutes = (hhmm) => {
  const [h, m] = String(hhmm || '').split(':').map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
};
const fmtDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fmtTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
/** `dueAt` in the same "YYYY-MM-DDTHH:MM" shape tasks already use (buildTask, TaskForm) */
export const toDueAt = (d) => `${fmtDate(d)}T${fmtTime(d)}`;

/**
 * Pushes a moment that falls outside the work day to the nearest moment inside it: forward to the
 * day's start if it's too early, to the next day's start if it's at or past closing time. Left as is
 * when the window itself is invalid (closing at or before opening).
 */
export function snapToWorkHours(date, workStart = '10:00', workEnd = '19:00') {
  const d = new Date(date);
  const startMin = toMinutes(workStart);
  const endMin = toMinutes(workEnd);
  if (!(endMin > startMin)) return d;
  const mins = d.getHours() * 60 + d.getMinutes();
  if (mins < startMin) {
    d.setHours(0, 0, 0, 0);
    d.setMinutes(startMin);
  } else if (mins >= endMin) {
    d.setDate(d.getDate() + 1);
    d.setHours(0, 0, 0, 0);
    d.setMinutes(startMin);
  }
  return d;
}

/**
 * `count` moments, `intervalMinutes` apart starting at `startDay`T`startTime`, each snapped into the
 * work-hours window - so a run that would spill past closing time continues the next day at opening,
 * rather than landing at 11pm. Returns a `dueAt` string per moment, in call order.
 */
export function scheduleBulkTasks({ count, startDay, startTime = '10:00', intervalMinutes = 10, workStart = '10:00', workEnd = '19:00' }) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  const gapMs = Math.max(1, Number(intervalMinutes) || 1) * 60000;
  let t = new Date(`${startDay}T${startTime || '10:00'}`);
  const out = [];
  for (let i = 0; i < n; i++) {
    t = snapToWorkHours(t, workStart, workEnd);
    out.push(toDueAt(t));
    t = new Date(t.getTime() + gapMs);
  }
  return out;
}

/** True when this client already has an open (not done) task of the same kind - so a bulk run skips it */
export function hasOpenTaskOfKind(tasks = [], leadId, kind) {
  return tasks.some((t) => t && t.status !== 'done' && t.kind === kind && String(t.leadId) === String(leadId));
}
