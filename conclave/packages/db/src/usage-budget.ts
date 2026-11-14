import { Prisma, PrismaClient } from '@prisma/client';

export interface UsageReservationInput {
  userId: string;
  provider: string;
  model: string;
  roomId: string;
  agentId: string;
  agentRunId: string;
  attempt: number;
  attemptKey: string;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  estimatedCostMicroUsd: bigint;
  pricingCatalogVersion: string;
  inputRateMicroUsdPerMillion: bigint;
  outputRateMicroUsdPerMillion: bigint;
}

export interface ProviderUsageResult {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  latencyMs?: number;
  providerRequestId?: string | null;
}

export class UsageBudgetNotConfiguredError extends Error {
  constructor() {
    super('A monthly usage budget must be configured before provider calls are enabled');
    this.name = 'UsageBudgetNotConfiguredError';
  }
}

export class UsageBudgetExceededError extends Error {
  constructor() {
    super('This request would exceed the configured monthly usage budget');
    this.name = 'UsageBudgetExceededError';
  }
}

export function getUtcUsagePeriodStart(date = new Date()): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1, 0, 0, 0, 0));
}

function isPrismaError(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null &&
    'code' in error && (error as { code?: unknown }).code === code;
}

async function withSerializableRetry<T>(
  db: PrismaClient,
  work: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      // PostgreSQL may abort one side of a serializable write race. Retry the
      // transaction, never the provider request, so reservations stay atomic.
      return await db.$transaction(work, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (!isPrismaError(error, 'P2034') || attempt === 3) throw error;
    }
  }
  throw new Error('Serializable database transaction exhausted its retry limit');
}

function calculateCostAtSnapshot(
  inputTokens: number,
  outputTokens: number,
  inputRate: bigint,
  outputRate: bigint
): bigint {
  for (const [label, value] of [['inputTokens', inputTokens], ['outputTokens', outputTokens]] as const) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new RangeError(`${label} must be a non-negative safe integer`);
    }
  }
  const numerator =
    BigInt(inputTokens) * inputRate +
    BigInt(outputTokens) * outputRate;
  const denominator = 1_000_000n;
  return (numerator + denominator - 1n) / denominator;
}

/**
 * Atomically reserve a provider attempt against the owner's current UTC-month
 * budget. The conditional UPDATE is evaluated under PostgreSQL row locking,
 * making the balance check safe under concurrent API/worker processes.
 */
export async function reserveUsageReservation(
  db: PrismaClient,
  input: UsageReservationInput
): Promise<{ entryKey: string; periodStart: Date; reservedMicroUsd: bigint }> {
  if (!Number.isSafeInteger(input.attempt) || input.attempt < 1) {
    throw new RangeError('attempt must be a positive safe integer');
  }
  for (const [label, value] of [
    ['estimatedInputTokens', input.estimatedInputTokens],
    ['estimatedOutputTokens', input.estimatedOutputTokens],
  ] as const) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new RangeError(`${label} must be a non-negative safe integer`);
    }
  }
  if (!input.attemptKey.trim()) throw new TypeError('attemptKey is required');
  if (input.estimatedCostMicroUsd <= 0n) {
    throw new RangeError('Provider attempt must reserve a positive estimated cost');
  }

  const periodStart = getUtcUsagePeriodStart();
  const entryKey = `${input.attemptKey}:reserved`;

  const reserve = async () => withSerializableRetry(db, async (tx) => {
    const existing = await tx.usageLedger.findUnique({ where: { entryKey } });
    if (existing) {
      return {
        entryKey,
        periodStart: existing.periodStart,
        reservedMicroUsd: existing.reservedMicroUsd,
      };
    }

    const budget = await tx.usageBudget.findUnique({
      where: { userId: input.userId },
      select: { monthlyLimitMicroUsd: true },
    });
    if (!budget) throw new UsageBudgetNotConfiguredError();

    await tx.usageBudgetPeriod.upsert({
      where: {
        userId_periodStart: { userId: input.userId, periodStart },
      },
      create: { userId: input.userId, periodStart },
      update: {},
    });

    const updated = await tx.usageBudgetPeriod.updateMany({
      where: {
        userId: input.userId,
        periodStart,
        committedMicroUsd: {
          lte: budget.monthlyLimitMicroUsd - input.estimatedCostMicroUsd,
        },
      },
      data: {
        committedMicroUsd: { increment: input.estimatedCostMicroUsd },
        reservedMicroUsd: { increment: input.estimatedCostMicroUsd },
      },
    });

    if (updated.count !== 1) throw new UsageBudgetExceededError();

    await tx.usageLedger.create({
      data: {
        userId: input.userId,
        periodStart,
        eventType: 'RESERVED',
        entryKey,
        reservationKey: input.attemptKey,
        attemptKey: input.attemptKey,
        provider: input.provider,
        model: input.model,
        roomId: input.roomId,
        agentId: input.agentId,
        agentRunId: input.agentRunId,
        attempt: input.attempt,
        inputTokens: input.estimatedInputTokens,
        outputTokens: input.estimatedOutputTokens,
        pricingCatalogVersion: input.pricingCatalogVersion,
        inputRateMicroUsdPerMillion: input.inputRateMicroUsdPerMillion,
        outputRateMicroUsdPerMillion: input.outputRateMicroUsdPerMillion,
        estimatedCostMicroUsd: input.estimatedCostMicroUsd,
        reservedMicroUsd: input.estimatedCostMicroUsd,
        usageStatus: 'estimated',
      },
    });

    return {
      entryKey,
      periodStart,
      reservedMicroUsd: input.estimatedCostMicroUsd,
    };
  });

  try {
    return await reserve();
  } catch (error) {
    // If concurrent workers submit the same attempt key, only the first
    // transaction may create its append-only reservation event.
    if (isPrismaError(error, 'P2002')) {
      const existing = await db.usageLedger.findUnique({ where: { entryKey } });
      if (existing) {
        return {
          entryKey,
          periodStart: existing.periodStart,
          reservedMicroUsd: existing.reservedMicroUsd,
        };
      }
    }
    throw error;
  }
}

/**
 * Settle once from provider-reported usage. Missing/partial usage is recorded
 * as UNKNOWN and keeps the reservation committed until manual reconciliation.
 */
export async function settleUsageReservation(
  db: PrismaClient,
  attemptKey: string,
  usage: ProviderUsageResult | null
): Promise<{ status: 'settled' | 'unknown'; actualCostMicroUsd?: bigint }> {
  const settle = () => withSerializableRetry(db, async (tx) => {
    const reservation = await tx.usageLedger.findUnique({
      where: { entryKey: `${attemptKey}:reserved` },
    });
    if (!reservation) throw new Error('Provider usage reservation was not found');

    const existingSettlement = await tx.usageLedger.findFirst({
      where: {
        attemptKey,
        eventType: { in: ['SETTLED', 'UNKNOWN'] },
      },
    });
    if (existingSettlement) {
      return existingSettlement.eventType === 'SETTLED'
        ? { status: 'settled' as const, actualCostMicroUsd: existingSettlement.actualCostMicroUsd ?? undefined }
        : { status: 'unknown' as const };
    }

    const validInput = Number.isSafeInteger(usage?.inputTokens) && (usage?.inputTokens ?? -1) >= 0;
    const validOutput = Number.isSafeInteger(usage?.outputTokens) && (usage?.outputTokens ?? -1) >= 0;

    if (!usage || !validInput || !validOutput) {
      await tx.usageLedger.create({
        data: {
          userId: reservation.userId,
          periodStart: reservation.periodStart,
          eventType: 'UNKNOWN',
          entryKey: `${attemptKey}:unknown`,
          reservationKey: attemptKey,
          attemptKey,
          provider: reservation.provider,
          model: reservation.model,
          roomId: reservation.roomId,
          agentId: reservation.agentId,
          agentRunId: reservation.agentRunId,
          attempt: reservation.attempt,
          providerRequestId: usage?.providerRequestId ?? null,
          latencyMs: usage?.latencyMs ?? null,
          pricingCatalogVersion: reservation.pricingCatalogVersion,
          inputRateMicroUsdPerMillion: reservation.inputRateMicroUsdPerMillion,
          outputRateMicroUsdPerMillion: reservation.outputRateMicroUsdPerMillion,
          estimatedCostMicroUsd: reservation.estimatedCostMicroUsd,
          reservedMicroUsd: reservation.reservedMicroUsd,
          usageStatus: 'unknown',
        },
      });
      return { status: 'unknown' as const };
    }

    const inputTokens = usage.inputTokens!;
    const outputTokens = usage.outputTokens!;
    const actualCostMicroUsd = calculateCostAtSnapshot(
      inputTokens,
      outputTokens,
      reservation.inputRateMicroUsdPerMillion!,
      reservation.outputRateMicroUsdPerMillion!
    );

    await tx.usageBudgetPeriod.update({
      where: {
        userId_periodStart: {
          userId: reservation.userId,
          periodStart: reservation.periodStart,
        },
      },
      data: {
        reservedMicroUsd: { decrement: reservation.reservedMicroUsd },
        spentMicroUsd: { increment: actualCostMicroUsd },
        committedMicroUsd: {
          increment: actualCostMicroUsd - reservation.reservedMicroUsd,
        },
      },
    });

    await tx.usageLedger.create({
      data: {
        userId: reservation.userId,
        periodStart: reservation.periodStart,
        eventType: 'SETTLED',
        entryKey: `${attemptKey}:settled`,
        reservationKey: attemptKey,
        attemptKey,
        provider: reservation.provider,
        model: reservation.model,
        roomId: reservation.roomId,
        agentId: reservation.agentId,
        agentRunId: reservation.agentRunId,
        attempt: reservation.attempt,
        providerRequestId: usage.providerRequestId ?? null,
        inputTokens,
        outputTokens,
        totalTokens: usage.totalTokens ?? inputTokens + outputTokens,
        latencyMs: usage.latencyMs ?? null,
        pricingCatalogVersion: reservation.pricingCatalogVersion,
        inputRateMicroUsdPerMillion: reservation.inputRateMicroUsdPerMillion,
        outputRateMicroUsdPerMillion: reservation.outputRateMicroUsdPerMillion,
        estimatedCostMicroUsd: reservation.estimatedCostMicroUsd,
        reservedMicroUsd: reservation.reservedMicroUsd,
        actualCostMicroUsd,
        usageStatus: 'reported',
      },
    });

    return { status: 'settled' as const, actualCostMicroUsd };
  });

  try {
    return await settle();
  } catch (error) {
    // Two recovery workers can race to append the same settlement event.
    // If a unique-key conflict wins that race, return the durable ledger result.
    if (isPrismaError(error, 'P2002')) {
      const existingSettlement = await db.usageLedger.findFirst({
        where: {
          attemptKey,
          eventType: { in: ['SETTLED', 'UNKNOWN'] },
        },
      });
      if (existingSettlement) {
        return existingSettlement.eventType === 'SETTLED'
          ? { status: 'settled' as const, actualCostMicroUsd: existingSettlement.actualCostMicroUsd ?? undefined }
          : { status: 'unknown' as const };
      }
    }
    throw error;
  }
}

export async function markUsageReservationUnknown(
  db: PrismaClient,
  attemptKey: string,
  latencyMs?: number
): Promise<void> {
  const reservation = await db.usageLedger.findUnique({
    where: { entryKey: `${attemptKey}:reserved` },
  });
  // A crash can occur after claiming an attempt but before the reservation is
  // committed. There is no provider spend to account for in that case.
  if (!reservation) return;

  await settleUsageReservation(db, attemptKey, latencyMs === undefined ? null : { latencyMs });
}
