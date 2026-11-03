import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { prisma } from '../lib/db';
import { buildApp } from '../server';

describe('email/password authentication integration', () => {
  let app: FastifyInstance | undefined;
  const email = 'conclave-auth-' + Date.now() + '@example.test';
  const password = 'correct-horse-battery-staple-2026';

  beforeAll(async () => {
    await prisma.user.deleteMany({ where: { email } });
    app = buildApp();
  });

  afterAll(async () => {
    if (app) await app.close();
    await prisma.user.deleteMany({ where: { email } });
    await prisma.$disconnect();
  });

  it('registers, restores, signs out and signs back in with a persistent session', async () => {
    const server = app!;
    const registration = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email, password, name: 'Integration Test' },
    });

    expect(registration.statusCode).toBe(201);
    expect(registration.json().user.email).toBe(email);

    const registrationCookieHeader = registration.headers['set-cookie'];
    const registrationCookie = Array.isArray(registrationCookieHeader)
      ? registrationCookieHeader[0]
      : registrationCookieHeader;
    expect(registrationCookie).toBeTruthy();

    const sessionResponse = await server.inject({
      method: 'GET',
      url: '/api/v1/auth/session',
      headers: { cookie: String(registrationCookie).split(';')[0] },
    });
    expect(sessionResponse.statusCode).toBe(200);
    expect(sessionResponse.json().user.email).toBe(email);

    const signOut = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-out',
      headers: { cookie: String(registrationCookie).split(';')[0] },
    });
    expect(signOut.statusCode).toBe(200);

    const signedOutSession = await server.inject({
      method: 'GET',
      url: '/api/v1/auth/session',
      headers: { cookie: String(registrationCookie).split(';')[0] },
    });
    expect(signedOutSession.statusCode).toBe(401);

    const signIn = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-in',
      payload: { email, password },
    });
    expect(signIn.statusCode).toBe(200);
    expect(signIn.json().user.email).toBe(email);
    expect(signIn.headers['set-cookie']).toBeTruthy();

    const invalidPassword = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-in',
      payload: { email, password: 'wrong-password-12345' },
    });
    expect(invalidPassword.statusCode).toBe(401);
  });
});
