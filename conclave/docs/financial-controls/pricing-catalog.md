# Versioned model pricing catalogue

Current catalogue version: `2026-12-03`.

The initial catalogue covers standard text input/output token rates for a deliberately small set of exact model IDs. It does not assume that an unknown alias, preview model, regional endpoint, batch request, cached prompt, tool call, image, audio request, or third-party-hosted model has the same price.

| Provider / model | Input per 1M tokens | Output per 1M tokens | Source |
| --- | ---: | ---: | --- |
| OpenAI `gpt-5` | $1.25 | $10.00 | [Official API pricing](https://developers.openai.com/api/docs/pricing) |
| OpenAI `gpt-5-mini` | $0.25 | $2.00 | [Official API pricing](https://developers.openai.com/api/docs/pricing) |
| OpenAI `gpt-5-nano` | $0.05 | $0.40 | [Official API pricing](https://developers.openai.com/api/docs/pricing) |
| OpenAI `gpt-4o` | $2.50 | $10.00 | [Official model pricing](https://developers.openai.com/api/docs/models/gpt-4o) |
| OpenAI `gpt-4o-mini` | $0.15 | $0.60 | [Official model pricing](https://developers.openai.com/api/docs/models/gpt-4o-mini) |
| Gemini `gemini-2.5-flash` | $0.30 | $2.50 | [Official Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing) |
| Anthropic `claude-sonnet-5-5` | $2.00 | $10.00 | [Official Claude API pricing](https://platform.claude.com/docs/en/about-claude/pricing) |

All rates are represented in code as integer micro-USD per million tokens. Cost arithmetic uses integer/BigInt operations and rounds a fractional micro-USD upward.

**Deprecation note:** At this catalogue snapshot, OpenAI labels `gpt-5`, `gpt-5-mini`, `gpt-5-nano`, `gpt-4o`, and `gpt-4o-mini` as deprecated. Their standard rates are retained for existing Conclave configurations that still use those exact IDs. Do not choose deprecated models for new agents; add a current exact model ID only after verifying its standard text rates from the official pricing page.

## Accounting boundary

These are standard text-token rates, not an invoice or a complete representation of every billing feature. The first implementation must reject unsupported pricing rather than silently assign zero. The catalogue version and both rates are copied into each reservation so later catalogue changes do not rewrite historical estimates.

The current provider adapters do not expose all billable dimensions (for example cached input, audio, image, tools, regional uplifts, or every provider-specific surcharge). Those request modes must remain unavailable to budgeted execution until their usage and price dimensions are represented.

## Updating prices

1. Verify the exact model ID and standard API rates against the provider's official pricing page.
2. Add or change the exact model entry in `packages/shared/src/pricing.ts`.
3. Change `PRICING_CATALOG_VERSION` in the same commit.
4. Add/adjust arithmetic and lookup tests.
5. Record the date and official source in this document.
6. Run PostgreSQL CI before enabling the changed catalogue.

Rates can change. Recheck official sources before each catalogue update; do not infer a price from a model family name.
