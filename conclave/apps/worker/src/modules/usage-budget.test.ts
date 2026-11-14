import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockReserve, mockSettle, mockUnknown } = vi.hoisted(() => ({
  mockReserve: vi.fn(),
  mockSettle: vi.fn(),
  mockUnknown: vi.fn(),
}));

vi.mock('@conclave/db', () => ({
  prisma: {},
  getUtcUsagePeriodStart: (date = new Date()) =>
    new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)),
  reserveUsageReservation: mockReserve,
  settleUsageReservation: mockSettle,
  markUsageReservationUnknown: mockUnknown,
  UsageBudgetExceededError: class UsageBudgetExceededError extends Error {},
  UsageBudgetNotConfiguredError: class UsageBudgetNotConfiguredError extends Error {},
}));

import {
  getUtcMonthStart,
  markProviderAttemptUnknown,
  reserveProviderAttempt,
  settleProviderAttempt,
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

describe('worker usage budget adapter', () => {
  beforeEach(() => {
    mockReserve.mockReset();
    mockSettle.mockReset();
    mockUnknown.mockReset();
    mockReserve.mockResolvedValue({ entryKey: 'run-1:1:reserved', reservedMicroUsd: 7_500n });
    mockSettle.mockResolvedValue({ status: 'settled' });
    mockUnknown.mockResolvedValue(undefined);
  });

  it('uses the first UTC day of each calendar month', () => {
    expect(getUtcMonthStart(new Date('2026-11-14T21:30:00.000Z')).toISOString())
      .toBe('2026-11-01T00:00:00.000Z');
    expect(getUtcMonthStart(new Date('2027-01-01T00:00:00.000Z')).toISOString())
      .toBe('2027-01-01T00:00:00.000Z');
  });

  it('passes the exact model pricing snapshot and integer estimate to the database', async () => {
    await reserveProviderAttempt(base);
    expect(mockReserve).toHaveBeenCalledWith({}, expect.objectContaining({
      userId: 'user-1',
      model: 'gpt-4o',
      estimatedCostMicroUsd: 7_500n,
      pricingCatalogVersion: '2026-11-14',
      inputRateMicroUsdPerMillion: 2_500_000n,
      outputRateMicroUsdPerMillion: 10_000_000n,
    }));
  });

  it('fails closed for unknown model pricing without attempting a database reservation', async () => {
    await expect(reserveProviderAttempt({ ...base, model: 'unknown-model' }))
      .rejects.toThrow(UsagePricingUnavailableError);
    expect(mockReserve).not.toHaveBeenCalled();
  });

  it('delegates reported usage settlement', async () => {
    const usage = { inputTokens: 10, outputTokens: 20, providerRequestId: 'provider-1' };
    await settleProviderAttempt('run-1:1', usage);
    expect(mockSettle).toHaveBeenCalledWith({}, 'run-1:1', usage);
  });

  it('delegates ambiguous failures without releasing the reservation', async () => {
    await markProviderAttemptUnknown('run-1:1', 250);
    expect(mockUnknown).toHaveBeenCalledWith({}, 'run-1:1', 250);
  });
});
