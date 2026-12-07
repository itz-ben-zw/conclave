import { describe, expect, it } from 'vitest';
import {
  decryptProviderCredential,
  encryptProviderCredential,
  loadCredentialEncryptionKey,
} from './credential-crypto';

const key = Buffer.alloc(32, 7);
const owner = 'user-123';

describe('provider credential encryption', () => {
  it('round-trips a credential for its owner and provider', () => {
    const encrypted = encryptProviderCredential('sk-test-secret', owner, 'openai', key);
    expect(encrypted).not.toContain('sk-test-secret');
    expect(decryptProviderCredential(encrypted, owner, 'openai', key)).toBe('sk-test-secret');
  });

  it('uses a fresh nonce for each encryption', () => {
    const first = encryptProviderCredential('same-secret', owner, 'openai', key);
    const second = encryptProviderCredential('same-secret', owner, 'openai', key);
    expect(first).not.toBe(second);
  });

  it('rejects ciphertext modified after encryption', () => {
    const encrypted = encryptProviderCredential('sk-test-secret', owner, 'openai', key);
    const parts = encrypted.split('.');
    parts[3] = `${parts[3]!.startsWith('A') ? 'B' : 'A'}${parts[3]!.slice(1)}`;
    expect(() => decryptProviderCredential(parts.join('.'), owner, 'openai', key)).toThrow();
  });

  it('binds ciphertext to its user and provider', () => {
    const encrypted = encryptProviderCredential('sk-test-secret', owner, 'openai', key);
    expect(() => decryptProviderCredential(encrypted, 'another-user', 'openai', key)).toThrow();
    expect(() => decryptProviderCredential(encrypted, owner, 'anthropic', key)).toThrow();
  });

  it('rejects unknown envelope versions and malformed values', () => {
    expect(() => decryptProviderCredential('v2.a.b.c', owner, 'openai', key)).toThrow();
    expect(() => decryptProviderCredential('not-a-ciphertext', owner, 'openai', key)).toThrow();
  });

  it('requires a configured base64-encoded 32-byte master key', () => {
    expect(() => loadCredentialEncryptionKey('')).toThrow(/required/);
    expect(() => loadCredentialEncryptionKey(Buffer.alloc(16).toString('base64'))).toThrow(/32-byte/);
    expect(loadCredentialEncryptionKey(Buffer.alloc(32, 9).toString('base64'))).toHaveLength(32);
  });
});
