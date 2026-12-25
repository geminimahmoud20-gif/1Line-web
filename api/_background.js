// =============================================================
//  Work that goes on after the answer is sent. On Vercel the platform keeps the function alive for it
//  (the same hook @vercel/functions waitUntil uses); anywhere else the caller waits for it to finish.
//  Never throws: the answer to the visitor does not depend on this work.
// =============================================================
export async function inBackground(work, name = 'background') {
  const guarded = Promise.resolve().then(work).catch((e) => console.error(`${name} failed:`, e?.message || e));
  const context = globalThis[Symbol.for('@vercel/request-context')]?.get?.();
  if (typeof context?.waitUntil === 'function') { context.waitUntil(guarded); return; }
  await guarded;
}
