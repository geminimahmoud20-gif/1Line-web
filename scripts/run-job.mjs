#!/usr/bin/env node
// =============================================================
//  Runs one of the frequent jobs (api/_job-runner.js) outside Vercel: the GitHub workflows, or by hand.
//  Usage: GOOGLE_APPLICATION_CREDENTIALS=key.json TZ=Africa/Cairo node scripts/run-job.mjs <job> [--dry-run] [--force]
//    job: followup-reminders | mention-pushes | reassign-unanswered
//  (needs `npm install --no-save firebase-admin web-push`)
// =============================================================
import { initAdmin } from './backup-format.mjs';
import { runJob } from '../api/_job-runner.js';

const admin = await initAdmin();
await runJob({
  job: process.argv[2] || '', by: 'github', db: admin.firestore(), admin,
  dryRun: process.argv.includes('--dry-run'), force: process.argv.includes('--force')
});
process.exit(0);
