import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { listPricedModels, PRICING_CATALOG_VERSION } from '@conclave/shared';
import {
  prisma,
  reconcileUnknownUsageReservation,
  UsageAdjustmentConflictError,
  UsageReservationNotFoundError,
  UsageReservationNotUnknownError,
} from '@conclave/db';

const budgetBodySchema = z.object({
  // USD is represented as integer micro-USD to avoid floating-point money.
  monthlyLimitMicroUsd: z.string().regex(/^(0|[1-9][0-9]{0,17})$/),
});

const reconciliationBodySchema = z.object({
  adjustmentKey: z.string().uuid(),
  actualCostMicroUsd: z.string().regex(/^(0|[1-9][0-9]{0,17})$/),
  reason: z.string().trim().min(5).max(500),
  evidence: z.string().trim().min(5).max(2_000),
});

function currentUtcMonthStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

function asMicroUsd(value: bigint | null | undefined): string {
  return (value ?? 0n).toString();
}

function withNoStore(reply: { header(name: string, value: string): unknown }) {
  reply.header('Cache-Control', 'no-store');
}

function formatMicroUsdAsUsd(value: number): string {
  const microUsd = BigInt(value);
  const whole = microUsd / 1_000_000n;
  const fraction = (microUsd % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

export function registerUsageRoutes(app: FastifyInstance) {
  app.post('/usage/attempts/:attemptKey/reconcile', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });
    withNoStore(reply);

    const parsed = reconciliationBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Provide an integer micro-USD amount, a unique adjustment key, a reason, and billing evidence',
      });
    }

    const { attemptKey } = req.params as { attemptKey: string };
    try {
      const result = await reconcileUnknownUsageReservation(prisma, {
        userId,
        attemptKey,
        adjustmentKey: parsed.data.adjustmentKey,
        actualCostMicroUsd: BigInt(parsed.data.actualCostMicroUsd),
        reason: parsed.data.reason,
        evidence: parsed.data.evidence,
      });
      return reply.code(200).send({
        status: result.status,
        actualCostMicroUsd: result.actualCostMicroUsd.toString(),
        adjustmentKey: parsed.data.adjustmentKey,
      });
    } catch (error) {
      if (error instanceof UsageReservationNotFoundError) {
        return reply.code(404).send({ error: 'Unknown usage reservation not found for this user' });
      }
      if (
        error instanceof UsageReservationNotUnknownError ||
        error instanceof UsageAdjustmentConflictError
      ) {
        return reply.code(409).send({ error: 'This usage attempt cannot be reconciled again' });
      }
      if (error instanceof RangeError || error instanceof TypeError) {
        return reply.code(400).send({ error: 'Invalid reconciliation values' });
      }
      throw error;
    }
  });

  app.get('/usage/pricing', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });
    withNoStore(reply);

    return {
      catalogVersion: PRICING_CATALOG_VERSION,
      currency: 'USD',
      unit: 'per 1,000,000 text tokens',
      models: listPricedModels().map((pricing) => ({
        provider: pricing.provider,
        model: pricing.model,
        inputUsdPerMillion: formatMicroUsdAsUsd(pricing.inputRateMicroUsdPerMillion),
        outputUsdPerMillion: formatMicroUsdAsUsd(pricing.outputRateMicroUsdPerMillion),
        inputRateMicroUsdPerMillion: pricing.inputRateMicroUsdPerMillion,
        outputRateMicroUsdPerMillion: pricing.outputRateMicroUsdPerMillion,
        sourceUrl: pricing.sourceUrl,
      })),
    };
  });

  app.get('/usage/budget', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });
    withNoStore(reply);

    const periodStart = currentUtcMonthStart();
    const [budget, period] = await Promise.all([
      prisma.usageBudget.findUnique({ where: { userId } }),
      prisma.usageBudgetPeriod.findUnique({
        where: { userId_periodStart: { userId, periodStart } },
      }),
    ]);

    if (!budget) {
      return {
        configured: false,
        periodStart: periodStart.toISOString(),
        monthlyLimitMicroUsd: null,
        spentMicroUsd: '0',
        reservedMicroUsd: '0',
        committedMicroUsd: '0',
      };
    }

    return {
      configured: true,
      periodStart: periodStart.toISOString(),
      monthlyLimitMicroUsd: budget.monthlyLimitMicroUsd.toString(),
      spentMicroUsd: asMicroUsd(period?.spentMicroUsd),
      reservedMicroUsd: asMicroUsd(period?.reservedMicroUsd),
      committedMicroUsd: asMicroUsd(period?.committedMicroUsd),
      remainingMicroUsd: (
        budget.monthlyLimitMicroUsd - (period?.committedMicroUsd ?? 0n) > 0n
          ? budget.monthlyLimitMicroUsd - (period?.committedMicroUsd ?? 0n)
          : 0n
      ).toString(),
    };
  });

  app.put('/usage/budget', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });
    withNoStore(reply);

    const parsed = budgetBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'monthlyLimitMicroUsd must be a non-negative integer string' });
    }

    const monthlyLimitMicroUsd = BigInt(parsed.data.monthlyLimitMicroUsd);
    const periodStart = currentUtcMonthStart();

    let result:
      | { accepted: false }
      | { accepted: true; budget: { monthlyLimitMicroUsd: bigint; updatedAt: Date } }
      | undefined;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        result = await prisma.$transaction(async (tx) => {
          const period = await tx.usageBudgetPeriod.findUnique({
            where: { userId_periodStart: { userId, periodStart } },
            select: { committedMicroUsd: true },
          });

          if (period && period.committedMicroUsd > monthlyLimitMicroUsd) {
            return { accepted: false as const };
          }

          const budget = await tx.usageBudget.upsert({
            where: { userId },
            create: { userId, monthlyLimitMicroUsd },
            update: { monthlyLimitMicroUsd },
          });
          return { accepted: true as const, budget };
        }, { isolationLevel: 'Serializable' });
        break;
      } catch (error) {
        const serializationConflict =
          typeof error === 'object' && error !== null &&
          'code' in error && (error as { code?: unknown }).code === 'P2034';
        if (!serializationConflict || attempt === 3) throw error;
      }
    }
    if (!result) throw new Error('Could not update usage budget after transaction retries');

    if (!result.accepted) {
      return reply.code(409).send({
        error: 'The new monthly limit cannot be lower than usage already spent or reserved this month',
      });
    }

    return reply.code(200).send({
      configured: true,
      monthlyLimitMicroUsd: result.budget.monthlyLimitMicroUsd.toString(),
      updatedAt: result.budget.updatedAt.toISOString(),
    });
  });

  app.get('/usage/summary', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });
    withNoStore(reply);

    const periodStart = currentUtcMonthStart();
    const [budget, period, entries] = await Promise.all([
      prisma.usageBudget.findUnique({ where: { userId } }),
      prisma.usageBudgetPeriod.findUnique({
        where: { userId_periodStart: { userId, periodStart } },
      }),
      prisma.usageLedger.findMany({
        where: { userId, periodStart },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    ]);

    return {
      periodStart: periodStart.toISOString(),
      configured: Boolean(budget),
      monthlyLimitMicroUsd: budget?.monthlyLimitMicroUsd.toString() ?? null,
      spentMicroUsd: asMicroUsd(period?.spentMicroUsd),
      reservedMicroUsd: asMicroUsd(period?.reservedMicroUsd),
      committedMicroUsd: asMicroUsd(period?.committedMicroUsd),
      recentEntries: entries.map((entry) => ({
        id: entry.id,
        eventType: entry.eventType,
        provider: entry.provider,
        model: entry.model,
        roomId: entry.roomId,
        agentId: entry.agentId,
        attempt: entry.attempt,
        providerRequestId: entry.providerRequestId,
        inputTokens: entry.inputTokens,
        outputTokens: entry.outputTokens,
        totalTokens: entry.totalTokens,
        latencyMs: entry.latencyMs,
        estimatedCostMicroUsd: asMicroUsd(entry.estimatedCostMicroUsd),
        reservedMicroUsd: asMicroUsd(entry.reservedMicroUsd),
        actualCostMicroUsd: entry.actualCostMicroUsd?.toString() ?? null,
        usageStatus: entry.usageStatus,
        adjustmentKey: entry.adjustmentKey,
        adjustmentReason: entry.adjustmentReason,
        adjustmentEvidence: entry.adjustmentEvidence,
        pricingCatalogVersion: entry.pricingCatalogVersion,
        createdAt: entry.createdAt.toISOString(),
      })),
    };
  });

  app.get('/usage/ledger', async (req, reply) => {
    const userId = (req.session as any)?.userId;
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });
    withNoStore(reply);

    const query = req.query as { limit?: string };
    const requestedLimit = Number(query.limit ?? 50);
    const limit = Number.isInteger(requestedLimit)
      ? Math.min(Math.max(requestedLimit, 1), 100)
      : 50;

    const entries = await prisma.usageLedger.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    return {
      entries: entries.map((entry) => ({
        id: entry.id,
        eventType: entry.eventType,
        provider: entry.provider,
        model: entry.model,
        roomId: entry.roomId,
        agentId: entry.agentId,
        agentRunId: entry.agentRunId,
        attempt: entry.attempt,
        providerRequestId: entry.providerRequestId,
        inputTokens: entry.inputTokens,
        outputTokens: entry.outputTokens,
        totalTokens: entry.totalTokens,
        latencyMs: entry.latencyMs,
        estimatedCostMicroUsd: asMicroUsd(entry.estimatedCostMicroUsd),
        reservedMicroUsd: asMicroUsd(entry.reservedMicroUsd),
        actualCostMicroUsd: entry.actualCostMicroUsd?.toString() ?? null,
        usageStatus: entry.usageStatus,
        adjustmentKey: entry.adjustmentKey,
        adjustmentReason: entry.adjustmentReason,
        adjustmentEvidence: entry.adjustmentEvidence,
        pricingCatalogVersion: entry.pricingCatalogVersion,
        periodStart: entry.periodStart.toISOString(),
        createdAt: entry.createdAt.toISOString(),
      })),
    };
  });
}
