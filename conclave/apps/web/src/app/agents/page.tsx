'use client';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createAgent, getAgents, getAgentMemories, createAgentMemory, deleteAgentMemory } from '@/lib/api';

type Agent = {
  id: string;
  name: string;
  provider: 'openai' | 'gemini' | 'anthropic';
  model: string;
  systemPrompt?: string | null;
};

export default function AgentsPage() {
  const router = useRouter();
  const [agents, setAgents] = React.useState<Agent[]>([]);
  const [name, setName] = React.useState('');
  const [provider, setProvider] = React.useState<Agent['provider']>('openai');
  const [model, setModel] = React.useState('gpt-4o-mini');
  const [systemPrompt, setSystemPrompt] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [expandedAgentId, setExpandedAgentId] = React.useState<string | null>(null);
  const [agentMemories, setAgentMemories] = React.useState<any[]>([]);
  const [memoryDraft, setMemoryDraft] = React.useState('');
  const [memoryError, setMemoryError] = React.useState('');

  React.useEffect(() => {
    getAgents()
      .then(setAgents)
      .catch((value) => {
        if (value instanceof Error && value.message === 'Not authenticated') router.replace('/login');
        else setError(value instanceof Error ? value.message : 'Could not load agents');
      });
  }, [router]);

  function changeProvider(value: Agent['provider']) {
    setProvider(value);
    if (value === 'openai') setModel('gpt-4o-mini');
    if (value === 'gemini') setModel('gemini-2.5-flash');
    if (value === 'anthropic') setModel('claude-sonnet-4-5');
  }

  async function handleCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const agent = await createAgent({
        name,
        provider,
        model,
        systemPrompt: systemPrompt.trim() || undefined,
      });
      setAgents((current) => [agent, ...current]);
      setName('');
      setSystemPrompt('');
    } catch (value) {
      setError(value instanceof Error ? value.message : 'Could not create agent');
    } finally {
      setBusy(false);
    }
  }

  async function toggleAgentMemories(agentId: string) {
    if (expandedAgentId === agentId) {
      setExpandedAgentId(null);
      return;
    }
    setExpandedAgentId(agentId);
    setMemoryError('');
    setMemoryDraft('');
    try {
      setAgentMemories(await getAgentMemories(agentId));
    } catch (value) {
      setMemoryError(value instanceof Error ? value.message : 'Could not load agent memory');
    }
  }

  async function handleCreateAgentMemory(agentId: string, event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!memoryDraft.trim()) return;
    setMemoryError('');
    try {
      const memory = await createAgentMemory(agentId, {
        content: memoryDraft.trim(),
        source: 'manual',
        confidence: 0.8,
      });
      setAgentMemories((current) => [memory, ...current]);
      setMemoryDraft('');
    } catch (value) {
      setMemoryError(value instanceof Error ? value.message : 'Could not save agent memory');
    }
  }

  async function handleDeleteAgentMemory(agentId: string, memoryId: string) {
    try {
      await deleteAgentMemory(agentId, memoryId);
      setAgentMemories((current) => current.filter((memory) => memory.id !== memoryId));
    } catch (value) {
      setMemoryError(value instanceof Error ? value.message : 'Could not delete agent memory');
    }
  }

  return (
    <main className="mx-auto max-w-5xl space-y-8 px-6 py-8">
      <header className="flex items-center justify-between">
        <div>
          <Link href="/" className="text-sm font-semibold text-blue-600">← Conclave</Link>
          <h1 className="mt-2 text-3xl font-bold">Your agents</h1>
          <p className="mt-1 text-gray-600">Create AI participants, then add them to a room.</p>
        </div>
      </header>

      <section className="rounded-xl border bg-white p-6">
        <h2 className="mb-4 text-xl font-semibold">Create an agent</h2>
        <form onSubmit={handleCreate} className="grid gap-4 md:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Agent name</span>
            <input required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-lg border px-3 py-2" placeholder="Researcher, Critic, Strategist..." />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Provider</span>
            <select value={provider} onChange={(e) => changeProvider(e.target.value as Agent['provider'])} className="w-full rounded-lg border px-3 py-2">
              <option value="openai">OpenAI</option>
              <option value="gemini">Google Gemini</option>
              <option value="anthropic">Anthropic Claude</option>
            </select>
          </label>
          <label className="block md:col-span-2">
            <span className="mb-1 block text-sm font-medium">Model ID</span>
            <input required value={model} onChange={(e) => setModel(e.target.value)} className="w-full rounded-lg border px-3 py-2" />
          </label>
          <label className="block md:col-span-2">
            <span className="mb-1 block text-sm font-medium">System instructions (optional)</span>
            <textarea rows={4} maxLength={10000} value={systemPrompt} onChange={(e) => setSystemPrompt(e.target.value)} className="w-full rounded-lg border px-3 py-2" placeholder="Define the agent's role, expertise and behaviour..." />
          </label>

          {error && <p role="alert" className="text-sm text-red-600 md:col-span-2">{error}</p>}

          <div className="md:col-span-2">
            <button disabled={busy} className="rounded-lg bg-blue-600 px-5 py-2.5 font-semibold text-white disabled:opacity-50">
              {busy ? 'Creating...' : 'Create agent'}
            </button>
          </div>
        </form>
      </section>

      <section>
        <h2 className="mb-3 text-xl font-semibold">Saved agents ({agents.length})</h2>
        {agents.length === 0 ? (
          <p className="rounded-xl border border-dashed p-6 text-gray-500">No agents yet. Create your first participant above.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {agents.map((agent) => (
              <article key={agent.id} className="rounded-xl border bg-white p-4">
                <div className="font-semibold">{agent.name}</div>
                <div className="mt-1 text-sm text-gray-500">{agent.provider} · {agent.model}</div>
                {agent.systemPrompt && <p className="mt-3 line-clamp-3 text-sm text-gray-600">{agent.systemPrompt}</p>}
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
