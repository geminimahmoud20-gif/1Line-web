import test from 'node:test';
import assert from 'node:assert/strict';
import { reportLinkOpen } from '../../src/utils/linkOpen.js';

const withDom = (run) => {
  const prev = { window: globalThis.window, sessionStorage: globalThis.sessionStorage };
  const store = new Map();
  globalThis.window = {
    location: { search: '', pathname: '/properties/p1', hash: '' },
    history: { replaceState: () => {} }
  };
  globalThis.sessionStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, v)
  };
  try { return run(); } finally { globalThis.window = prev.window; globalThis.sessionStorage = prev.sessionStorage; }
};

test('reports the open and strips the tag, with no consent gate — this is a CRM signal, not analytics', () => withDom(() => {
  const sent = [];
  const fetchImpl = (url, opts) => { sent.push({ url, opts }); return Promise.resolve(); };
  const result = reportLinkOpen('p1', { search: '?lc=AbC123xyz', fetchImpl });
  assert.equal(result, 'sent');
  assert.equal(sent.length, 1);
  assert.deepEqual(JSON.parse(sent[0].opts.body), { lead: 'AbC123xyz', property: 'p1' });
}));

test('nothing without a usable client id, or a property id', () => withDom(() => {
  const fetchImpl = () => { throw new Error('must not be called'); };
  assert.equal(reportLinkOpen('p1', { search: '', fetchImpl }), 'none');
  assert.equal(reportLinkOpen('', { search: '?lc=AbC123xyz', fetchImpl }), 'none');
}));

test('the same client/listing pair is reported only once per session', () => withDom(() => {
  const sent = [];
  const fetchImpl = (url, opts) => { sent.push(opts); return Promise.resolve(); };
  reportLinkOpen('p1', { search: '?lc=AbC123xyz', fetchImpl });
  const second = reportLinkOpen('p1', { search: '?lc=AbC123xyz', fetchImpl });
  assert.equal(second, 'seen');
  assert.equal(sent.length, 1);
}));

test('never throws, even with a broken fetch', () => withDom(() => {
  const fetchImpl = () => { throw new Error('network is down'); };
  assert.doesNotThrow(() => reportLinkOpen('p1', { search: '?lc=AbC123xyz', fetchImpl }));
}));
