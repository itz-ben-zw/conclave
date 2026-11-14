# Usage budgets and provider-attempt accounting

## Budget behavior

- A user must explicitly configure a monthly limit before a paid generation can run. An absent budget blocks the call; it never means unlimited spend.
- Limits are stored as integer micro-USD (`1 USD = 1,000,000 micro-USD`). API values are decimal-free integer strings so JSON never has to serialize a JavaScript `BigInt`.
- Budget months are UTC calendar months. A new `UsageBudgetPeriod` row is created on first use in that month.
- Before each provider attempt, the worker calculates an estimated request cost using the versioned model catalogue and the adapter's token estimate, then reserves that amount in a serializable PostgreSQL transaction.
- The period row's conditional update checks the remaining committed balance in the same database statement that increments the reservation. Concurrent processes cannot reserve the same remaining balance twice.
- Each external attempt has its own stable attempt key. A retry is a new external attempt and gets a separate reservation and ledger trail.
- Once provider-reported token counts arrive, the reservation is reconciled to the actual token-based estimate from the stored pricing snapshot. A repeated settlement is idempotent.
- If usage is absent or an error may have reached the provider, the reservation is marked unknown and remains committed. The system does not silently refund potentially billed work.
- Ledger events are append-only. The period table is a transactional running balance, not the source of audit history.

## Meaning of a limit

The limit is enforced against Conclave's preflight cost estimate, not a direct view of a provider invoice. The current provider adapters estimate input tokens and receive provider-reported usage after completion. Tokenizers, hidden provider overhead, pricing changes, currency/tax differences, provider-side adjustments, and billing dimensions not represented in the adapter can cause invoice differences. The system reconciles reported input/output tokens where available, stores unknown usage conservatively, and blocks future work when the reserved budget is exhausted. It must never label this estimate as an exact invoice or guarantee a provider's invoice cannot differ.

Do not enable cached-token discounts, images, audio, tool charges, batch/flex/priority tiers, regional uplifts, or third-party-hosted variants until both their usage dimensions and their price rules are represented in the reservation and settlement model.

## API

- `GET /api/v1/usage/budget`: the authenticated user's budget and current UTC-month balances.
- `PUT /api/v1/usage/budget`: set `monthlyLimitMicroUsd` as a non-negative integer string. A limit cannot be lowered below already committed usage for the current month.
- `GET /api/v1/usage/summary`: current-month balances and recent ledger events.
- `GET /api/v1/usage/ledger?limit=50`: owner-scoped recent ledger events (maximum 100).

All routes require the user's authenticated session and send `Cache-Control: no-store`. Micro-USD values are returned as strings.

## Operational follow-up still required

- A supported workflow for safely reconciling unknown reservations using provider dashboard evidence.
- A reviewed manual release/adjustment event for reservations proven not to have been billed.
- A tokenizer-backed or otherwise provider-certified upper-bound input estimate if the product needs a stronger preflight guarantee than an estimate.
- Automated pricing catalogue review/refresh and alerting before rates change.
- UI for setting limits, showing estimate/actual/unknown states, and explaining why a request was blocked.

Unknown reservations must not be cleared merely to make the balance look better. Keep the source evidence and add an auditable adjustment event when reconciliation is implemented.
