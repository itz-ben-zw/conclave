/**
 * Versioned standard-processing text token prices.
 *
 * Rates are integer micro-USD per 1,000,000 tokens. Unknown model IDs are
 * intentionally unsupported: callers must not interpret missing pricing as
 * free usage. Update the version whenever a rate or supported model changes.
 */
export const PRICING_CATALOG_VERSION = '2026-12-07';

export type BillableProvider = 'openai' | 'gemini' | 'anthropic';

export interface ModelPricing {
  provider: BillableProvider;
  model: string;
  inputRateMicroUsdPerMillion: number;
  outputRateMicroUsdPerMillion: number;
  sourceUrl: string;
}

const catalog: readonly ModelPricing[] = [
  {
    provider: 'openai',
    model: 'gpt-5.4-mini',
    inputRateMicroUsdPerMillion: 750_000,
    outputRateMicroUsdPerMillion: 4_500_000,
    sourceUrl: 'https://developers.openai.com/api/docs/pricing',
  },
  {
    provider: 'openai',
    model: 'gpt-5',
    inputRateMicroUsdPerMillion: 1_250_000,
    outputRateMicroUsdPerMillion: 10_000_000,
    sourceUrl: 'https://developers.openai.com/api/docs/pricing',
  },
  {
    provider: 'openai',
    model: 'gpt-5-mini',
    inputRateMicroUsdPerMillion: 250_000,
    outputRateMicroUsdPerMillion: 2_000_000,
    sourceUrl: 'https://developers.openai.com/api/docs/pricing',
  },
  {
    provider: 'openai',
    model: 'gpt-5-nano',
    inputRateMicroUsdPerMillion: 50_000,
    outputRateMicroUsdPerMillion: 400_000,
    sourceUrl: 'https://developers.openai.com/api/docs/pricing',
  },
  {
    provider: 'openai',
    model: 'gpt-4o',
    inputRateMicroUsdPerMillion: 2_500_000,
    outputRateMicroUsdPerMillion: 10_000_000,
    sourceUrl: 'https://developers.openai.com/api/docs/models/gpt-4o',
  },
  {
    provider: 'openai',
    model: 'gpt-4o-mini',
    inputRateMicroUsdPerMillion: 150_000,
    outputRateMicroUsdPerMillion: 600_000,
    sourceUrl: 'https://developers.openai.com/api/docs/models/gpt-4o-mini',
  },
  {
    provider: 'gemini',
    model: 'gemini-2.5-flash',
    inputRateMicroUsdPerMillion: 300_000,
    outputRateMicroUsdPerMillion: 2_500_000,
    sourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
  },
  {
    provider: 'anthropic',
    model: 'claude-sonnet-4-6',
    inputRateMicroUsdPerMillion: 3_000_000,
    outputRateMicroUsdPerMillion: 15_000_000,
    sourceUrl: 'https://platform.claude.com/docs/en/about-claude/pricing',
  },
  {
    provider: 'anthropic',
    model: 'claude-sonnet-5-5',
    inputRateMicroUsdPerMillion: 2_000_000,
    outputRateMicroUsdPerMillion: 10_000_000,
    sourceUrl: 'https://platform.claude.com/docs/en/about-claude/pricing',
  },
] as const;

export class UnknownModelPricingError extends Error {
  constructor(provider: string, model: string) {
    super(`No approved pricing exists for ${provider}/${model}`);
    this.name = 'UnknownModelPricingError';
  }
}

export function getModelPricing(
  provider: string,
  model: string
): ModelPricing {
  const pricing = catalog.find((item) => item.provider === provider && item.model === model);
  if (!pricing) throw new UnknownModelPricingError(provider, model);
  return pricing;
}

/**
 * Returns the ceiling of estimated standard input + output charges in
 * micro-USD. BigInt arithmetic avoids floating-point money calculations.
 */
export function calculateCostMicroUsd(
  inputTokens: number,
  outputTokens: number,
  pricing: Pick<ModelPricing, 'inputRateMicroUsdPerMillion' | 'outputRateMicroUsdPerMillion'>
): bigint {
  for (const [label, value] of [['inputTokens', inputTokens], ['outputTokens', outputTokens]] as const) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new RangeError(`${label} must be a non-negative safe integer`);
    }
  }
  for (const [label, value] of [
    ['inputRateMicroUsdPerMillion', pricing.inputRateMicroUsdPerMillion],
    ['outputRateMicroUsdPerMillion', pricing.outputRateMicroUsdPerMillion],
  ] as const) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new RangeError(`${label} must be a non-negative safe integer`);
    }
  }

  const numerator =
    BigInt(inputTokens) * BigInt(pricing.inputRateMicroUsdPerMillion) +
    BigInt(outputTokens) * BigInt(pricing.outputRateMicroUsdPerMillion);
  const denominator = 1_000_000n;
  return (numerator + denominator - 1n) / denominator;
}

export function listPricedModels(): readonly ModelPricing[] {
  return catalog;
}
