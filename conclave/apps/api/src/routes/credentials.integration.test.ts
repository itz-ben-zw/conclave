import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { prisma } from '../lib/db';
import { buildApp } from '../server';

function sessionCookie(response: { headers: Record<string, unknown> }): string {
  const header = response.headers['set-cookie'];
  const value = Array.isArray(header) ? header[0] : header;
  if (!value) throw new Error('Expected authentication response to set a session cookie');
  return String(value).split(';')[0]!;
}

describe('provider credential API', () => {
  let app: FastifyInstance | undefined;
  const suffix = Date.now();
  const ownerEmail = `credential-owner-${suffix}@example.test`;
  const otherEmail = `credential-other-${suffix}@example.test`;
  const password = 'integration-test-password-2026';
  const previousKey = process.env.CONCLAVE_CREDENTIALS_KEY;
  const testKey = Buffer.alloc(32, 11).toString('base64');

  beforeAll(async () => {
    process.env.CONCLAVE_CREDENTIALS_KEY = testKey;
    await prisma.user.deleteMany({
      where: { email: { in: [ownerEmail, otherEmail] } },
    });
    app = buildApp();
  });

  afterAll(async () => {
    if (app) await app.close();
    await prisma.user.deleteMany({
      where: { email: { in: [ownerEmail, otherEmail] } },
    });
    await prisma.$disconnect();
    if (previousKey === undefined) delete process.env.CONCLAVE_CREDENTIALS_KEY;
    else process.env.CONCLAVE_CREDENTIALS_KEY = previousKey;
  });

  it('stores encrypted credentials privately and never returns the secret', async () => {
    const server = app!;
    const register = async (email: string, name: string) => {
      const response = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: { email, password, name },
      });
      expect(response.statusCode).toBe(201);
      return sessionCookie(response);
    };

    const ownerCookie = await register(ownerEmail, 'Credential Owner');
    const otherCookie = await register(otherEmail, 'Other User');

    const unauthenticated = await server.inject({
      method: 'PUT',
      url: '/api/v1/credentials/openai',
      payload: { apiKey: 'sk-private-test-key' },
    });
    expect(unauthenticated.statusCode).toBe(401);

    const saved = await server.inject({
      method: 'PUT',
      url: '/api/v1/credentials/openai',
      headers: { cookie: ownerCookie },
      payload: { apiKey: 'sk-private-test-key' },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().credential.provider).toBe('openai');
    expect(JSON.stringify(saved.json())).not.toContain('sk-private-test-key');
    expect(saved.headers['cache-control']).toBe('no-store');

    const stored = await prisma.providerCredential.findUnique({
      where: {
        userId_provider: {
          userId: (await prisma.user.findUniqueOrThrow({ where: { email: ownerEmail } })).id,
          provider: 'openai',
        },
      },
    });
    expect(stored?.encryptedSecret).toBeTruthy();
    expect(stored?.encryptedSecret).not.toContain('sk-private-test-key');

    const ownerList = await server.inject({
      method: 'GET',
      url: '/api/v1/credentials',
      headers: { cookie: ownerCookie },
    });
    expect(ownerList.statusCode).toBe(200);
    expect(ownerList.json().credentials).toHaveLength(1);
    expect(JSON.stringify(ownerList.json())).not.toContain('encryptedSecret');

    const otherList = await server.inject({
      method: 'GET',
      url: '/api/v1/credentials',
      headers: { cookie: otherCookie },
    });
    expect(otherList.statusCode).toBe(200);
    expect(otherList.json().credentials).toHaveLength(0);

    const unsupported = await server.inject({
      method: 'PUT',
      url: '/api/v1/credentials/unknown-provider',
      headers: { cookie: ownerCookie },
      payload: { apiKey: 'sk-private-test-key' },
    });
    expect(unsupported.statusCode).toBe(400);

    const otherDelete = await server.inject({
      method: 'DELETE',
      url: '/api/v1/credentials/openai',
      headers: { cookie: otherCookie },
    });
    expect(otherDelete.statusCode).toBe(200);
    expect(otherDelete.json()).toEqual({ ok: true, deleted: false });

    const stillOwned = await prisma.providerCredential.findUnique({
      where: {
        userId_provider: {
          userId: (await prisma.user.findUniqueOrThrow({ where: { email: ownerEmail } })).id,
          provider: 'openai',
        },
      },
    });
    expect(stillOwned).not.toBeNull();

    const deleted = await server.inject({
      method: 'DELETE',
      url: '/api/v1/credentials/openai',
      headers: { cookie: ownerCookie },
    });
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json()).toEqual({ ok: true, deleted: true });
  });
});
