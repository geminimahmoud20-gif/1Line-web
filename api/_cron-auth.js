// =============================================================
//  Who may start a scheduled job: Vercel Cron, which sends CRON_SECRET as a bearer token.
//  A project without the secret does not run the job at all: 503 says it still has to be set, 401 is a wrong token.
// =============================================================
import { timingSafeEqual } from 'node:crypto';

const same = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

/** null when the call may go on, else { status, error } to answer with */
export function cronRefusal(authorization, secret = process.env.CRON_SECRET) {
  if (!secret) return { status: 503, error: 'cron-secret-missing' };
  return same(authorization || '', `Bearer ${secret}`) ? null : { status: 401, error: 'unauthorized' };
}
