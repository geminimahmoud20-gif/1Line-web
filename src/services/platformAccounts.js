import { auth } from '../firebase.js';

// The clients who registered on the site, through GET /api/client-account (the server checks the caller
// manages leads; the collection itself is closed to every browser by firestore.rules).
// { ok: true, accounts, truncated } | { ok: false, error }: 'no-api' when the site runs without its server functions.
export const listPlatformAccounts = async ({ fresh = false } = {}) => {
  const user = auth?.currentUser;
  if (!user) return { ok: false, error: 'unauthenticated' };
  let res;
  try {
    const token = await user.getIdToken();
    res = await fetch(`/api/client-account${fresh ? '?fresh=1' : ''}`, { headers: { authorization: `Bearer ${token}` } });
  } catch {
    return { ok: false, error: 'network' };
  }
  let data = null;
  try { data = await res.json(); } catch { /* the site's HTML: no server functions here */ }
  if (!data) return { ok: false, error: 'no-api' };
  if (!res.ok || !Array.isArray(data.accounts)) return { ok: false, error: data.error || 'error' };
  return data;
};
