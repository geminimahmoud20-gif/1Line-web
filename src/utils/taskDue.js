// =============================================================
//  When a task is late, in one place: the tasks screen (utils/tasks bucketOf) and the reports count the same ones.
//  The screen reads the staff member's own clock; the reports read Egypt's, because the weekly one runs on a server.
//  Pure: tests/unit/tasks.test.mjs and tests/unit/reports-agree.test.mjs
// =============================================================
import { localDayKey } from './crmLeadViews.js';
import { dayOf } from './reportPeriods.js';

export const localClock = (now) => { const d = new Date(now); return { day: localDayKey(d), minutes: d.getHours() * 60 + d.getMinutes() }; };
export const cairoClock = (now) => {
  const [h, m] = new Date(now).toLocaleTimeString('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).split(':').map(Number);
  return { day: dayOf(now), minutes: h * 60 + m };
};

/** 'overdue' | 'today' | 'upcoming' | 'nodate' | 'done' on that clock */
export function bucketAt(task, clock) {
  if (task.status === 'done') return 'done';
  const due = String(task.dueAt || '');
  if (!due) return 'nodate';
  const day = due.slice(0, 10);
  if (day < clock.day) return 'overdue';
  if (day > clock.day) return 'upcoming';
  // Today with a time that has passed counts as late
  if (due.length > 10) {
    const [h, m] = due.slice(11).split(':').map(Number);
    if (h * 60 + m < clock.minutes) return 'overdue';
  }
  return 'today';
}

export const overdueTasks = (tasks = [], now = Date.now()) => {
  const clock = cairoClock(now);
  return tasks.filter((t) => t && bucketAt(t, clock) === 'overdue');
};
