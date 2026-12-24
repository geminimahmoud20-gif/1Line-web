import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';

// A throwaway key, only so jose can parse a well-formed PKCS8 string; the mocked oauth2 response
// below never actually verifies a signature.
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({
  client_email: 'x@y.z',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  project_id: 'p'
});
const { POST } = await import('../../api/client-account.js');

let n = 0;
const post = (body, { origin = 'https://www.1lineestate.com', ip } = {}) => POST(new Request('https://www.1lineestate.com/api/client-account', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-forwarded-for': ip || `10.0.0.${++n}`, ...(origin ? { origin } : {}) },
  body: JSON.stringify(body)
}));

const originalFetch = globalThis.fetch;
function mockFirestore({ onRead, onCreate } = {}) {
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.includes('oauth2.googleapis.com/token')) {
      return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 }), { status: 200 });
    }
    if (u.includes('/client_accounts?documentId=')) {
      return onCreate ? onCreate(u, init) : new Response(null, { status: 200 });
    }
    if (u.includes('/client_accounts/')) {
      return onRead ? onRead(u, init) : new Response(null, { status: 404 });
    }
    throw new Error(`unexpected fetch: ${u}`);
  };
}
test.after(() => { globalThis.fetch = originalFetch; });

test('a post from another site, or with no Origin, is refused', async () => {
  assert.equal((await post({ action: 'lookup', phone: '+201001234567' }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await post({ action: 'lookup', phone: '+201001234567' }, { origin: '' })).status, 403);
});

test('an unknown action or a bad phone is a 400', async () => {
  assert.equal((await post({ action: 'nope' })).status, 400);
  assert.equal((await post({ action: 'lookup', phone: '123' })).status, 400);
});

test('lookup on an unknown number says account: null, not an error', async () => {
  mockFirestore();
  const res = await post({ action: 'lookup', phone: '+201001234567' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, account: null });
});

test('lookup returns only the public fields, never the verification token', async () => {
  mockFirestore({
    onRead: () => new Response(JSON.stringify({
      fields: {
        id: { stringValue: 'c1' },
        name: { stringValue: 'Ahmed' },
        whatsapp: { stringValue: '+201001234567' },
        verified: { booleanValue: true },
        verificationToken: { stringValue: '1L-9999' },
        verificationMethod: { stringValue: 'whatsapp_pending' },
        createdAt: { stringValue: '2026-01-01T00:00:00.000Z' }
      }
    }), { status: 200 })
  });
  const res = await post({ action: 'lookup', phone: '+201001234567' });
  const { account } = await res.json();
  assert.equal(account.name, 'Ahmed');
  assert.equal(account.verificationToken, undefined);
  assert.equal(account.createdAt, undefined);
});

test('save rejects an account with no usable name or phone', async () => {
  assert.equal((await post({ action: 'save', account: { name: '', whatsapp: '+201001234567' } })).status, 400);
  assert.equal((await post({ action: 'save', account: { name: 'Ahmed', whatsapp: '' } })).status, 400);
});

test('save writes a create-only request, keyed by phone digits', async () => {
  let captured = null;
  mockFirestore({
    onCreate: (u, init) => {
      captured = { url: u, body: JSON.parse(init.body) };
      return new Response(null, { status: 200 });
    }
  });
  const res = await post({ action: 'save', account: { name: 'Ahmed', whatsapp: '+201001234567', role: 'admin', extra: 'x' } });
  assert.equal(res.status, 200);
  assert.match(captured.url, /documentId=201001234567$/);
  assert.equal(captured.body.fields.role.stringValue, 'client'); // role can't be smuggled in by the client
  assert.equal(captured.body.fields.extra, undefined); // unknown fields are dropped
});

test('a second save for an existing number (409) is reported as ok, not overwritten', async () => {
  mockFirestore({ onCreate: () => new Response(null, { status: 409 }) });
  const res = await post({ action: 'save', account: { name: 'Ahmed', whatsapp: '+201001234567' } });
  assert.deepEqual(await res.json(), { ok: true });
});

test('one phone number is rate-limited after repeated lookups', async () => {
  mockFirestore();
  const statuses = [];
  for (let i = 0; i < 12; i += 1) {
    statuses.push((await post({ action: 'lookup', phone: '+201009998888' }, { ip: '203.0.113.5' })).status);
  }
  assert.ok(statuses.at(-1) === 429, `expected the last request to be rate-limited, got ${statuses.at(-1)}`);
});

// ── GET: the team's list ─────────────────────────────────────────────────────
const { GET } = await import('../../api/client-account.js');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (claims) => `${b64({ alg: 'none' })}.${b64(claims)}.`;
const list = (claims, q = '') => GET(new Request(`https://www.1lineestate.com/api/client-account${q}`, { headers: claims ? { authorization: `Bearer ${token(claims)}` } : {} }));
const page = (docs, next) => new Response(JSON.stringify({ documents: docs, ...(next ? { nextPageToken: next } : {}) }), { status: 200 });
const docOf = (name) => ({ fields: { name: { stringValue: name }, whatsapp: { stringValue: '+201001234567' }, verificationToken: { stringValue: '1L-9' } } });
const listFetch = (fn) => { globalThis.fetch = async (url) => (String(url).includes('/token') ? new Response(JSON.stringify({ access_token: 't', expires_in: 3600 }), { status: 200 }) : fn(String(url))); };

test('a token signed by nobody is refused outside the emulator', async () => {
  assert.equal((await list({ role: 'super_admin' })).status, 401);
  assert.equal((await list(null)).status, 401);
});

test('only lead managers get the list, every page of it, without the token', async (t) => {
  process.env.FIREBASE_AUTH_EMULATOR_HOST = 'localhost:9099';
  t.after(() => { delete process.env.FIREBASE_AUTH_EMULATOR_HOST; });
  let reads = 0;
  listFetch((u) => { reads += 1; return u.includes('pageToken=n2') ? page([docOf('B')]) : page([docOf('A')], 'n2'); });
  for (const claims of [{}, { role: 'viewer' }, { role: 'finance' }, { role: 'sales_agent' }, { staff: true, role: 'r1', perms: ['ld.all', 'ld.phone'] }]) {
    assert.equal((await list(claims)).status, 403, JSON.stringify(claims));
  }
  assert.equal(reads, 0);
  const res = await list({ role: 'sales_manager' });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.accounts.map((a) => a.name), ['A', 'B']);
  assert.equal(body.truncated, false);
  assert.equal(body.accounts[0].verificationToken, undefined);
  assert.equal(reads, 2);
  // the next screen is answered from the short cache; «تحديث» reads again
  await list({ staff: true, role: 'r2', perms: ['ld.manage'] });
  assert.equal(reads, 2);
  await list({ admin: true }, '?fresh=1');
  assert.equal(reads, 4);
  // the daily quota is named, not hidden
  listFetch(() => new Response('{}', { status: 429 }));
  const q = await list({ admin: true }, '?fresh=1');
  assert.equal(q.status, 503);
  assert.equal((await q.json()).error, 'quota');
});
