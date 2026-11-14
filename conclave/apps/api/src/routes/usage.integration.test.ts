import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { prisma } from '../lib/db';
import {
  markUsageReservationUnknown,
  reconcileUnknownUsageReservation,
  reserveUsageReservation,
  settleUsageReservation,
  UsageBudgetExceededError,
  UsageAdjustmentConflictError,
  UsageReservationNotFoundError,
} from '@conclave/db';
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
  const concurrentEmail = `usage-concurrent-${suffix}@example.test`;
  const password = 'integration-test-password-2026';
  let ownerId = '';
  let otherId = '';
  let concurrentUserId = '';
  let ownerCookie = '';
  let otherCookie = '';

  beforeAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { in: [ownerEmail, otherEmail, concurrentEmail] } },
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
    await register(concurrentEmail, 'Concurrent Budget User');
    ownerId = (await prisma.user.findUniqueOrThrow({ where: { email: ownerEmail } })).id;
    otherId = (await prisma.user.findUniqueOrThrow({ where: { email: otherEmail } })).id;
    concurrentUserId = (await prisma.user.findUniqueOrThrow({ where: { email: concurrentEmail } })).id;
  });

  afterAll(async () => {
    if (app) await app.close();
    await prisma.user.deleteMany({
      where: { email: { in: [ownerEmail, otherEmail, concurrentEmail] } },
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

  it('returns the versioned supported model pricing catalogue without exposing implementation secrets', async () => {
    const response = await app!.inject({
      method: 'GET',
      url: '/api/v1/usage/pricing',
      headers: { cookie: ownerCookie },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toMatchObject({
      catalogVersion: '2026-11-14',
      currency: 'USD',
      unit: 'per 1,000,000 text tokens',
    });
    expect(response.json().models).toEqual(expect.arrayContaining([
      expect.objectContaining({
        provider: 'openai',
        model: 'gpt-4o',
        inputUsdPerMillion: '2.5',
        outputUsdPerMillion: '10',
      }),
      expect.objectContaining({
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        inputUsdPerMillion: '0.3',
        outputUsdPerMillion: '2.5',
      }),
    ]));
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

  it('serializes concurrent PostgreSQL reservations so the monthly cap cannot be oversubscribed', async () => {
    await prisma.usageBudget.create({
      data: { userId: concurrentUserId, monthlyLimitMicroUsd: 100_000n },
    });

    const reservationInput = (attempt: number) => ({
      userId: concurrentUserId,
      provider: 'openai',
      model: 'gpt-4o',
      roomId: 'concurrent-room',
      agentId: 'concurrent-agent',
      agentRunId: 'concurrent-run',
      attempt,
      attemptKey: `concurrent-attempt-${attempt}`,
      estimatedInputTokens: 1_000,
      estimatedOutputTokens: 500,
      estimatedCostMicroUsd: 60_000n,
      pricingCatalogVersion: 'integration-test',
      inputRateMicroUsdPerMillion: 2_500_000n,
      outputRateMicroUsdPerMillion: 10_000_000n,
    });

    await expect(reserveUsageReservation(prisma, {
      ...reservationInput(99),
      attemptKey: 'invalid-token-estimate',
      estimatedInputTokens: 1.5,
    })).rejects.toThrow(RangeError);

    const results = await Promise.allSettled([
      reserveUsageReservation(prisma, reservationInput(1)),
      reserveUsageReservation(prisma, reservationInput(2)),
      reserveUsageReservation(prisma, reservationInput(3)),
    ]);
    const successful = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(successful).toHaveLength(1);
    expect(rejected).toHaveLength(2);
    for (const result of rejected) {
      if (result.status === 'rejected') {
        expect(result.reason).toBeInstanceOf(UsageBudgetExceededError);
      }
    }

    const periodStart = new Date(Date.UTC(
      new Date().getUTCFullYear(),
      new Date().getUTCMonth(),
      1
    ));
    const period = await prisma.usageBudgetPeriod.findUniqueOrThrow({
      where: { userId_periodStart: { userId: concurrentUserId, periodStart } },
    });
    expect(period.committedMicroUsd).toBe(60_000n);
    expect(period.reservedMicroUsd).toBe(60_000n);
    expect(period.spentMicroUsd).toBe(0n);

    const winner = successful[0]!;
    if (winner.status !== 'fulfilled') throw new Error('Expected one successful reservation');
    const attemptKey = winner.value.entryKey.replace(/:reserved$/, '');
    const settled = await settleUsageReservation(prisma, attemptKey, {
      inputTokens: 10,
      outputTokens: 10,
      totalTokens: 20,
      providerRequestId: 'postgres-concurrency-test',
      latencyMs: 80,
    });
    expect(settled).toEqual({ status: 'settled', actualCostMicroUsd: 125n });
    const recoveredSettlement = await settleUsageReservation(prisma, attemptKey, {
      inputTokens: 10,
      outputTokens: 10,
      totalTokens: 20,
      providerRequestId: 'postgres-concurrency-test',
      latencyMs: 80,
    });
    expect(recoveredSettlement).toEqual(settled);

    const settledPeriod = await prisma.usageBudgetPeriod.findUniqueOrThrow({
      where: { userId_periodStart: { userId: concurrentUserId, periodStart } },
    });
    expect(settledPeriod.committedMicroUsd).toBe(125n);
    expect(settledPeriod.reservedMicroUsd).toBe(0n);
    expect(settledPeriod.spentMicroUsd).toBe(125n);
  });

  it('retains an ambiguous provider attempt as an unknown committed reservation', async () => {
    const attemptKey = `unknown-attempt-${suffix}`;
    await reserveUsageReservation(prisma, {
      userId: concurrentUserId,
      provider: 'openai',
      model: 'gpt-4o',
      roomId: 'unknown-room',
      agentId: 'unknown-agent',
      agentRunId: 'unknown-run',
      attempt: 4,
      attemptKey,
      estimatedInputTokens: 500,
      estimatedOutputTokens: 200,
      estimatedCostMicroUsd: 30_000n,
      pricingCatalogVersion: 'integration-test',
      inputRateMicroUsdPerMillion: 2_500_000n,
      outputRateMicroUsdPerMillion: 10_000_000n,
    });
    await markUsageReservationUnknown(prisma, attemptKey, 300);

    const periodStart = new Date(Date.UTC(
      new Date().getUTCFullYear(),
      new Date().getUTCMonth(),
      1
    ));
    const period = await prisma.usageBudgetPeriod.findUniqueOrThrow({
      where: { userId_periodStart: { userId: concurrentUserId, periodStart } },
    });
    expect(period.reservedMicroUsd).toBe(30_000n);
    expect(period.committedMicroUsd).toBe(30_125n);
    const unknownEvent = await prisma.usageLedger.findUniqueOrThrow({
      where: { entryKey: `${attemptKey}:unknown` },
    });
    expect(unknownEvent).toMatchObject({
      eventType: 'UNKNOWN',
      usageStatus: 'unknown',
      latencyMs: 300,
    });
  });

  it('keeps partial provider usage unknown rather than treating missing tokens as zero', async () => {
    const attemptKey = `partial-attempt-${suffix}`;
    await reserveUsageReservation(prisma, {
      userId: concurrentUserId,
      provider: 'openai',
      model: 'gpt-4o',
      roomId: 'partial-room',
      agentId: 'partial-agent',
      agentRunId: 'partial-run',
      attempt: 5,
      attemptKey,
      estimatedInputTokens: 500,
      estimatedOutputTokens: 200,
      estimatedCostMicroUsd: 20_000n,
      pricingCatalogVersion: 'integration-test',
      inputRateMicroUsdPerMillion: 2_500_000n,
      outputRateMicroUsdPerMillion: 10_000_000n,
    });

    const result = await settleUsageReservation(prisma, attemptKey, {
      inputTokens: 100,
      providerRequestId: 'partial-provider-usage',
    });
    expect(result).toEqual({ status: 'unknown' });

    const periodStart = new Date(Date.UTC(
      new Date().getUTCFullYear(),
      new Date().getUTCMonth(),
      1
    ));
    const period = await prisma.usageBudgetPeriod.findUniqueOrThrow({
      where: { userId_periodStart: { userId: concurrentUserId, periodStart } },
    });
    expect(period.reservedMicroUsd).toBe(50_000n);
    expect(period.committedMicroUsd).toBe(50_125n);
    const unknown = await prisma.usageLedger.findUniqueOrThrow({
      where: { entryKey: `${attemptKey}:unknown` },
    });
    expect(unknown).toMatchObject({
      eventType: 'UNKNOWN',
      usageStatus: 'unknown',
      providerRequestId: 'partial-provider-usage',
    });
    expect(unknown.inputTokens).toBeNull();
    expect(unknown.outputTokens).toBeNull();

    await expect(reconcileUnknownUsageReservation(prisma, {
      userId: otherId,
      attemptKey,
      adjustmentKey: `wrong-owner-${suffix}`,
      actualCostMicroUsd: 1_000n,
      reason: 'Provider dashboard shows no matching charge',
      evidence: 'Provider billing export row 2026-11-14-unknown',
    })).rejects.toThrow(UsageReservationNotFoundError);

    const reconciliationInput = {
      userId: concurrentUserId,
      attemptKey,
      adjustmentKey: `reconcile-partial-${suffix}`,
      actualCostMicroUsd: 1_000n,
      reason: 'Provider billing export confirms a smaller actual charge',
      evidence: 'Provider billing export row 2026-11-14-partial',
    };
    const reconciled = await reconcileUnknownUsageReservation(prisma, reconciliationInput);
    expect(reconciled).toEqual({ status: 'reconciled', actualCostMicroUsd: 1_000n });
    expect(await reconcileUnknownUsageReservation(prisma, reconciliationInput)).toEqual(reconciled);
    await expect(reconcileUnknownUsageReservation(prisma, {
      ...reconciliationInput,
      evidence: 'A different billing document reference',
    })).rejects.toThrow(UsageAdjustmentConflictError);

    const reconciledPeriod = await prisma.usageBudgetPeriod.findUniqueOrThrow({
      where: { userId_periodStart: { userId: concurrentUserId, periodStart } },
    });
    expect(reconciledPeriod.reservedMicroUsd).toBe(30_000n);
    expect(reconciledPeriod.spentMicroUsd).toBe(1_125n);
    expect(reconciledPeriod.committedMicroUsd).toBe(31_125n);

    const adjustment = await prisma.usageLedger.findUniqueOrThrow({
      where: { adjustmentKey: reconciliationInput.adjustmentKey },
    });
    expect(adjustment).toMatchObject({
      eventType: 'ADJUSTMENT',
      usageStatus: 'manually_reconciled',
      adjustmentReason: reconciliationInput.reason,
      adjustmentEvidence: reconciliationInput.evidence,
      actualCostMicroUsd: 1_000n,
      reservedMicroUsd: 20_000n,
    });
    const originalReservation = await prisma.usageLedger.findUniqueOrThrow({
      where: { entryKey: `${attemptKey}:reserved` },
    });
    expect(originalReservation.reservedMicroUsd).toBe(20_000n);
    expect(originalReservation.eventType).toBe('RESERVED');
  });

  it('exposes owner-scoped manual reconciliation as an idempotent API operation', async () => {
    const attemptKey = `api-reconcile-${suffix}`;
    await reserveUsageReservation(prisma, {
      userId: ownerId,
      provider: 'openai',
      model: 'gpt-4o',
      roomId: 'api-reconcile-room',
      agentId: 'api-reconcile-agent',
      agentRunId: 'api-reconcile-run',
      attempt: 7,
      attemptKey,
      estimatedInputTokens: 100,
      estimatedOutputTokens: 100,
      estimatedCostMicroUsd: 2_000n,
      pricingCatalogVersion: 'integration-test',
      inputRateMicroUsdPerMillion: 2_500_000n,
      outputRateMicroUsdPerMillion: 10_000_000n,
    });
    await markUsageReservationUnknown(prisma, attemptKey);

    const adjustmentKey = '20f6f85d-9120-4d87-ae43-cb7e4d707f01';
    const payload = {
      adjustmentKey,
      actualCostMicroUsd: '900',
      reason: 'Provider billing dashboard confirms lower charge',
      evidence: 'Provider invoice reference INV-2026-11-14-1007',
    };
    const url = `/api/v1/usage/attempts/${encodeURIComponent(attemptKey)}/reconcile`;

    const ownerResponse = await app!.inject({
      method: 'POST',
      url,
      headers: { cookie: ownerCookie },
      payload,
    });
    expect(ownerResponse.statusCode).toBe(200);
    expect(ownerResponse.json()).toEqual({
      status: 'reconciled',
      actualCostMicroUsd: '900',
      adjustmentKey,
    });

    const repeated = await app!.inject({
      method: 'POST',
      url,
      headers: { cookie: ownerCookie },
      payload,
    });
    expect(repeated.statusCode).toBe(200);
    expect(repeated.json()).toEqual(ownerResponse.json());

    const otherUser = await app!.inject({
      method: 'POST',
      url,
      headers: { cookie: otherCookie },
      payload: {
        ...payload,
        adjustmentKey: '4bbf4b8b-4c2a-4294-b241-9c100ec3d99a',
      },
    });
    expect(otherUser.statusCode).toBe(404);

    const adjustment = await prisma.usageLedger.findUniqueOrThrow({
      where: { adjustmentKey },
    });
    expect(adjustment).toMatchObject({
      eventType: 'ADJUSTMENT',
      usageStatus: 'manually_reconciled',
      actualCostMicroUsd: 900n,
      adjustmentReason: payload.reason,
      adjustmentEvidence: payload.evidence,
    });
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
