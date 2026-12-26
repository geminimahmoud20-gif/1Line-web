import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeValue, toCatalogItems, isUnchanged, FULL_EVERY_MS } from '../../api/_catalog-core.js';

test('decodes every Firestore REST value type the catalog uses', () => {
  assert.equal(decodeValue({ stringValue: 'شقة' }), 'شقة');
  assert.equal(decodeValue({ integerValue: '2500000' }), 2500000);
  assert.equal(decodeValue({ doubleValue: 12.5 }), 12.5);
  assert.equal(decodeValue({ booleanValue: false }), false);
  assert.equal(decodeValue({ nullValue: null }), null);
  assert.equal(decodeValue({ timestampValue: '2026-10-11T06:00:00Z' }), '2026-10-11T06:00:00Z');
  assert.deepEqual(decodeValue({ arrayValue: {} }), []);
  assert.deepEqual(
    decodeValue({ mapValue: { fields: { lat: { doubleValue: 26.5 }, tags: { arrayValue: { values: [{ stringValue: 'a' }] } } } } }),
    { lat: 26.5, tags: ['a'] }
  );
});

test('catalog items keep their own id, and tombstones carry nothing but the id', () => {
  const items = toCatalogItems([
    { name: 'projects/p/databases/(default)/documents/properties/abc', fields: { id: { integerValue: '7' }, price: { integerValue: '100' } } },
    { name: 'projects/p/databases/(default)/documents/properties/xyz', fields: { title_ar: { stringValue: 'فيلا' } } },
    { name: 'projects/p/databases/(default)/documents/properties/old', fields: { id: { stringValue: 'old' }, deleted: { booleanValue: true }, price: { integerValue: '1' } } },
  ]);
  assert.deepEqual(items[0], { id: 7, price: 100 });
  assert.deepEqual(items[1], { title_ar: 'فيلا', id: 'xyz' });
  assert.deepEqual(items[2], { id: 'old', deleted: true, updatedAt: null });
});

test('the site falls back to the live listener only when the catalog route is missing; a failing route is not a reason', async () => {
  const { fetchPublicCatalog } = await import('../../src/utils/publicCatalog.js');
  const reply = (status, type, body) => async () => ({ ok: status === 200, status, headers: { get: () => type }, json: async () => body });
  assert.equal(await fetchPublicCatalog(reply(404, 'text/html', null)), null);
  // A preview server answering every path with index.html
  assert.equal(await fetchPublicCatalog(reply(200, 'text/html', null)), null);
  // The route answered but could not serve the catalog (Firestore quota used up, network): reading the database per
  // visitor instead multiplied the reads by the number of visitors, so the caller keeps what it has and retries
  assert.deepEqual(await fetchPublicCatalog(reply(200, 'application/json', { ok: false })), { failed: true });
  assert.deepEqual(await fetchPublicCatalog(reply(502, 'application/json', { ok: false })), { failed: true });
  assert.deepEqual(await fetchPublicCatalog(async () => { throw new Error('offline'); }), { failed: true });
  assert.deepEqual(
    await fetchPublicCatalog(reply(200, 'application/json; charset=utf-8', { ok: true, properties: [{ id: 1 }], projects: [] })),
    { complete: false, properties: [{ id: 1 }], projects: [], site: null, developers: null, demands: null }
  );
  // The published demands ride along (visitors open no listener of their own); older responses have none
  assert.deepEqual(
    (await fetchPublicCatalog(reply(200, 'application/json', { ok: true, properties: [], projects: [], demands: [{ id: 'q1' }] }))).demands,
    [{ id: 'q1' }]
  );
  // The developers list rides along too (older cached responses have none)
  assert.deepEqual(
    (await fetchPublicCatalog(reply(200, 'application/json', { ok: true, properties: [], projects: [], developers: [{ id: 'd1', name_ar: 'أ' }] }))).developers,
    [{ id: 'd1', name_ar: 'أ' }]
  );
  // The site settings document rides along when it exists
  assert.deepEqual(
    (await fetchPublicCatalog(reply(200, 'application/json', { ok: true, properties: [], projects: [], site: { contact: { email: 'a@b.co' } } }))).site,
    { contact: { email: 'a@b.co' } }
  );
});

test('items waiting for the general manager reach visitors only as tombstones', () => {
  const docs = [
    { name: 'x/properties/a', fields: { title_ar: { stringValue: 'live' } } },
    { name: 'x/properties/b', fields: { title_ar: { stringValue: 'wait' }, approval: { stringValue: 'pending' } } },
    { name: 'x/properties/c', fields: { title_ar: { stringValue: 'no' }, approval: { stringValue: 'rejected' } } },
    { name: 'x/properties/d', fields: { title_ar: { stringValue: 'ok' }, approval: { stringValue: 'approved' } } }
  ];
  const out = toCatalogItems(docs);
  assert.equal(out[0].title_ar, 'live');
  assert.deepEqual(out[1], { id: 'b', deleted: true, updatedAt: null });
  assert.deepEqual(out[2], { id: 'c', deleted: true, updatedAt: null });
  assert.equal(out[3].title_ar, 'ok');
});

test('a saved catalog is reused only while the newest change and the counts are the same, for a few hours', () => {
  const now = Date.parse('2026-12-26T12:00:00Z');
  const marks = { listings: 'a', listingCount: 41, projects: 'b', projectCount: 14 };
  const saved = { complete: true, marks, readAt: '2026-12-26T11:00:00Z' };
  assert.equal(isUnchanged(saved, { ...marks }, now), true);
  assert.equal(isUnchanged(saved, { ...marks, listings: 'c' }, now), false);
  assert.equal(isUnchanged(saved, { ...marks, listingCount: 40 }, now), false, 'one removed for good');
  assert.equal(isUnchanged(saved, null, now), false);
  assert.equal(isUnchanged({ complete: true, marks }, marks, now), false, 'a copy from before this');
  assert.equal(isUnchanged(saved, marks, now + FULL_EVERY_MS), false);
});
