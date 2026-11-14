import {
  prisma,
  getUtcUsagePeriodStart,
  markUsageReservationUnknown,
  reserveUsageReservation,
  settleUsageReservation,
  UsageBudgetExceededError,
  UsageBudgetNotConfiguredError,
  type ProviderUsageResult,
} from '@conclave/db';
import {
  calculateCostMicroUsd,
  getModelPricing,
  PRICING_CATALOG_VERSION,
  type BillableProvider,
} from '@conclave/shared';

export {
  UsageBudgetExceededError,
  UsageBudgetNotConfiguredError,
};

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

export class UsagePricingUnavailableError extends Error {
  constructor(provider: string, model: string) {
    super(`No approved pricing exists for ${provider}/${model}; provider execution is blocked`);
    this.name = 'UsagePricingUnavailableError';
  }
}

export const getUtcMonthStart = getUtcUsagePeriodStart;

export async function reserveProviderAttempt(input: ReserveProviderAttemptInput) {
  let pricing;
  try {
    pricing = getModelPricing(input.provider, input.model);
  } catch {
    throw new UsagePricingUnavailableError(input.provider, input.model);
  }

  const estimatedCostMicroUsd = calculateCostMicroUsd(
    input.estimatedInputTokens,
    input.estimatedOutputTokens,
    pricing
  );

  return reserveUsageReservation(prisma, {
    ...input,
    estimatedCostMicroUsd,
    pricingCatalogVersion: PRICING_CATALOG_VERSION,
    inputRateMicroUsdPerMillion: BigInt(pricing.inputRateMicroUsdPerMillion),
    outputRateMicroUsdPerMillion: BigInt(pricing.outputRateMicroUsdPerMillion),
  });
}

export async function settleProviderAttempt(
  attemptKey: string,
  usage: ProviderUsageResult | null
) {
  return settleUsageReservation(prisma, attemptKey, usage);
}

export async function markProviderAttemptUnknown(
  attemptKey: string,
  latencyMs?: number
): Promise<void> {
  await markUsageReservationUnknown(prisma, attemptKey, latencyMs);
}
