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

export class UsageReservationNotFoundError extends Error {
  constructor() {
    super('Usage reservation was not found for this owner');
    this.name = 'UsageReservationNotFoundError';
  }
}

export class UsageReservationNotUnknownError extends Error {
  constructor() {
    super('Only unknown provider reservations can be manually reconciled');
    this.name = 'UsageReservationNotUnknownError';
  }
}

export class UsageAdjustmentConflictError extends Error {
  constructor() {
    super('A different reconciliation already exists for this provider attempt');
    this.name = 'UsageAdjustmentConflictError';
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

    const existingResolution = await tx.usageLedger.findFirst({
      where: {
        attemptKey,
        eventType: { in: ['SETTLED', 'ADJUSTMENT'] },
      },
    });
    if (existingResolution) {
      return {
        status: 'settled' as const,
        actualCostMicroUsd: existingResolution.actualCostMicroUsd ?? undefined,
      };
    }

    const existingUnknown = await tx.usageLedger.findFirst({
      where: { attemptKey, eventType: 'UNKNOWN' },
    });
    if (existingUnknown) return { status: 'unknown' as const };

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
      const existingResolution = await db.usageLedger.findFirst({
        where: {
          attemptKey,
          eventType: { in: ['SETTLED', 'ADJUSTMENT'] },
        },
      });
      if (existingResolution) {
        return {
          status: 'settled' as const,
          actualCostMicroUsd: existingResolution.actualCostMicroUsd ?? undefined,
        };
      }
      const existingUnknown = await db.usageLedger.findFirst({
        where: { attemptKey, eventType: 'UNKNOWN' },
      });
      if (existingUnknown) return { status: 'unknown' as const };
    }
    throw error;
  }
}

export interface ReconcileUnknownUsageInput {
  userId: string;
  attemptKey: string;
  adjustmentKey: string;
  actualCostMicroUsd: bigint;
  reason: string;
  evidence: string;
}

/**
 * Reconcile an unknown provider attempt after its owner has checked the
 * provider's billing records. The original reservation is never edited:
 * this appends an ADJUSTMENT event and updates only the period balance.
 */
export async function reconcileUnknownUsageReservation(
  db: PrismaClient,
  input: ReconcileUnknownUsageInput
): Promise<{ status: 'reconciled'; actualCostMicroUsd: bigint }> {
  if (!input.userId.trim()) throw new TypeError('userId is required');
  if (!input.attemptKey.trim()) throw new TypeError('attemptKey is required');
  if (!input.adjustmentKey.trim()) throw new TypeError('adjustmentKey is required');
  if (input.actualCostMicroUsd < 0n) {
    throw new RangeError('actualCostMicroUsd must be non-negative');
  }
  if (input.reason.trim().length < 5 || input.reason.length > 500) {
    throw new RangeError('reason must contain between 5 and 500 characters');
  }
  if (input.evidence.trim().length < 5 || input.evidence.length > 2_000) {
    throw new RangeError('evidence must contain between 5 and 2,000 characters');
  }

  const entryKey = `${input.attemptKey}:adjustment:${input.adjustmentKey}`;
  const reconcile = () => withSerializableRetry(db, async (tx) => {
    const existing = await tx.usageLedger.findUnique({
      where: { adjustmentKey: input.adjustmentKey },
    });
    if (existing) {
      if (
        existing.userId !== input.userId ||
        existing.attemptKey !== input.attemptKey ||
        existing.actualCostMicroUsd !== input.actualCostMicroUsd ||
        existing.adjustmentReason !== input.reason.trim() ||
        existing.adjustmentEvidence !== input.evidence.trim()
      ) {
        throw new UsageAdjustmentConflictError();
      }
      return {
        status: 'reconciled' as const,
        actualCostMicroUsd: existing.actualCostMicroUsd ?? 0n,
      };
    }

    const reservation = await tx.usageLedger.findUnique({
      where: { entryKey: `${input.attemptKey}:reserved` },
    });
    if (!reservation || reservation.userId !== input.userId) {
      throw new UsageReservationNotFoundError();
    }

    const unknown = await tx.usageLedger.findFirst({
      where: { attemptKey: input.attemptKey, eventType: 'UNKNOWN' },
    });
    if (!unknown) throw new UsageReservationNotUnknownError();

    const terminal = await tx.usageLedger.findFirst({
      where: {
        attemptKey: input.attemptKey,
        eventType: { in: ['SETTLED', 'ADJUSTMENT'] },
      },
    });
    if (terminal) throw new UsageAdjustmentConflictError();

    const updated = await tx.usageBudgetPeriod.updateMany({
      where: {
        userId: input.userId,
        periodStart: reservation.periodStart,
        reservedMicroUsd: { gte: reservation.reservedMicroUsd },
        committedMicroUsd: { gte: reservation.reservedMicroUsd },
      },
      data: {
        reservedMicroUsd: { decrement: reservation.reservedMicroUsd },
        spentMicroUsd: { increment: input.actualCostMicroUsd },
        committedMicroUsd: {
          increment: input.actualCostMicroUsd - reservation.reservedMicroUsd,
        },
      },
    });
    if (updated.count !== 1) {
      throw new Error('Usage period balance no longer matches the reservation');
    }

    await tx.usageLedger.create({
      data: {
        userId: input.userId,
        periodStart: reservation.periodStart,
        eventType: 'ADJUSTMENT',
        entryKey,
        reservationKey: input.attemptKey,
        attemptKey: input.attemptKey,
        adjustmentKey: input.adjustmentKey,
        adjustmentReason: input.reason.trim(),
        adjustmentEvidence: input.evidence.trim(),
        provider: reservation.provider,
        model: reservation.model,
        roomId: reservation.roomId,
        agentId: reservation.agentId,
        agentRunId: reservation.agentRunId,
        attempt: reservation.attempt,
        pricingCatalogVersion: reservation.pricingCatalogVersion,
        inputRateMicroUsdPerMillion: reservation.inputRateMicroUsdPerMillion,
        outputRateMicroUsdPerMillion: reservation.outputRateMicroUsdPerMillion,
        estimatedCostMicroUsd: reservation.estimatedCostMicroUsd,
        reservedMicroUsd: reservation.reservedMicroUsd,
        actualCostMicroUsd: input.actualCostMicroUsd,
        usageStatus: 'manually_reconciled',
      },
    });

    return {
      status: 'reconciled' as const,
      actualCostMicroUsd: input.actualCostMicroUsd,
    };
  });

  try {
    return await reconcile();
  } catch (error) {
    if (isPrismaError(error, 'P2002')) {
      const existing = await db.usageLedger.findUnique({
        where: { adjustmentKey: input.adjustmentKey },
      });
      if (
        existing &&
        existing.userId === input.userId &&
        existing.attemptKey === input.attemptKey &&
        existing.actualCostMicroUsd === input.actualCostMicroUsd &&
        existing.adjustmentReason === input.reason.trim() &&
        existing.adjustmentEvidence === input.evidence.trim()
      ) {
        return {
          status: 'reconciled' as const,
          actualCostMicroUsd: existing.actualCostMicroUsd ?? 0n,
        };
      }
      if (existing) throw new UsageAdjustmentConflictError();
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
