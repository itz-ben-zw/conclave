'use client';

import { AppShell } from '@/components/app-shell';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  deleteProviderCredential,
  getProviderCredentials,
  saveProviderCredential,
  type ProviderCredentialMetadata,
  type ProviderName,
} from '@/lib/api';

const PROVIDERS: Array<{
  id: ProviderName;
  name: string;
  description: string;
  keyUrl: string;
}> = [
  {
    id: 'openai',
    name: 'OpenAI',
    description: 'Use GPT models with your own OpenAI API account.',
    keyUrl: 'https://platform.openai.com/api-keys',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    description: 'Use Gemini models with your Google AI Studio API key.',
    keyUrl: 'https://aistudio.google.com/app/apikey',
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    description: 'Use Claude models with your Anthropic Console API key.',
    keyUrl: 'https://console.anthropic.com/settings/keys',
  },
];

const EMPTY_DRAFTS: Record<ProviderName, string> = {
  openai: '',
  gemini: '',
  anthropic: '',
};

export default function ProviderSettingsPage() {
  const router = useRouter();
  const [credentials, setCredentials] = React.useState<ProviderCredentialMetadata[]>([]);
  const [drafts, setDrafts] = React.useState<Record<ProviderName, string>>(EMPTY_DRAFTS);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState<ProviderName | null>(null);
  const [deleting, setDeleting] = React.useState<ProviderName | null>(null);
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');

  React.useEffect(() => {
    let active = true;

    getProviderCredentials()
      .then((result) => {
        if (active) setCredentials(result.credentials);
      })
      .catch((value) => {
        if (!active) return;
        if (value instanceof Error && value.message === 'Not authenticated') {
          router.replace('/login');
          return;
        }
        setError(value instanceof Error ? value.message : 'Could not load provider credentials');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [router]);

  function savedCredential(provider: ProviderName) {
    return credentials.find((credential) => credential.provider === provider);
  }

  async function handleSave(provider: ProviderName, event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const apiKey = drafts[provider].trim();
    if (!apiKey) {
      setError('Enter an API key before saving.');
      return;
    }

    setSaving(provider);
    setError('');
    setNotice('');
    try {
      const result = await saveProviderCredential(provider, apiKey);
      setCredentials((current) => [
        ...current.filter((credential) => credential.provider !== provider),
        result.credential,
      ]);
      setDrafts((current) => ({ ...current, [provider]: '' }));
      setNotice(`${PROVIDERS.find((item) => item.id === provider)?.name ?? provider} key saved. The key is not displayed again.`);
    } catch (value) {
      setError(value instanceof Error ? value.message : 'Could not save this API key');
    } finally {
      setSaving(null);
    }
  }

  async function handleDelete(provider: ProviderName) {
    const label = PROVIDERS.find((item) => item.id === provider)?.name ?? provider;
    if (!window.confirm(`Remove the saved ${label} API key? Agents using this provider will no longer be able to run.`)) {
      return;
    }

    setDeleting(provider);
    setError('');
    setNotice('');
    try {
      await deleteProviderCredential(provider);
      setCredentials((current) => current.filter((credential) => credential.provider !== provider));
      setNotice(`${label} key removed.`);
    } catch (value) {
      setError(value instanceof Error ? value.message : 'Could not remove this API key');
    } finally {
      setDeleting(null);
    }
  }

  return (
    <AppShell active="settings" title="Provider keys">
      <main className="w-full">
      <header>
        <Link href="/" className="text-sm font-semibold text-blue-600 hover:underline">← Conclave</Link>
        <h1 className="mt-3 text-3xl font-bold">Provider settings</h1>
        <Link href="/settings/usage" className="mt-2 inline-block text-sm font-medium text-blue-600 hover:underline">Manage usage budget →</Link>
        <p className="mt-2 max-w-2xl text-gray-600">
          Add your own AI provider keys. Conclave uses the key belonging to the owner of the room when an agent runs.
        </p>
      </header>

      <section className="rounded-xl border bg-gray-50 p-5">
        <h2 className="font-semibold">Your keys stay private</h2>
        <p className="mt-1 text-sm leading-6 text-gray-600">
          Keys are encrypted on the server with AES-256-GCM and are never returned to the browser after saving.
          Enter a new key to replace an existing one. Conclave does not display or store the key in browser storage.
        </p>
      </section>

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" aria-live="polite" className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">{notice}</p>}

      {loading ? (
        <p className="text-sm text-gray-500">Loading saved credentials…</p>
      ) : (
        <section className="grid gap-4 md:grid-cols-2">
          {PROVIDERS.map((provider) => {
            const credential = savedCredential(provider.id);
            const isSaving = saving === provider.id;
            const isDeleting = deleting === provider.id;

            return (
              <article key={provider.id} className="rounded-xl border bg-white p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold">{provider.name}</h2>
                    <p className="mt-1 text-sm text-gray-600">{provider.description}</p>
                  </div>
                  <span className={credential
                    ? 'shrink-0 rounded-full bg-green-50 px-2.5 py-1 text-xs font-medium text-green-700'
                    : 'shrink-0 rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-600'
                  }>
                    {credential ? 'Key saved' : 'Not configured'}
                  </span>
                </div>

                {credential && (
                  <p className="mt-3 text-xs text-gray-500">
                    Last updated {new Date(credential.updatedAt).toLocaleString()}
                  </p>
                )}

                <form onSubmit={(event) => void handleSave(provider.id, event)} className="mt-5 space-y-3">
                  <label className="block">
                    <span className="mb-1.5 block text-sm font-medium">
                      {credential ? 'Replace API key' : 'API key'}
                    </span>
                    <input
                      type="password"
                      autoComplete="new-password"
                      spellCheck={false}
                      required
                      maxLength={4096}
                      value={drafts[provider.id]}
                      onChange={(event) => setDrafts((current) => ({
                        ...current,
                        [provider.id]: event.target.value,
                      }))}
                      placeholder={credential ? 'Enter a new key to replace the saved one' : 'Paste your API key'}
                      className="w-full rounded-lg border px-3 py-2.5 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                    />
                  </label>

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="submit"
                      disabled={isSaving || isDeleting || !drafts[provider.id].trim()}
                      className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isSaving ? 'Saving…' : credential ? 'Replace key' : 'Save key'}
                    </button>
                    <a
                      href={provider.keyUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-sm font-medium text-blue-600 hover:underline"
                    >
                      Get an API key
                    </a>
                    {credential && (
                      <button
                        type="button"
                        onClick={() => void handleDelete(provider.id)}
                        disabled={isSaving || isDeleting}
                        className="text-sm font-medium text-red-600 hover:underline disabled:opacity-50"
                      >
                        {isDeleting ? 'Removing…' : 'Remove'}
                      </button>
                    )}
                  </div>
                </form>
              </article>
            );
          })}
        </section>
      )}

      <p className="text-xs leading-5 text-gray-500">
        Saving a key only stores it securely. Conclave does not validate the key against the provider until an agent makes a request.
        Set a Conclave monthly usage budget on the <Link href="/settings/usage" className="font-medium text-blue-600 hover:underline">usage settings page</Link>. Provider bills are still charged separately by each provider.
      </p>
    </main>
    </AppShell>
  );
}
