import test from 'node:test';
import assert from 'node:assert/strict';
import { isRefused, submitPublicLead, submitPublicRequest } from '../../src/services/publicLead.js';

const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => { if (body === undefined) throw new Error('not json'); return body; } });
const opts = (fetchImpl, token = 'tok') => ({ fetchImpl, getToken: async () => token });

test('a saved request returns the server id and sends the token with it', async () => {
  let sent;
  const r = await submitPublicLead({ name: 'أحمد' }, opts(async (url, init) => { sent = { url, body: JSON.parse(init.body) }; return res(200, { ok: true, id: 'abc' }); }));
  assert.deepEqual(r, { status: 'saved', id: 'abc', duplicate: false, handled: false });
  assert.equal(sent.url, '/api/lead');
  assert.deepEqual(sent.body, { lead: { name: 'أحمد' }, token: 'tok' });
});

test('a server-side fold into an open request comes back flagged as a duplicate', async () => {
  const r = await submitPublicLead({ name: 'أحمد' }, opts(async () => res(200, { ok: true, id: 'old1', duplicate: true, handled: true })));
  assert.deepEqual(r, { status: 'saved', id: 'old1', duplicate: true, handled: true });
});

test('every failure is «unavailable» so the caller can save the old way', async () => {
  for (const [r, reason] of [
    [res(403, { error: 'captcha' }), 'captcha'],
    [res(429, { error: 'slow-down' }), 'slow-down'],
    [res(429, { error: 'slow-down-repeat' }), 'slow-down-repeat'],
    [res(503, { error: 'not-configured' }), 'not-configured'],
    [res(404, undefined), 'http-404'],
    [res(200, { ok: true }), 'http-200']
  ]) {
    assert.deepEqual(await submitPublicLead({ name: 'x' }, opts(async () => r)), { status: 'unavailable', reason });
  }
  assert.deepEqual(await submitPublicLead({}, opts(async () => { throw new Error('offline'); })), { status: 'unavailable', reason: 'network' });
  assert.deepEqual(await submitPublicLead({}, { fetchImpl: null }), { status: 'unavailable', reason: 'no-fetch' });
});

test('only a request the server read and will not take is given up on; anything else is tried again', () => {
  assert.deepEqual(['bad-phone', 'too-large', 'network', 'slow-down', 'not-configured', 'http-502'].map(isRefused), [true, true, false, false, false, false]);
});

test('the other requests go to the same route with their kind and id', async () => {
  let sent;
  await submitPublicRequest('demands', 'dem-pub-1', { name: 'أحمد' }, opts(async (url, init) => { sent = JSON.parse(init.body); return res(200, { ok: true, id: 'dem-pub-1' }); }));
  assert.deepEqual(sent, { kind: 'demands', id: 'dem-pub-1', record: { name: 'أحمد' }, token: 'tok' });
});
