import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { encrypt, decrypt, PARENTS } from '../../scripts/backup-format.mjs';

const pass = 'correct horse battery staple';
const sample = { format: 1, collections: { lead_contacts: [{ id: 'L1', data: { phone: '+201012345678' } }] } };

test('backup files round-trip and never contain the data in readable form', () => {
  const file = encrypt(sample, pass);
  assert.ok(!file.includes(Buffer.from('201012345678')));
  assert.deepEqual(decrypt(file, pass), sample);
  assert.notDeepEqual(encrypt(sample, pass), file, 'fresh salt/iv every time');
});

test('a wrong passphrase or a tampered file is refused', () => {
  const file = encrypt(sample, pass);
  assert.throws(() => decrypt(file, 'another passphrase'), /Wrong passphrase/);
  const tampered = Buffer.from(file);
  tampered[tampered.length - 1] ^= 1;
  assert.throws(() => decrypt(tampered, pass), /Wrong passphrase|damaged/);
  assert.throws(() => decrypt(Buffer.from('not a backup'), pass), /Not a 1Line backup/);
});

test('short or missing passphrases are rejected', () => {
  assert.throws(() => encrypt(sample, 'short'), /BACKUP_PASSPHRASE/);
  assert.throws(() => encrypt(sample, undefined), /BACKUP_PASSPHRASE/);
});

test('every collection with sub-collections in the rules is backed up in full', () => {
  const rules = fs.readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
  let parent = '';
  const parents = new Set();
  for (const line of rules.split('\n')) {
    const m = line.match(/^( +)match \/([a-z_]+)\/\{/);
    if (!m) continue;
    if (m[1].length === 4) [, , parent] = m;
    else if (m[1].length > 4) parents.add(parent);
  }
  assert.ok(parents.size >= 3);
  for (const p of parents) assert.ok(PARENTS.has(p), `${p} has sub-collections: add it to PARENTS in scripts/backup-format.mjs`);
});
