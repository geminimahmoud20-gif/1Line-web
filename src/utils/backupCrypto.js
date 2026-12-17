// =============================================================
//  Real, browser-native encryption for the manual CRM backup file (SystemBackupTab).
//
//  AES-256-GCM, key derived from the admin's passphrase with PBKDF2 (210k rounds, random salt),
//  via the Web Crypto API already built into every browser — no crypto library to ship.
//  The file is a plain JSON envelope so it still downloads/uploads as .json:
//    { onelineBackup: 1, salt, iv, iterations, ciphertext }  (salt/iv/ciphertext are base64)
//  Unrelated to, and not compatible with, the .1lbk format scripts/backup-format.mjs produces for
//  the nightly full-database backup — that one runs in Node and is restored with its own script.
// =============================================================

const ITERATIONS = 210_000;
const MIN_PASSPHRASE_LENGTH = 8;

const toBase64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const fromBase64 = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));

async function deriveKey(passphrase, salt, usage) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage]
  );
}

export function checkBackupPassphrase(passphrase) {
  if (typeof passphrase !== 'string' || passphrase.trim().length < MIN_PASSPHRASE_LENGTH) {
    throw new Error(`Passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters.`);
  }
}

/** Encrypts a JSON-serializable object into the envelope above. */
export async function encryptBackup(data, passphrase) {
  checkBackupPassphrase(passphrase);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt, 'encrypt');
  const plaintext = new TextEncoder().encode(JSON.stringify(data));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
  return {
    onelineBackup: 1,
    createdAt: new Date().toISOString(),
    iterations: ITERATIONS,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(ciphertext)
  };
}

/** True for a file this module encrypted (vs. an older, plain backup JSON). */
export function isEncryptedBackup(parsed) {
  return Boolean(parsed && typeof parsed === 'object' && parsed.onelineBackup === 1 && parsed.salt && parsed.iv && parsed.ciphertext);
}

/** Decrypts an envelope from encryptBackup(). Throws a plain, user-facing message on a wrong passphrase. */
export async function decryptBackup(envelope, passphrase) {
  checkBackupPassphrase(passphrase);
  const salt = fromBase64(envelope.salt);
  const iv = fromBase64(envelope.iv);
  const key = await deriveKey(passphrase, salt, 'decrypt');
  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      fromBase64(envelope.ciphertext)
    );
    return JSON.parse(new TextDecoder().decode(plaintext));
  } catch {
    throw new Error('Wrong passphrase, or the file is damaged.');
  }
}
