# Versioned model pricing catalogue

Current catalogue version: `2026-12-07`.

The catalogue covers standard text input/output token rates for a deliberately small set of exact model IDs. It does not assume that an unknown alias, preview model, regional endpoint, batch request, cached prompt, tool call, image, audio request, or third-party-hosted model has the same price.

| Provider / model | Input per 1M tokens | Output per 1M tokens | Source |
| --- | ---: | ---: | --- |
| OpenAI `gpt-5.4-mini` | $0.75 | $4.50 | [Official API pricing](https://developers.openai.com/api/docs/pricing) |
| OpenAI `gpt-5` | $1.25 | $10.00 | [Official API pricing](https://developers.openai.com/api/docs/pricing) |
| OpenAI `gpt-5-mini` | $0.25 | $2.00 | [Official API pricing](https://developers.openai.com/api/docs/pricing) |
| OpenAI `gpt-5-nano` | $0.05 | $0.40 | [Official API pricing](https://developers.openai.com/api/docs/pricing) |
| OpenAI `gpt-4o` | $2.50 | $10.00 | [Official model pricing](https://developers.openai.com/api/docs/models/gpt-4o) |
| OpenAI `gpt-4o-mini` | $0.15 | $0.60 | [Official model pricing](https://developers.openai.com/api/docs/models/gpt-4o-mini) |
| Gemini `gemini-2.5-flash` | $0.30 | $2.50 | [Official Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing) |
| Anthropic `claude-sonnet-4-6` | $3.00 | $15.00 | [Official Claude API pricing](https://platform.claude.com/docs/en/about-claude/pricing) |
| Anthropic `claude-sonnet-5-5` | $2.00 | $10.00 | [Official Claude API pricing](https://platform.claude.com/docs/en/about-claude/pricing) |

All rates are represented in code as integer micro-USD per million tokens. Cost arithmetic uses integer/BigInt operations and rounds a fractional micro-USD upward.

**Deprecation note:** The GPT-5, GPT-5 mini, and GPT-5 nano IDs in this catalogue have a scheduled API shutdown on 2026-12-11. GPT-4o and GPT-4o mini have a scheduled shutdown on 2027-01-14. They are retained for existing configurations only. Use `gpt-5.4-mini` for new OpenAI agents. See [OpenAI's official deprecation schedule](https://developers.openai.com/api/docs/deprecations). Anthropic retired the `claude-sonnet-4-5` alias on its API on 2026-11-30. Use a supported ID such as `claude-sonnet-4-6` or `claude-sonnet-5-5` instead. See [Anthropic's retirement notice](https://claude.com/changelog/claude-sonnet-4-5-retired) and [model ID/versioning documentation](https://platform.claude.com/docs/en/about-claude/models/model-ids-and-versions).

## Accounting boundary

These are standard text-token rates, not an invoice or a complete representation of every billing feature. The first implementation rejects unsupported pricing rather than silently assigning zero. The catalogue version and both rates are copied into each reservation so later catalogue changes do not rewrite historical estimates.

The current provider adapters do not expose all billable dimensions (for example cached input, audio, image, tools, regional uplifts, or every provider-specific surcharge). Those request modes must remain unavailable to budgeted execution until their usage and price dimensions are represented.

## Updating prices

1. Verify the exact model ID and standard API rates against the provider's official pricing page.
2. Add or change the exact model entry in `packages/shared/src/pricing.ts`.
3. Change `PRICING_CATALOG_VERSION` in the same commit.
4. Add/adjust arithmetic and lookup tests.
5. Record the date and official source in this document.
6. Run PostgreSQL CI before enabling the changed catalogue.

Rates can change. Recheck official sources before each catalogue update; do not infer a price from a model family name.
