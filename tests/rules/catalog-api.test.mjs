// The public catalog as api/catalog.js builds it from the database: only the listings on the site.   npm run test:rules
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { toFirestore } from '../../api/_merge-core.js';

const kept = process.env.FIRESTORE_EMULATOR_HOST;
process.env.FIRESTORE_EMULATOR_HOST = kept || '127.0.0.1:8080';
process.env.FIREBASE_PROJECT = 'line-c9601';
const HOST = `http://${process.env.FIRESTORE_EMULATOR_HOST}`;
const NAME = 'projects/line-c9601/databases/(default)/documents';
const owner = { authorization: 'Bearer owner', 'content-type': 'application/json' };
const { GET } = await import('../../api/catalog.js');

before(async () => {
  await fetch(`${HOST}/emulator/v1/${NAME.replace('/documents', '')}/documents`, { method: 'DELETE' });
  const docs = {
    'properties/live': { title_ar: 'شقة', status: 'published' }, 'properties/sold': { title_ar: 'شقة', status: 'sold' },
    'properties/draft': { title_ar: 'شقة', status: 'draft' }, 'properties/gone': { deleted: true },
    'properties/waiting': { title_ar: 'شقة', status: 'published', approval: 'pending', contactPhone: 'x' },
    'projects/p1': { title_ar: 'مشروع' }, 'public_demands/d1': { text_ar: 'مطلوب شقة' }
  };
  const r = await fetch(`${HOST}/v1/${NAME}:commit`, { method: 'POST', headers: owner, body: JSON.stringify({ writes: Object.entries(docs).map(([k, d]) => ({ update: { name: `${NAME}/${k}`, fields: toFirestore(d).mapValue.fields } })) }) });
  assert.ok(r.ok);
});
after(() => { if (!kept) delete process.env.FIRESTORE_EMULATOR_HOST; });

test('the catalog reads and returns the listings on the site, and says it is complete', async () => {
  const asked = [];
  const real = globalThis.fetch;
  globalThis.fetch = (url, init) => { asked.push(String(url)); return real(url, init); };
  let body;
  try { body = await (await GET()).json(); } finally { globalThis.fetch = real; }
  assert.equal(body.complete, true);
  assert.deepEqual(body.properties.filter((p) => !p.deleted).map((p) => p.id).sort(), ['live', 'sold']);
  assert.deepEqual(body.properties.filter((p) => p.deleted).map((p) => Object.keys(p).sort()), [['deleted', 'id', 'updatedAt']], 'one waiting for approval leaks nothing');
  assert.deepEqual([body.projects.length, body.demands.length], [1, 1]);
  assert.ok(!asked.some((u) => /\/properties\?/.test(u)), 'the whole collection is never listed');
});

test('the newest change and the counts tell whether the saved copy still holds', async () => {
  const { newestQuery, countQuery, newestOf, countOf, siteListingsQuery } = await import('../../api/_catalog-core.js');
  const ask = async (method, body) => (await fetch(`${HOST}/v1/${NAME}:${method}`, { method: 'POST', headers: owner, body: JSON.stringify(body) })).json();
  const save = (id, d) => fetch(`${HOST}/v1/${NAME}/${id}`, { method: 'PATCH', headers: owner, body: JSON.stringify({ fields: toFirestore(d).mapValue.fields }) });
  await save('properties/live', { title_ar: 'شقة', status: 'published', updatedAt: '2026-12-26T10:00:00.000Z' });
  const marks = async () => [newestOf(await ask('runQuery', newestQuery('properties'))), countOf(await ask('runAggregationQuery', countQuery(siteListingsQuery().structuredQuery)))];
  assert.deepEqual(await marks(), ['2026-12-26T10:00:00.000Z', 3]);
  await save('properties/sold', { title_ar: 'شقة', status: 'hidden', updatedAt: '2026-12-26T11:00:00.000Z' });
  assert.deepEqual(await marks(), ['2026-12-26T11:00:00.000Z', 2]);
  await fetch(`${HOST}/v1/${NAME}/projects/p1`, { method: 'GET', headers: owner });
  assert.equal(countOf(await ask('runAggregationQuery', countQuery({ from: [{ collectionId: 'projects' }] }))), 1);
});
