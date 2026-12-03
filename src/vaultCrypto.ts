import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export interface SafeStorageAdapter {
  isEncryptionAvailable: () => boolean;
  encryptString: (plainText: string) => Buffer;
  decryptString: (encrypted: Buffer) => string;
}

interface EncryptedEnvelope {
  v: 1;
  alg: 'aes-256-gcm';
  iv: string;
  tag: string;
  data: string;
}

interface KeyFilePayload {
  wrapped: boolean;
  key: string;
}

/**
 * Encrypts a UTF-8 Vault JSON payload using AES-256-GCM with a random 12-byte IV.
 */
export function encryptVaultPayload(plaintextUtf8: string, masterKey: Buffer): string {
  if (masterKey.length !== 32) {
    throw new Error('Vault master key must be 32 bytes (256 bits).');
  }

  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', masterKey, iv);
  const encrypted = Buffer.concat([cipher.update(plaintextUtf8, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  const envelope: EncryptedEnvelope = {
    v: 1,
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
  };

  return JSON.stringify(envelope);
}

/**
 * Decrypts and authenticates an AES-256-GCM Vault envelope.
 * Throws if the ciphertext or auth tag has been tampered with or the wrong key is supplied.
 */
export function decryptVaultPayload(rawEnvelopeUtf8: string, masterKey: Buffer): string {
  if (masterKey.length !== 32) {
    throw new Error('Vault master key must be 32 bytes (256 bits).');
  }

  const parsed = JSON.parse(rawEnvelopeUtf8) as Partial<EncryptedEnvelope>;
  if (parsed.v !== 1 || parsed.alg !== 'aes-256-gcm' || !parsed.iv || !parsed.tag || !parsed.data) {
    throw new Error('Invalid encrypted Vault envelope format.');
  }

  const iv = Buffer.from(parsed.iv, 'base64');
  const tag = Buffer.from(parsed.tag, 'base64');
  const ciphertext = Buffer.from(parsed.data, 'base64');

  const decipher = createDecipheriv('aes-256-gcm', masterKey, iv);
  decipher.setAuthTag(tag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

/**
 * Loads an existing 256-bit Vault master key or generates and wraps a new one
 * using Electron's OS keychain (`safeStorage`) when available.
 */
export function loadOrCreateMasterKey(keyFilePath: string, safeStorage?: SafeStorageAdapter): Buffer {
  if (existsSync(keyFilePath)) {
    const raw = readFileSync(keyFilePath, 'utf8');
    const parsed = JSON.parse(raw) as KeyFilePayload;
    if (parsed.wrapped && safeStorage?.isEncryptionAvailable()) {
      const hex = safeStorage.decryptString(Buffer.from(parsed.key, 'base64'));
      const key = Buffer.from(hex, 'hex');
      if (key.length === 32) return key;
    } else if (!parsed.wrapped) {
      const key = Buffer.from(parsed.key, 'hex');
      if (key.length === 32) return key;
    }
  }

  const freshKey = randomBytes(32);
  const hexKey = freshKey.toString('hex');
  mkdirSync(dirname(keyFilePath), { recursive: true });

  let payload: KeyFilePayload;
  if (safeStorage?.isEncryptionAvailable()) {
    const encrypted = safeStorage.encryptString(hexKey);
    payload = { wrapped: true, key: encrypted.toString('base64') };
  } else {
    payload = { wrapped: false, key: hexKey };
  }

  const tmpPath = `${keyFilePath}.tmp`;
  writeFileSync(tmpPath, JSON.stringify(payload), 'utf8');
  renameSync(tmpPath, keyFilePath);
  return freshKey;
}
