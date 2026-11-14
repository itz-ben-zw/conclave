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

describe('usage budget API', () => {
  let app: FastifyInstance | undefined;
  const suffix = Date.now();
  const ownerEmail = `usage-owner-${suffix}@example.test`;
  const otherEmail = `usage-other-${suffix}@example.test`;
  const password = 'integration-test-password-2026';
  let ownerId = '';
  let otherId = '';
  let ownerCookie = '';
  let otherCookie = '';

  beforeAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { in: [ownerEmail, otherEmail] } },
    });
    app = buildApp();

    const register = async (email: string, name: string) => {
      const response = await app!.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: { email, password, name },
      });
      expect(response.statusCode).toBe(201);
      return sessionCookie(response);
    };

    ownerCookie = await register(ownerEmail, 'Usage Owner');
    otherCookie = await register(otherEmail, 'Other User');
    ownerId = (await prisma.user.findUniqueOrThrow({ where: { email: ownerEmail } })).id;
    otherId = (await prisma.user.findUniqueOrThrow({ where: { email: otherEmail } })).id;
  });

  afterAll(async () => {
    if (app) await app.close();
    await prisma.user.deleteMany({
      where: { email: { in: [ownerEmail, otherEmail] } },
    });
    await prisma.$disconnect();
  });

  it('requires authentication and fails closed until a budget is configured', async () => {
    const server = app!;
    const unauthenticated = await server.inject({
      method: 'GET',
      url: '/api/v1/usage/budget',
    });
    expect(unauthenticated.statusCode).toBe(401);

    const unconfigured = await server.inject({
      method: 'GET',
      url: '/api/v1/usage/budget',
      headers: { cookie: ownerCookie },
    });
    expect(unconfigured.statusCode).toBe(200);
    expect(unconfigured.json()).toMatchObject({
      configured: false,
      monthlyLimitMicroUsd: null,
      spentMicroUsd: '0',
      reservedMicroUsd: '0',
    });
    expect(unconfigured.headers['cache-control']).toBe('no-store');
  });

  it('validates integer micro-USD and stores the cap per user', async () => {
    const server = app!;
    const invalid = await server.inject({
      method: 'PUT',
      url: '/api/v1/usage/budget',
      headers: { cookie: ownerCookie },
      payload: { monthlyLimitMicroUsd: '1.25' },
    });
    expect(invalid.statusCode).toBe(400);

    const saved = await server.inject({
      method: 'PUT',
      url: '/api/v1/usage/budget',
      headers: { cookie: ownerCookie },
      payload: { monthlyLimitMicroUsd: '10000000' },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().monthlyLimitMicroUsd).toBe('10000000');

    const ownerRead = await server.inject({
      method: 'GET',
      url: '/api/v1/usage/budget',
      headers: { cookie: ownerCookie },
    });
    expect(ownerRead.json()).toMatchObject({
      configured: true,
      monthlyLimitMicroUsd: '10000000',
      remainingMicroUsd: '10000000',
    });

    const otherRead = await server.inject({
      method: 'GET',
      url: '/api/v1/usage/budget',
      headers: { cookie: otherCookie },
    });
    expect(otherRead.json()).toMatchObject({
      configured: false,
      monthlyLimitMicroUsd: null,
    });
    expect(await prisma.usageBudget.findUnique({ where: { userId: otherId } })).toBeNull();
  });

  it('keeps usage ledger rows owner-scoped and serializes BigInt values safely', async () => {
    const periodStart = new Date(Date.UTC(
      new Date().getUTCFullYear(),
      new Date().getUTCMonth(),
      1
    ));
    await prisma.usageBudgetPeriod.create({
      data: {
        userId: ownerId,
        periodStart,
        committedMicroUsd: 2_000n,
        reservedMicroUsd: 500n,
        spentMicroUsd: 1_500n,
      },
    });
    await prisma.usageLedger.create({
      data: {
        userId: ownerId,
        periodStart,
        eventType: 'SETTLED',
        entryKey: `usage-api-owner-${suffix}:settled`,
        reservationKey: `usage-api-owner-${suffix}`,
        attemptKey: `usage-api-owner-${suffix}`,
        provider: 'openai',
        model: 'gpt-4o',
        roomId: 'room-test',
        agentId: 'agent-test',
        agentRunId: 'run-test',
        attempt: 1,
        estimatedCostMicroUsd: 2_000n,
        reservedMicroUsd: 2_000n,
        actualCostMicroUsd: 1_500n,
        usageStatus: 'reported',
      },
    });

    const ownerSummary = await app!.inject({
      method: 'GET',
      url: '/api/v1/usage/summary',
      headers: { cookie: ownerCookie },
    });
    expect(ownerSummary.statusCode).toBe(200);
    expect(ownerSummary.json()).toMatchObject({
      configured: true,
      monthlyLimitMicroUsd: '10000000',
      spentMicroUsd: '1500',
      reservedMicroUsd: '500',
      committedMicroUsd: '2000',
    });
    expect(ownerSummary.json().recentEntries).toHaveLength(1);
    expect(ownerSummary.json().recentEntries[0].actualCostMicroUsd).toBe('1500');

    const otherSummary = await app!.inject({
      method: 'GET',
      url: '/api/v1/usage/summary',
      headers: { cookie: otherCookie },
    });
    expect(otherSummary.statusCode).toBe(200);
    expect(otherSummary.json().recentEntries).toHaveLength(0);

    const otherLedger = await app!.inject({
      method: 'GET',
      url: '/api/v1/usage/ledger',
      headers: { cookie: otherCookie },
    });
    expect(otherLedger.json().entries).toHaveLength(0);
  });

  it('will not lower a monthly cap beneath already committed usage', async () => {
    const response = await app!.inject({
      method: 'PUT',
      url: '/api/v1/usage/budget',
      headers: { cookie: ownerCookie },
      payload: { monthlyLimitMicroUsd: '1000' },
    });
    expect(response.statusCode).toBe(409);
  });
});
