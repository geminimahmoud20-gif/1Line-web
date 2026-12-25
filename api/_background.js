// =============================================================
//  Work that goes on after the answer is sent. On Vercel the platform keeps the function alive for it
//  (the same hook @vercel/functions waitUntil uses); anywhere else the caller waits for it to finish.
//  Never throws: the answer to the visitor does not depend on this work.
// =============================================================
const platform = () => globalThis[Symbol.for('@vercel/request-context')]?.get?.();

/** True where the platform can keep working after the answer */
export const canRunInBackground = () => typeof platform()?.waitUntil === 'function';

export async function inBackground(work, name = 'background') {
  const guarded = Promise.resolve().then(work).catch((e) => console.error(`${name} failed:`, e?.message || e));
  if (canRunInBackground()) { platform().waitUntil(guarded); return; }
  await guarded;
}
