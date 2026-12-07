'use client';

import { AppShell } from '@/components/app-shell';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  getUsageBudget,
  getUsageSummary,
  setUsageBudget,
  type UsageBudget,
  type UsageLedgerEntry,
  type UsageSummary,
} from '@/lib/api';

function parseUsdToMicroUsd(value: string): string | null {
  const match = value.trim().match(/^(0|[1-9][0-9]*)(?:\.([0-9]{1,6}))?$/);
  if (!match) return null;
  const whole = BigInt(match[1]);
  const fractional = BigInt((match[2] ?? '').padEnd(6, '0') || '0');
  return (whole * 1_000_000n + fractional).toString();
}

function formatMicroUsd(value: string | null | undefined): string {
  const amount = BigInt(value ?? '0');
  const whole = amount / 1_000_000n;
  const fraction = (amount % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '');
  return fraction ? `$${whole.toString()}.${fraction}` : `$${whole.toString()}`;
}

function formatTimestamp(value: string): string {
  return new Date(value).toLocaleString();
}

function EntryStatus({ entry }: { entry: UsageLedgerEntry }) {
  const status = entry.usageStatus.replaceAll('_', ' ');
  return (
    <span className="rounded-full bg-gray-100 px-2 py-1 text-xs text-gray-700">
      {status || entry.eventType.toLowerCase()}
    </span>
  );
}

export default function UsageSettingsPage() {
  const router = useRouter();
  const [budget, setBudget] = React.useState<UsageBudget | null>(null);
  const [summary, setSummary] = React.useState<UsageSummary | null>(null);
  const [draft, setDraft] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');

  async function reload() {
    const [nextBudget, nextSummary] = await Promise.all([
      getUsageBudget(),
      getUsageSummary(),
    ]);
    setBudget(nextBudget);
    setSummary(nextSummary);
    if (nextBudget.configured && nextBudget.monthlyLimitMicroUsd !== null) {
      setDraft(formatMicroUsd(nextBudget.monthlyLimitMicroUsd).replace(/^\$/, ''));
    }
  }

  React.useEffect(() => {
    let active = true;
    Promise.all([getUsageBudget(), getUsageSummary()])
      .then(([nextBudget, nextSummary]) => {
        if (!active) return;
        setBudget(nextBudget);
        setSummary(nextSummary);
        if (nextBudget.configured && nextBudget.monthlyLimitMicroUsd !== null) {
          setDraft(formatMicroUsd(nextBudget.monthlyLimitMicroUsd).replace(/^\$/, ''));
        }
      })
      .catch((value) => {
        if (!active) return;
        if (value instanceof Error && value.message === 'Not authenticated') {
          router.replace('/login');
          return;
        }
        setError(value instanceof Error ? value.message : 'Could not load usage details');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [router]);

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const microUsd = parseUsdToMicroUsd(draft);
    if (microUsd === null) {
      setError('Enter a valid USD amount with no more than 6 decimal places.');
      return;
    }

    setSaving(true);
    setError('');
    setNotice('');
    try {
      await setUsageBudget(microUsd);
      await reload();
      setNotice('Monthly usage budget saved.');
    } catch (value) {
      setError(value instanceof Error ? value.message : 'Could not save your usage budget');
    } finally {
      setSaving(false);
    }
  }

  const recentEntries = summary?.recentEntries ?? [];
  const configured = budget?.configured ?? false;

  return (
    <AppShell active="settings" title="Usage & budget">
      <main className="w-full">
      <header>
        <Link href="/" className="text-sm font-semibold text-blue-600 hover:underline">← Conclave</Link>
        <h1 className="mt-3 text-3xl font-bold">Usage &amp; budget</h1>
        <p className="mt-2 max-w-2xl text-gray-600">
          Set a monthly AI usage estimate limit and review the provider attempts recorded by Conclave.
        </p>
        <Link href="/settings/providers" className="mt-2 inline-block text-sm font-medium text-blue-600 hover:underline">Manage provider keys →</Link>
      </header>

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" aria-live="polite" className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">{notice}</p>}

      {loading ? (
        <p className="text-sm text-gray-500">Loading usage details…</p>
      ) : (
        <>
          <section className="rounded-xl border bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">Monthly AI budget</h2>
                <p className="mt-1 text-sm text-gray-600">
                  The period starts {budget?.periodStart.slice(0, 10)} (UTC).
                </p>
              </div>
              <span className={configured
                ? 'rounded-full bg-green-50 px-2.5 py-1 text-xs font-medium text-green-700'
                : 'rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800'
              }>
                {configured ? 'Budget configured' : 'Budget required'}
              </span>
            </div>

            {!configured && (
              <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                Paid AI generation is blocked until you configure a monthly budget. A missing budget does not mean unlimited usage.
              </p>
            )}

            <form onSubmit={handleSave} className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-end">
              <label className="block flex-1">
                <span className="mb-1.5 block text-sm font-medium">Monthly limit (USD)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  spellCheck={false}
                  required
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  placeholder="For example, 10.00"
                  className="w-full rounded-lg border px-3 py-2.5 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
                <span className="mt-1 block text-xs text-gray-500">Use a decimal point and up to 6 decimal places.</span>
              </label>
              <button
                type="submit"
                disabled={saving || !draft.trim()}
                className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? 'Saving…' : configured ? 'Update budget' : 'Set budget'}
              </button>
            </form>
            {budget?.configured && budget.monthlyLimitMicroUsd !== null && (
              <p className="mt-3 text-sm text-gray-600">
                Current limit: <strong>{formatMicroUsd(budget.monthlyLimitMicroUsd)}</strong>
              </p>
            )}
          </section>

          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border bg-white p-4">
              <p className="text-sm text-gray-500">Reported spend</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{formatMicroUsd(budget?.spentMicroUsd)}</p>
            </div>
            <div className="rounded-xl border bg-white p-4">
              <p className="text-sm text-gray-500">Reserved</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{formatMicroUsd(budget?.reservedMicroUsd)}</p>
            </div>
            <div className="rounded-xl border bg-white p-4">
              <p className="text-sm text-gray-500">Committed</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{formatMicroUsd(budget?.committedMicroUsd)}</p>
            </div>
            <div className="rounded-xl border bg-white p-4">
              <p className="text-sm text-gray-500">Remaining estimate</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">
                {configured ? formatMicroUsd(budget?.remainingMicroUsd) : '—'}
              </p>
            </div>
          </section>

          <section className="rounded-xl border bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold">Recent provider activity</h2>
                <p className="mt-1 text-sm text-gray-600">Latest entries for the current UTC month.</p>
              </div>
            </div>
            {recentEntries.length === 0 ? (
              <p className="mt-4 text-sm text-gray-500">No provider usage has been recorded this month.</p>
            ) : (
              <div className="mt-4 divide-y">
                {recentEntries.map((entry) => (
                  <article key={entry.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-medium">{entry.provider} · {entry.model}</p>
                        <p className="mt-1 text-xs text-gray-500">
                          Attempt {entry.attempt} · {formatTimestamp(entry.createdAt)}
                        </p>
                      </div>
                      <EntryStatus entry={entry} />
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-gray-600">
                      <span>Estimated {formatMicroUsd(entry.estimatedCostMicroUsd)}</span>
                      <span>Reserved {formatMicroUsd(entry.reservedMicroUsd)}</span>
                      <span>Actual {entry.actualCostMicroUsd === null ? 'Unknown' : formatMicroUsd(entry.actualCostMicroUsd)}</span>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      <aside className="rounded-xl border bg-gray-50 p-4 text-sm leading-6 text-gray-600">
        The budget is enforced against Conclave's preflight token-cost estimate, not the provider's invoice. Tokenization, hidden overhead, pricing changes, and unsupported billing dimensions can make the actual bill different. Check your provider account for the authoritative amount.
      </aside>
    </main>
    </AppShell>
  );
}
