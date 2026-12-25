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
