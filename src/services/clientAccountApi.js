// Best-effort bridge to api/client-account.js: lets "عندي حساب" find an account created on a
// different device/browser. Every call is non-throwing — on any failure (offline, 503 when the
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

/** { ok:true, account } | { ok:true, account:null } | null (server unreachable/not configured) */
export async function lookupAccountRemote(phone) {
  const res = await postAccount({ action: 'lookup', phone });
  return res?.ok ? res : null;
}

/** Fire-and-forget: mirrors the account server-side so sign-in works from other devices too. */
export function saveAccountRemote(account) {
  postAccount({ action: 'save', account }).catch(() => {});
}
