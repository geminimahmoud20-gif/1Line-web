import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encryptBackup, decryptBackup, isEncryptedBackup, checkBackupPassphrase } from '../../src/utils/backupCrypto.js';

const pass = 'correct horse battery';
const sample = { leads: [{ id: 'L1', phone: '+201012345678' }], properties: [{ id: 'P1' }] };

test('a backup round-trips and never contains the data in readable form', async () => {
  const envelope = await encryptBackup(sample, pass);
  assert.equal(isEncryptedBackup(envelope), true);
  assert.ok(!JSON.stringify(envelope).includes('201012345678'));
  assert.deepEqual(await decryptBackup(envelope, pass), sample);
});

test('a fresh salt/iv is used every time, so the same data encrypts differently', async () => {
  const a = await encryptBackup(sample, pass);
  const b = await encryptBackup(sample, pass);
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.iv, b.iv);
  assert.notEqual(a.ciphertext, b.ciphertext);
});

test('a wrong passphrase or a tampered file is refused, not silently decrypted', async () => {
  const envelope = await encryptBackup(sample, pass);
  await assert.rejects(() => decryptBackup(envelope, 'a different passphrase'), /Wrong passphrase/);
  const tampered = { ...envelope, ciphertext: envelope.ciphertext.slice(0, -4) + 'AAAA' };
  await assert.rejects(() => decryptBackup(tampered, pass), /Wrong passphrase/);
});

test('short or missing passphrases are rejected up front', async () => {
  await assert.rejects(() => encryptBackup(sample, 'short'));
  await assert.rejects(() => encryptBackup(sample, undefined));
  assert.throws(() => checkBackupPassphrase('short'));
  assert.doesNotThrow(() => checkBackupPassphrase('eight+chars'));
});

test('isEncryptedBackup tells an encrypted file apart from an older plain backup', () => {
  assert.equal(isEncryptedBackup({ leads: [] }), false);
  assert.equal(isEncryptedBackup([{ id: 'L1' }]), false);
  assert.equal(isEncryptedBackup(null), false);
  assert.equal(isEncryptedBackup({ onelineBackup: 1, salt: 'a', iv: 'b', ciphertext: 'c' }), true);
});
