import { describe, expect, it } from 'vitest';
import {
  calculateCostMicroUsd,
  getModelPricing,
  listPricedModels,
  PRICING_CATALOG_VERSION,
  UnknownModelPricingError,
} from './pricing';

describe('versioned model pricing', () => {
  it('exposes an explicit version and only approved model entries', () => {
    expect(PRICING_CATALOG_VERSION).toBe('2026-12-07');
    expect(listPricedModels().length).toBeGreaterThanOrEqual(4);
  });

  it('looks up exact provider and model pairs', () => {
    expect(getModelPricing('openai', 'gpt-5.4-mini').inputRateMicroUsdPerMillion).toBe(750_000);
    expect(getModelPricing('openai', 'gpt-5.4-mini').outputRateMicroUsdPerMillion).toBe(4_500_000);
    expect(getModelPricing('openai', 'gpt-4o').inputRateMicroUsdPerMillion).toBe(2_500_000);
    expect(getModelPricing('openai', 'gpt-5').inputRateMicroUsdPerMillion).toBe(1_250_000);
    expect(getModelPricing('openai', 'gpt-5-mini').outputRateMicroUsdPerMillion).toBe(2_000_000);
    expect(getModelPricing('openai', 'gpt-5-nano').outputRateMicroUsdPerMillion).toBe(400_000);
    expect(getModelPricing('anthropic', 'claude-sonnet-4-6').inputRateMicroUsdPerMillion).toBe(3_000_000);
    expect(getModelPricing('anthropic', 'claude-sonnet-4-6').outputRateMicroUsdPerMillion).toBe(15_000_000);
    expect(getModelPricing('anthropic', 'claude-sonnet-5-5').inputRateMicroUsdPerMillion).toBe(2_000_000);
    expect(() => getModelPricing('gemini', 'gpt-4o')).toThrow(UnknownModelPricingError);
    expect(() => getModelPricing('openai', 'gpt-4o-unknown')).toThrow(UnknownModelPricingError);
  });

  it('calculates integer micro-USD and rounds partial micro-dollars up', () => {
    const pricing = getModelPricing('openai', 'gpt-4o');
    expect(calculateCostMicroUsd(1_000_000, 1_000_000, pricing)).toBe(12_500_000n);
    expect(calculateCostMicroUsd(1, 0, pricing)).toBe(3n);
    expect(calculateCostMicroUsd(0, 1, pricing)).toBe(10n);
  });

  it('does not use floating-point arithmetic for large token counts', () => {
    const pricing = getModelPricing('anthropic', 'claude-sonnet-5-5');
    expect(calculateCostMicroUsd(200_000, 64_000, pricing)).toBe(1_040_000n);
  });

  it('rejects negative, fractional, and unsafe token values', () => {
    const pricing = getModelPricing('openai', 'gpt-4o');
    expect(() => calculateCostMicroUsd(-1, 0, pricing)).toThrow(RangeError);
    expect(() => calculateCostMicroUsd(1.5, 0, pricing)).toThrow(RangeError);
    expect(() => calculateCostMicroUsd(Number.MAX_SAFE_INTEGER + 1, 0, pricing)).toThrow(RangeError);
  });
});
