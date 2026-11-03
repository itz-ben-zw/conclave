'use client';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createUserMemory, deleteUserMemory, getUserMemories } from '@/lib/api';

type Memory = {
  id: string;
  content: string;
  visibility: 'private' | 'agents' | 'all';
  source: string;
  confidence: number;
  expiresAt: string | null;
  createdAt: string;
};

export default function MemoryPage() {
  const router = useRouter();
  const [memories, setMemories] = React.useState<Memory[]>([]);
  const [content, setContent] = React.useState('');
  const [visibility, setVisibility] = React.useState<Memory['visibility']>('agents');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');

  async function loadMemories() {
    try {
      setMemories(await getUserMemories());
    } catch (value) {
      if (value instanceof Error && value.message === 'Not authenticated') router.replace('/login');
      else setError(value instanceof Error ? value.message : 'Could not load memories');
    }
  }

  React.useEffect(() => {
    void loadMemories();
  }, []);

  async function handleCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!content.trim()) return;
    setBusy(true);
    setError('');
    try {
      const memory = await createUserMemory({
        content: content.trim(),
        visibility,
        source: 'manual',
        confidence: 0.8,
      });
      setMemories((current) => [memory, ...current]);
      setContent('');
    } catch (value) {
      setError(value instanceof Error ? value.message : 'Could not save memory');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(memoryId: string) {
    try {
      await deleteUserMemory(memoryId);
      setMemories((current) => current.filter((memory) => memory.id !== memoryId));
    } catch (value) {
      setError(value instanceof Error ? value.message : 'Could not delete memory');
    }
  }

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-6 py-8">
      <header>
        <Link href="/" className="text-sm font-semibold text-blue-600">← Conclave</Link>
        <h1 className="mt-2 text-3xl font-bold">User memory</h1>
        <p className="mt-1 text-gray-600">Facts and preferences that can carry across rooms and sessions.</p>
      </header>

      <section className="rounded-xl border bg-white p-6">
        <h2 className="mb-3 text-lg font-semibold">Add a memory</h2>
        <form onSubmit={handleCreate} className="space-y-3">
          <textarea
            required
            maxLength={5000}
            rows={4}
            value={content}
            onChange={(event) => setContent(event.target.value)}
            className="w-full rounded-lg border px-3 py-2"
            placeholder="Write a useful fact, preference or piece of context..."
          />
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-sm">
              Visibility
              <select value={visibility} onChange={(event) => setVisibility(event.target.value as Memory['visibility'])} className="ml-2 rounded-lg border px-3 py-2">
                <option value="private">Private to me</option>
                <option value="agents">Available to my agents</option>
                <option value="all">Shared with all agents</option>
              </select>
            </label>
            <button disabled={busy || !content.trim()} className="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white disabled:opacity-50">
              {busy ? 'Saving...' : 'Save memory'}
            </button>
          </div>
        </form>
        {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold">Saved memories ({memories.length})</h2>
        {memories.length === 0 ? (
          <p className="rounded-xl border border-dashed p-6 text-gray-500">No memories saved yet.</p>
        ) : (
          <div className="space-y-3">
            {memories.map((memory) => (
              <article key={memory.id} className="rounded-xl border bg-white p-4">
                <p className="whitespace-pre-wrap">{memory.content}</p>
                <div className="mt-3 flex items-center justify-between gap-3 text-xs text-gray-500">
                  <span>{memory.visibility} · {memory.source} · confidence {memory.confidence.toFixed(2)}</span>
                  <button onClick={() => void handleDelete(memory.id)} className="font-medium text-red-600 hover:underline">Delete</button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
