import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const s = await import('../../src/utils/offlineSession.js');
const j = await import('../../src/utils/syncJournal.js');
const { addedEntries, newestFirst } = await import('../../src/utils/leadHistoryMerge.js');
const { crmFiles } = await import('../../scripts/vite-crm-offline.mjs');

const DAY = 86_400_000;
const NOW = Date.now();
const signIn = async (at = NOW, claims = { role: 'super_admin', admin: true }) => {
  await s.rememberPassword({ uid: 'u1', email: 'Boss@x.com', password: 'secret-1' }, 1000);
  s.rememberClaims('u1', { ...claims, email: 'boss@x.com' }, at);
};
beforeEach(() => { store.clear(); j.clearJournal(); });

test('the remembered password opens the device; a wrong one or another account does not', async () => {
  await signIn();
  assert.deepEqual(await s.checkPasswordOffline('boss@x.com ', 'secret-1', NOW), { ok: true, uid: 'u1' });
  assert.equal((await s.checkPasswordOffline('boss@x.com', 'secret-2', NOW)).reason, 'wrong');
  assert.equal((await s.checkPasswordOffline('other@x.com', 'secret-1', NOW)).reason, 'no-device');
  assert.ok(![...store.values()].some((v) => v.includes('secret-1')), 'the password is never stored');
});

test('without the server, access ends after the allowed days, and a clock set back does not extend it', async () => {
  await signIn(NOW, { role: 'sales_agent', staff: true });
  const late = NOW + (s.OFFLINE_DAYS + 1) * DAY;
  assert.equal((await s.checkPasswordOffline('boss@x.com', 'secret-1', late)).reason, 'expired');
  assert.equal(s.offlineClaims('u1', late), null);
  assert.equal(s.offlineClaims('u1', NOW - 2 * DAY), null);
  assert.equal(s.offlineClaims('u1', NOW).role, 'sales_agent');
  assert.equal(s.offlineClaims('u2', NOW), null);
});

test('the general manager has no limit; a sales manager does', async () => {
  const late = NOW + 400 * DAY;
  await signIn();
  assert.equal((await s.checkPasswordOffline('boss@x.com', 'secret-1', late)).ok, true);
  assert.equal((await s.checkPasswordOffline('boss@x.com', 'nope', late)).reason, 'wrong');
  assert.equal(s.offlineClaims('u1', late).role, 'super_admin');
  store.clear();
  await signIn(NOW, { role: 'sales_manager', staff: true });
  assert.equal((await s.checkPasswordOffline('boss@x.com', 'secret-1', late)).reason, 'expired');
});

test('signing out forgets the member and asks for the saved data to be erased once', async () => {
  await signIn();
  j.addEntry([{ type: 'set', path: 'leads/a', data: { name: 'x' } }]);
  s.markWipe();
  assert.equal(s.deviceOwner(), null);
  assert.equal(j.pendingCount(), 0);
  assert.equal(s.takeWipe(), true);
  assert.equal(s.takeWipe(), false);
});

test('after the connection returns, only refused changes are reported', () => {
  const e = (id, ...ops) => ({ id, state: 'queued', ops });
  const list = [
    e('new', { type: 'set', path: 'leads/a', f: { name: 'أ' } }),
    e('gone', { type: 'update', path: 'crm_tasks/t', f: { status: 'done' } }),
    e('old', { type: 'update', path: 'leads/b', f: { status: 'contacted', lastActivityAt: '1' } }),
    e('newer', { type: 'update', path: 'leads/b', f: { status: 'viewing', lastActivityAt: '2' } }),
    e('refused', { type: 'update', path: 'leads/c', f: { status: 'closed', lastActivityAt: '3' } }),
    e('del', { type: 'delete', path: 'leads/d' }),
    e('unread', { type: 'set', path: 'leads/z', f: { name: 'ي' } })
  ];
  const docs = new Map([
    ['leads/a', { name: 'أ' }], ['crm_tasks/t', null], ['leads/b', { status: 'viewing', lastActivityAt: '2' }],
    ['leads/c', { status: 'new', lastActivityAt: '0' }], ['leads/d', null]
  ]);
  assert.deepEqual(j.unsavedEntries(list, docs).map((x) => x.id), ['gone', 'refused']);
});

test('an offline edit adds its own log lines and keeps a colleague\'s', () => {
  const a = { timestamp: '2026-12-20T08:00:00Z', action: 'أ' };
  const b = { action: 'ب', timestamp: '2026-12-24T10:00:00Z' };
  assert.deepEqual(addedEntries([{ action: 'أ', timestamp: a.timestamp }], [b, a]), [b]);
  assert.equal(addedEntries([a], [a]), null);
  assert.equal(addedEntries([a, b], [b]), null, 'a line removed on purpose is saved as the whole list');
  assert.deepEqual(newestFirst({ activityLogs: [a, b] }).activityLogs, [b, a]);
  const inOrder = { activityLogs: [b, a] };
  assert.equal(newestFirst(inOrder), inOrder);
});

test('the saved files are the CRM\'s, not the other pages of the site', () => {
  const page = (n) => `/x/src/pages/${n}.jsx`;
  const css = (f) => ({ importedCss: new Set([f]) });
  const { entry, files } = crmFiles([
    { fileName: 'i.js', isEntry: true, imports: ['v.js'], dynamicImports: ['crm.js', 'home.js', 'fb.js'] },
    { fileName: 'v.js' }, { fileName: 'fb.js' },
    { fileName: 'crm.js', facadeModuleId: page('CrmPage'), imports: ['i.js'], dynamicImports: ['tab.js'], viteMetadata: css('crm.css') },
    { fileName: 'tab.js' }, { fileName: 'home.js', facadeModuleId: page('HomePage'), dynamicImports: ['h2.js'] }, { fileName: 'h2.js' }
  ]);
  assert.equal(entry, '/i.js');
  assert.deepEqual(files, ['/crm.css', '/crm.js', '/fb.js', '/i.js', '/tab.js', '/v.js']);
});

test('every CRM service saves through offlineWrites, so none of them hangs without internet', async () => {
  const fs = await import('node:fs');
  const dir = new URL('../../src/services/', import.meta.url);
  // Visitors' counters and error reports are never queued
  const direct = fs.readdirSync(dir).filter((f) => f.endsWith('.js') && !['offlineWrites.js', 'adStats.js', 'clientErrors.js'].includes(f))
    .filter((f) => [...fs.readFileSync(new URL(f, dir), 'utf8').matchAll(/import \{([^}]*)\} from 'firebase\/firestore'/g)]
      .some((m) => /\b(setDoc|addDoc|updateDoc|deleteDoc|writeBatch)\b/.test(m[1])));
  assert.deepEqual(direct, []);
});
