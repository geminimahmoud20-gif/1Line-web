// Best-effort bridge to api/client-account.js: tells "عندي حساب" whether a number was registered on
// a different device/browser (yes or no, never whose it is). Every call is non-throwing — on any failure (offline, 503 when the
// function has no service-account key, rate limit) callers fall back to localStorage-only behaviour,
// exactly like before this file existed.

async function postAccount(body) {
  try {
    const res = await fetch('/api/client-account', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/** { ok:true, exists } | null (server unreachable/not configured) */
export async function lookupAccountRemote(phone) {
  const res = await postAccount({ action: 'lookup', phone });
  return res?.ok ? res : null;
}

/** Fire-and-forget: records the number server-side, so another device knows it is already registered. */
export function saveAccountRemote(account) {
  postAccount({ action: 'save', account }).catch(() => {});
}
