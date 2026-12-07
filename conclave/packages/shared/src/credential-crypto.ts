import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { ProviderName } from './types';

const ALGORITHM = 'aes-256-gcm';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const VERSION = 'v1';

/**
 * Loads the application-level encryption key from a base64-encoded 32-byte
 * secret. Keep this key outside the database and source control. API and
 * worker processes must receive the same value.
 */
export function loadCredentialEncryptionKey(
  encodedKey = process.env.CONCLAVE_CREDENTIALS_KEY
): Buffer {
  if (!encodedKey) {
    throw new Error('CONCLAVE_CREDENTIALS_KEY is required to use stored provider credentials');
  }

  const key = Buffer.from(encodedKey, 'base64');
  if (
    key.length !== KEY_BYTES ||
    key.toString('base64').replace(/=+$/, '') !== encodedKey.replace(/=+$/, '')
  ) {
    throw new Error('CONCLAVE_CREDENTIALS_KEY must be a base64-encoded 32-byte key');
  }

  return key;
}

function getAssociatedData(userId: string, provider: ProviderName): Buffer {
  if (!userId.trim()) throw new Error('Credential owner is required');
  return Buffer.from(`conclave:provider-credential:v1:\u0000${userId}\u0000${provider}`, 'utf8');
}

/**
 * Envelope format: v1.<iv>.<auth-tag>.<ciphertext>, with binary fields in
 * base64url. Associated data binds ciphertext to its owner and provider.
 */
export function encryptProviderCredential(
  plaintext: string,
  userId: string,
  provider: ProviderName,
  key: Buffer
): string {
  if (!plaintext) throw new Error('Provider credential cannot be empty');
  if (key.length !== KEY_BYTES) throw new Error('Credential encryption key must be 32 bytes');

  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  cipher.setAAD(getAssociatedData(userId, provider));
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return [VERSION, iv.toString('base64url'), tag.toString('base64url'), ciphertext.toString('base64url')].join('.');
}

export function decryptProviderCredential(
  envelope: string,
  userId: string,
  provider: ProviderName,
  key: Buffer
): string {
  if (key.length !== KEY_BYTES) throw new Error('Credential encryption key must be 32 bytes');

  const parts = envelope.split('.');
  if (parts.length !== 4 || parts[0] !== VERSION) {
    throw new Error('Unsupported provider credential ciphertext format');
  }

  const [, encodedIv, encodedTag, encodedCiphertext] = parts;
  const iv = Buffer.from(encodedIv!, 'base64url');
  const tag = Buffer.from(encodedTag!, 'base64url');
  const ciphertext = Buffer.from(encodedCiphertext!, 'base64url');
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES || ciphertext.length === 0) {
    throw new Error('Invalid provider credential ciphertext');
  }

  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAAD(getAssociatedData(userId, provider));
  decipher.setAuthTag(tag);

  try {
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('Provider credential could not be decrypted');
  }
}
