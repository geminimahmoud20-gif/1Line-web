// =============================================================
//  The frequent jobs and how one is started. Vercel Cron starts them on time (vercel.json → api/jobs.js). The GitHub
//  workflows of the same names stay as a second starter: GitHub delays its schedules by hours, so on its own the team
//  got a few reminders a day instead of one every 15 minutes.
//    • push_state/_run_<job> remembers the last start, so two starters never send the same thing twice.
//    • Times on tasks are Cairo times: whoever runs a job sets TZ=Africa/Cairo (api/jobs.js does).
// =============================================================
import { sendReminders } from './_job-reminders.js';
import { sendMentions } from './_job-mentions.js';
import { reassignUnanswered } from './_job-reassign.js';

const MINUTE = 60_000;
export const RUNS = {
  'followup-reminders': sendReminders,
  'mention-pushes': sendMentions,
  'reassign-unanswered': reassignUnanswered
};
/** How long since the last start before each starter may start again: GitHub only steps in when Vercel is not running */
export const GAPS = { vercel: 5 * MINUTE, github: 40 * MINUTE };

/** True when this start is the one that should run; it is recorded in the same step */
export async function claimRun(db, job, by, now = new Date()) {
  const ref = db.doc(`push_state/_run_${job}`);
  return db.runTransaction(async (tx) => {
    const last = Date.parse((await tx.get(ref)).data()?.at || '');
    if (last && now.getTime() - last < GAPS[by]) return false;
    tx.set(ref, { at: now.toISOString(), by });
    return true;
  });
}

/** { status: 'done' | 'skipped' }. Throws when the job fails */
export async function runJob({ job, by, db, admin, now = new Date(), dryRun = false, force = false, log = console.log }) {
  if (!Object.hasOwn(RUNS, job)) throw new Error(`unknown job: ${job}`);
  // A run started by hand (dry or forced) always runs
  if (!dryRun && !force && !(await claimRun(db, job, by, now))) {
    log(`${job}: already started a few minutes ago`);
    return { status: 'skipped' };
  }
  await RUNS[job]({ db, admin, now, dryRun, force, log });
  return { status: 'done' };
}

export const isQuotaError = (error) => error?.code === 8 || /RESOURCE_EXHAUSTED|quota exceeded/i.test(String(error?.message || error));
