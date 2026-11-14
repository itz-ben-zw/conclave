import { prisma } from '../lib/db';
import {
  calculateCostMicroUsd,
  getModelPricing,
  PRICING_CATALOG_VERSION,
  type BillableProvider,
} from '@conclave/shared';

export interface ReserveProviderAttemptInput {
  userId: string;
  provider: BillableProvider;
  model: string;
  roomId: string;
  agentId: string;
  agentRunId: string;
  attempt: number;
  attemptKey: string;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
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

export class UsagePricingUnavailableError extends Error {
  constructor(provider: string, model: string) {
    super(`No approved pricing exists for ${provider}/${model}; provider execution is blocked`);
    this.name = 'UsagePricingUnavailableError';
  }
}

export function getUtcMonthStart(date = new Date()): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1, 0, 0, 0, 0));
}

function isPrismaError(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null &&
    'code' in error && (error as { code?: unknown }).code === code;
}

function calculateCostAtSnapshot(
  inputTokens: number,
  outputTokens: number,
  inputRate: bigint,
  outputRate: bigint
): bigint {
  const numerator =
    BigInt(inputTokens) * inputRate +
    BigInt(outputTokens) * outputRate;
  const denominator = 1_000_000n;
  return (numerator + denominator - 1n) / denominator;
}

/**
 * Reserve estimated provider spend before making the external request.
 *
 * The conditional UPDATE is a single PostgreSQL statement against the period
 * row. Concurrent attempts therefore serialize on that row and cannot both
 * reserve against the same remaining balance.
 */
export async function reserveProviderAttempt(
  input: ReserveProviderAttemptInput
): Promise<{ entryKey: string; periodStart: Date; reservedMicroUsd: bigint }> {
  let pricing;
  try {
    pricing = getModelPricing(input.provider, input.model);
  } catch {
    throw new UsagePricingUnavailableError(input.provider, input.model);
  }

  if (!Number.isSafeInteger(input.attempt) || input.attempt < 1) {
    throw new RangeError('attempt must be a positive safe integer');
  }
  if (!input.attemptKey.trim()) throw new TypeError('attemptKey is required');

  const reservedMicroUsd = calculateCostMicroUsd(
    input.estimatedInputTokens,
    input.estimatedOutputTokens,
    pricing
  );
  if (reservedMicroUsd <= 0n) {
    throw new RangeError('Provider attempt must reserve a positive estimated cost');
  }

  const periodStart = getUtcMonthStart();
  const entryKey = `${input.attemptKey}:reserved`;

  const reserve = async () => prisma.$transaction(async (tx) => {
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
    if (!budget || budget.monthlyLimitMicroUsd <= 0n) {
      throw new UsageBudgetNotConfiguredError();
    }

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
          lte: budget.monthlyLimitMicroUsd - reservedMicroUsd,
        },
      },
      data: {
        committedMicroUsd: { increment: reservedMicroUsd },
        reservedMicroUsd: { increment: reservedMicroUsd },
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
        pricingCatalogVersion: PRICING_CATALOG_VERSION,
        inputRateMicroUsdPerMillion: BigInt(pricing.inputRateMicroUsdPerMillion),
        outputRateMicroUsdPerMillion: BigInt(pricing.outputRateMicroUsdPerMillion),
        estimatedCostMicroUsd: reservedMicroUsd,
        reservedMicroUsd,
        usageStatus: 'estimated',
      },
    });

    return { entryKey, periodStart, reservedMicroUsd };
  }, { isolationLevel: 'Serializable' });

  try {
    return await reserve();
  } catch (error) {
    // A parallel retry for the same attempt may win the unique entryKey race.
    if (isPrismaError(error, 'P2002')) {
      const existing = await prisma.usageLedger.findUnique({ where: { entryKey } });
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
 * Settle a durable reservation using provider-reported usage. Missing or
 * partial usage is recorded as UNKNOWN and the reservation is retained.
 */
export async function settleProviderAttempt(
  attemptKey: string,
  usage: ProviderUsageResult | null
): Promise<{ status: 'settled' | 'unknown'; actualCostMicroUsd?: bigint }> {
  return prisma.$transaction(async (tx) => {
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
  }, { isolationLevel: 'Serializable' });
}

/**
 * Provider failures can still have reached the provider. Until a response
 * with usage is available, keep the reservation committed and mark it unknown.
 */
export async function markProviderAttemptUnknown(
  attemptKey: string,
  latencyMs?: number
): Promise<void> {
  await settleProviderAttempt(attemptKey, latencyMs === undefined ? null : { latencyMs });
}
