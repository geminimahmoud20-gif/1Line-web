// =============================================================
//  Selecting many tasks at once (CRM → مهامي). Only open tasks that are on screen can be picked, so a bulk
//  action never reaches one hidden by a filter or a tab. Pure: tests/unit/task-selection.test.mjs
// =============================================================
import { dayKeyFrom, snoozed } from './tasks.js';

export const selectableIds = (tasks = []) => tasks.filter((t) => t && t.status !== 'done').map((t) => t.id);

/** 'all' | 'some' | 'none' of these ids are picked */
export function pickState(picked = [], ids = []) {
  const n = ids.filter((id) => picked.includes(id)).length;
  if (!n) return 'none';
  return n === ids.length ? 'all' : 'some';
}

/** A group's checkbox: everything in it off when it was all on, else everything on */
export function toggleGroup(picked = [], ids = []) {
  if (pickState(picked, ids) === 'all') return picked.filter((id) => !ids.includes(id));
  return [...new Set([...picked, ...ids])];
}

/**
 * «لبكرة» for many: late, today's and undated tasks move to tomorrow (keeping their hour). One already due
 * later stays where it is: moving it would pull it closer or push it further than anyone asked.
 */
export function toTomorrow(tasks = [], now = Date.now()) {
  const today = dayKeyFrom(now);
  const moves = tasks.filter((t) => String(t.dueAt || '').slice(0, 10) <= today)
    .map((task) => ({ task, patch: { dueAt: snoozed(task, 1, now), updatedAt: new Date(now).toISOString() } }));
  return { moves, skipped: tasks.length - moves.length };
}
