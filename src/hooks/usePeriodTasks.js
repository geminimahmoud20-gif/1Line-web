import { useEffect, useMemo, useState } from 'react';
import { fetchDoneTasks } from '../firebaseLazy';
import { useTasks } from './useTasks';

const LIVE_LIMIT = 500; // services/tasks

/**
 * The live task list, plus everything finished since `sinceDay` (the live list holds only the newest few hundred).
 * { tasks, partial }: partial when the older finished ones could not be read.
 */
export function usePeriodTasks(sinceDay) {
  const { tasks, ready } = useTasks();
  const complete = ready && tasks.length < LIVE_LIMIT; // nothing was cut off, so nothing more to read
  const [done, setDone] = useState({ since: '', list: [], failed: false });
  useEffect(() => {
    if (!ready || complete) return undefined;
    let alive = true;
    // one day early: a Cairo day starts before the same day in UTC
    const since = new Date(Date.parse(`${sinceDay}T00:00:00Z`) - 86_400_000).toISOString();
    fetchDoneTasks(since).then((list) => { if (alive) setDone({ since: sinceDay, list: list || [], failed: !list }); })
      .catch(() => { if (alive) setDone({ since: sinceDay, list: [], failed: true }); });
    return () => { alive = false; };
  }, [sinceDay, ready, complete]);
  const all = useMemo(() => [...new Map([...done.list, ...tasks].map((t) => [t.id, t])).values()], [done.list, tasks]);
  return { tasks: all, partial: !complete && ready && done.failed, capped: !complete && ready };
}
