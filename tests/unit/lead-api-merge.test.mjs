import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';

// A throwaway key, only so jose can parse a well-formed PKCS8 string; the mocked oauth2 response
// below never actually verifies a signature. Same pattern as tests/unit/client-account-api.test.mjs.
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({
  client_email: 'x@y.z',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  project_id: 'p'
});
delete process.env.TURNSTILE_SECRET_KEY;
const { POST } = await import('../../api/lead.js');

let n = 0;
const post = (body) => POST(new Request('https://www.1lineestate.com/api/lead', {
  method: 'POST',
  headers: { 'content-type': 'application/json', origin: 'https://www.1lineestate.com', 'x-forwarded-for': `203.0.${++n}.1` },
  body: JSON.stringify(body)
}));

const ok = (body) => new Response(JSON.stringify(body), { status: 200 });
const s = (v) => ({ stringValue: v });
const toDoc = (o, updateTime = '2025-01-01T00:00:00Z') => ({
  fields: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'boolean' ? { booleanValue: v } : s(String(v))])),
  updateTime
});

const originalFetch = globalThis.fetch;
test.after(() => { globalThis.fetch = originalFetch; });

/** earlierContactField/earlierLead: null means no matching earlier request is in the (fake) CRM */
function mockFirestore({ earlierLead = null, mergeRepeat } = {}) {
  const patches = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const method = init.method || 'GET';
    if (u.includes('oauth2.googleapis.com/token')) return ok({ access_token: 'tok', expires_in: 3600 });
    if (u.endsWith(':commit')) return ok({ writeResults: [{ updateTime: '2026-01-01T00:00:00Z' }, { updateTime: '2026-01-01T00:00:00Z' }] });
    if (u.endsWith('/settings/automation')) {
      return mergeRepeat === undefined ? new Response(null, { status: 404 }) : ok({ fields: { mergeRepeat: { booleanValue: mergeRepeat } } });
    }
    if (u.endsWith(':runQuery')) {
      const body = JSON.parse(init.body);
      const field = body.structuredQuery.where.fieldFilter.field.fieldPath;
      if (field === 'phone' && earlierLead) return ok([{ document: { name: 'projects/p/databases/(default)/documents/lead_contacts/old1' } }]);
      return ok([{}]);
    }
    if (method === 'GET' && u.endsWith('/leads/old1')) return earlierLead ? ok(toDoc(earlierLead)) : new Response(null, { status: 404 });
    if (method === 'PATCH') { patches.push(decodeURIComponent(u.split('?')[0])); return ok({}); }
    if (method === 'POST' && u.endsWith('/audit_logs')) return ok({});
    throw new Error(`unexpected fetch: ${method} ${u}`);
  };
  return { patches };
}

const leadBody = { lead: { name: 'عامر ناصر', phone: '01204186756', type: 'buyer' } };

test('a fresh phone with no open request is saved as a normal new lead', async () => {
  mockFirestore({ earlierLead: null });
  const res = await post(leadBody);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.duplicate, undefined);
});

test('a second form from the same phone folds into the still-open earlier one, not a new card', async () => {
  const { patches } = mockFirestore({ earlierLead: { status: 'new', createdAt: '2025-01-01T00:00:00Z', name: 'عامر ناصر' } });
  const res = await post(leadBody);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.duplicate, true);
  assert.equal(data.id, 'old1');
  assert.ok(patches.some((p) => p.endsWith('leads/old1'))); // the open request's timeline got the new entry
});

test('a phone whose earlier request is already closed gets its own fresh card', async () => {
  mockFirestore({ earlierLead: { status: 'closed', createdAt: '2025-01-01T00:00:00Z', name: 'عامر ناصر' } });
  const res = await post(leadBody);
  const data = await res.json();
  assert.equal(data.duplicate, undefined);
});

test('an admin who switched «دمج الطلبات المتكررة» off gets two separate cards, as asked', async () => {
  mockFirestore({ earlierLead: { status: 'new', createdAt: '2025-01-01T00:00:00Z', name: 'عامر ناصر' }, mergeRepeat: false });
  const res = await post(leadBody);
  const data = await res.json();
  assert.equal(data.duplicate, undefined);
});
