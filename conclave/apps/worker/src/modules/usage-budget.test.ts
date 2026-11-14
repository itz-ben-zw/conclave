import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockPrisma } = vi.hoisted(() => {
  const budgets = new Map<string, { monthlyLimitMicroUsd: bigint }>();
  const periods = new Map<string, any>();
  const ledger: any[] = [];

  const periodKey = (userId: string, periodStart: Date) =>
    `${userId}:${periodStart.toISOString()}`;

  const prisma: any = {
    budgets,
    periods,
    ledger,
    reset() {
      budgets.clear();
      periods.clear();
      ledger.length = 0;
    },
    usageBudget: {
      async findUnique({ where }: any) {
        return budgets.get(where.userId) ?? null;
      },
    },
    usageBudgetPeriod: {
      async upsert({ where, create }: any) {
        const key = periodKey(where.userId_periodStart.userId, where.userId_periodStart.periodStart);
        if (!periods.has(key)) {
          periods.set(key, {
            userId: create.userId,
            periodStart: create.periodStart,
            committedMicroUsd: 0n,
            reservedMicroUsd: 0n,
            spentMicroUsd: 0n,
          });
        }
        return periods.get(key);
      },
      async updateMany({ where, data }: any) {
        const period = periods.get(periodKey(where.userId, where.periodStart));
        if (!period || period.committedMicroUsd > where.committedMicroUsd.lte) return { count: 0 };
        period.committedMicroUsd += data.committedMicroUsd.increment;
        period.reservedMicroUsd += data.reservedMicroUsd.increment;
        return { count: 1 };
      },
      async update({ where, data }: any) {
        const period = periods.get(periodKey(where.userId_periodStart.userId, where.userId_periodStart.periodStart));
        if (!period) throw new Error('period not found');
        period.reservedMicroUsd -= data.reservedMicroUsd.decrement;
        period.spentMicroUsd += data.spentMicroUsd.increment;
        period.committedMicroUsd += data.committedMicroUsd.increment;
        return period;
      },
    },
    usageLedger: {
      async findUnique({ where }: any) {
        return ledger.find((entry) => entry.entryKey === where.entryKey) ?? null;
      },
      async findFirst({ where }: any) {
        return ledger.find((entry) =>
          entry.attemptKey === where.attemptKey && where.eventType.in.includes(entry.eventType)
        ) ?? null;
      },
      async create({ data }: any) {
        if (ledger.some((entry) => entry.entryKey === data.entryKey)) {
          const error: any = new Error('unique');
          error.code = 'P2002';
          throw error;
        }
        const entry = { ...data };
        ledger.push(entry);
        return entry;
      },
    },
    async $transaction(work: any) {
      return work(prisma);
    },
  };

  return { mockPrisma: prisma };
});

vi.mock('../lib/db', () => ({ prisma: mockPrisma }));

import {
  getUtcMonthStart,
  markProviderAttemptUnknown,
  reserveProviderAttempt,
  settleProviderAttempt,
  UsageBudgetExceededError,
  UsageBudgetNotConfiguredError,
  UsagePricingUnavailableError,
} from './usage-budget';

const base = {
  userId: 'user-1',
  provider: 'openai' as const,
  model: 'gpt-4o',
  roomId: 'room-1',
  agentId: 'agent-1',
  agentRunId: 'run-1',
  attempt: 1,
  attemptKey: 'run-1:1',
  estimatedInputTokens: 1_000,
  estimatedOutputTokens: 500,
};

describe('usage budget accounting', () => {
  beforeEach(() => mockPrisma.reset());

  it('uses the first UTC day of each calendar month', () => {
    expect(getUtcMonthStart(new Date('2026-11-14T21:30:00.000Z')).toISOString())
      .toBe('2026-11-01T00:00:00.000Z');
    expect(getUtcMonthStart(new Date('2027-01-01T00:00:00.000Z')).toISOString())
      .toBe('2027-01-01T00:00:00.000Z');
  });

  it('fails closed when a user has not configured a budget', async () => {
    await expect(reserveProviderAttempt(base)).rejects.toThrow(UsageBudgetNotConfiguredError);
    expect(mockPrisma.ledger).toHaveLength(0);
  });

  it('rejects unknown pricing before any reservation is written', async () => {
    mockPrisma.budgets.set('user-1', { monthlyLimitMicroUsd: 1_000_000n });
    await expect(reserveProviderAttempt({ ...base, model: 'unknown-model' }))
      .rejects.toThrow(UsagePricingUnavailableError);
    expect(mockPrisma.ledger).toHaveLength(0);
  });

  it('reserves against a configured monthly cap', async () => {
    mockPrisma.budgets.set('user-1', { monthlyLimitMicroUsd: 100_000n });
    const result = await reserveProviderAttempt(base);
    expect(result.reservedMicroUsd).toBe(7_500n);
    expect(mockPrisma.ledger[0]).toMatchObject({
      eventType: 'RESERVED',
      userId: 'user-1',
      usageStatus: 'estimated',
    });
  });

  it('rejects a reservation that would exceed the remaining budget', async () => {
    mockPrisma.budgets.set('user-1', { monthlyLimitMicroUsd: 1_000n });
    await expect(reserveProviderAttempt(base)).rejects.toThrow(UsageBudgetExceededError);
    expect(mockPrisma.ledger).toHaveLength(0);
  });

  it('settles a reservation from reported token usage using the original rate snapshot', async () => {
    mockPrisma.budgets.set('user-1', { monthlyLimitMicroUsd: 100_000n });
    await reserveProviderAttempt(base);
    const result = await settleProviderAttempt(base.attemptKey, {
      inputTokens: 200,
      outputTokens: 100,
      providerRequestId: 'provider-request-1',
      latencyMs: 42,
    });
    expect(result).toEqual({ status: 'settled', actualCostMicroUsd: 1_500n });
    expect(mockPrisma.periods.values().next().value).toMatchObject({
      committedMicroUsd: 1_500n,
      reservedMicroUsd: 0n,
      spentMicroUsd: 1_500n,
    });
    expect(mockPrisma.ledger[1]).toMatchObject({
      eventType: 'SETTLED',
      providerRequestId: 'provider-request-1',
      usageStatus: 'reported',
    });
  });

  it('retains the reservation when provider-reported usage is missing', async () => {
    mockPrisma.budgets.set('user-1', { monthlyLimitMicroUsd: 100_000n });
    await reserveProviderAttempt(base);
    await markProviderAttemptUnknown(base.attemptKey, 100);
    expect(mockPrisma.periods.values().next().value.reservedMicroUsd).toBe(7_500n);
    expect(mockPrisma.periods.values().next().value.committedMicroUsd).toBe(7_500n);
    expect(mockPrisma.ledger[1]).toMatchObject({
      eventType: 'UNKNOWN',
      usageStatus: 'unknown',
    });
  });

  it('does not double-settle an attempt on recovery', async () => {
    mockPrisma.budgets.set('user-1', { monthlyLimitMicroUsd: 100_000n });
    await reserveProviderAttempt(base);
    const first = await settleProviderAttempt(base.attemptKey, { inputTokens: 200, outputTokens: 100 });
    const second = await settleProviderAttempt(base.attemptKey, { inputTokens: 200, outputTokens: 100 });
    expect(first).toEqual(second);
    expect(mockPrisma.ledger.filter((entry: any) => entry.eventType === 'SETTLED')).toHaveLength(1);
    expect(mockPrisma.periods.values().next().value.spentMicroUsd).toBe(1_500n);
  });
});
