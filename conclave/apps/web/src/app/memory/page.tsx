'use client';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  createUserMemory,
  deleteUserMemory,
  getUserMemories,
  getUserMemorySettings,
  updateUserMemorySettings,
  getMemoryPermissions,
  setMemoryPermission,
  deleteMemoryPermission,
  type UserMemorySettings,
  type MemoryPermission,
} from '@/lib/api';

type Memory = {
  id: string;
  content: string;
  kind?: string;
  importance?: number;
  visibility: 'private' | 'agents' | 'all';
  source: string;
  confidence: number;
  expiresAt: string | null;
  createdAt: string;
};

const DEFAULT_SETTINGS: UserMemorySettings = {
  memoriesEnabled: true,
  autoCaptureEnabled: false,
  maxPromptMemories: 8,
  maxPromptCharacters: 4000,
  defaultRetentionDays: null,
  updatedAt: '',
};

export default function MemoryPage() {
  const router = useRouter();
  const [memories, setMemories] = React.useState<Memory[]>([]);
  const [permissions, setPermissions] = React.useState<MemoryPermission[]>([]);
  const [settings, setSettings] = React.useState<UserMemorySettings>(DEFAULT_SETTINGS);
  const [content, setContent] = React.useState('');
  const [kind, setKind] = React.useState('context');
  const [visibility, setVisibility] = React.useState<Memory['visibility']>('private');
  const [agentId, setAgentId] = React.useState('');
  const [permissionRead, setPermissionRead] = React.useState(true);
  const [retentionDays, setRetentionDays] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [settingsBusy, setSettingsBusy] = React.useState(false);
  const [permissionBusy, setPermissionBusy] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');

  async function loadPage() {
    const [nextMemories, nextSettings, nextPermissions] = await Promise.all([
      getUserMemories(),
      getUserMemorySettings(),
      getMemoryPermissions(),
    ]);
    setMemories(nextMemories);
    setSettings(nextSettings);
    setPermissions(nextPermissions);
    setRetentionDays(nextSettings.defaultRetentionDays?.toString() ?? '');
  }

  React.useEffect(() => {
    let active = true;
    Promise.all([getUserMemories(), getUserMemorySettings(), getMemoryPermissions()])
      .then(([nextMemories, nextSettings, nextPermissions]) => {
        if (!active) return;
        setMemories(nextMemories);
        setSettings(nextSettings);
        setPermissions(nextPermissions);
        setRetentionDays(nextSettings.defaultRetentionDays?.toString() ?? '');
      })
      .catch((value) => {
        if (!active) return;
        if (value instanceof Error && value.message === 'Not authenticated') {
          router.replace('/login');
        } else {
          setError(value instanceof Error ? value.message : 'Could not load memory settings');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [router]);

  async function handleCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!content.trim()) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const memory = await createUserMemory({
        content: content.trim(),
        visibility,
        kind,
        importance: 0.5,
        source: 'manual',
        confidence: 0.8,
      });
      setMemories((current) => [memory, ...current]);
      setContent('');
      setNotice('Memory saved.');
    } catch (value) {
      setError(value instanceof Error ? value.message : 'Could not save memory');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(memoryId: string) {
    setError('');
    setNotice('');
    try {
      await deleteUserMemory(memoryId);
      setMemories((current) => current.filter((memory) => memory.id !== memoryId));
      setNotice('Memory deleted.');
    } catch (value) {
      setError(value instanceof Error ? value.message : 'Could not delete memory');
    }
  }

  async function handleSaveSettings(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsedRetention = retentionDays.trim() === '' ? null : Number(retentionDays);
    if (parsedRetention !== null && (!Number.isInteger(parsedRetention) || parsedRetention < 1 || parsedRetention > 3650)) {
      setError('Default retention must be between 1 and 3650 days, or left blank for no default expiry.');
      return;
    }
    setSettingsBusy(true);
    setError('');
    setNotice('');
    try {
      const next = await updateUserMemorySettings({
        memoriesEnabled: settings.memoriesEnabled,
        maxPromptMemories: settings.maxPromptMemories,
        maxPromptCharacters: settings.maxPromptCharacters,
        defaultRetentionDays: parsedRetention,
      });
      setSettings(next);
      setRetentionDays(next.defaultRetentionDays?.toString() ?? '');
      setNotice('Memory settings saved.');
    } catch (value) {
      setError(value instanceof Error ? value.message : 'Could not save memory settings');
    } finally {
      setSettingsBusy(false);
    }
  }

  async function handleGrant(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = agentId.trim();
    if (!id) return;
    setPermissionBusy(true);
    setError('');
    setNotice('');
    try {
      const saved = await setMemoryPermission(id, permissionRead);
      setPermissions((current) => [
        saved,
        ...current.filter((item) => item.agentId !== saved.agentId),
      ]);
      setAgentId('');
      setNotice(permissionRead ? 'Agent read permission saved.' : 'Agent read denial saved.');
    } catch (value) {
      setError(value instanceof Error ? value.message : 'Could not save agent permission');
    } finally {
      setPermissionBusy(false);
    }
  }

  async function handlePermissionDelete(id: string) {
    const confirmed = window.confirm('Remove this permission override? The agent will return to the default visibility rules on each memory.');
    if (!confirmed) return;
    setPermissionBusy(true);
    setError('');
    setNotice('');
    try {
      await deleteMemoryPermission(id);
      setPermissions((current) => current.filter((item) => item.agentId !== id));
      setNotice('Permission override removed.');
    } catch (value) {
      setError(value instanceof Error ? value.message : 'Could not remove the permission');
    } finally {
      setPermissionBusy(false);
    }
  }

  async function handlePermissionChange(id: string, canRead: boolean) {
    setPermissionBusy(true);
    setError('');
    setNotice('');
    try {
      const saved = await setMemoryPermission(id, canRead);
      setPermissions((current) => current.map((item) => item.agentId === id ? saved : item));
      setNotice(canRead ? 'Agent read access enabled.' : 'Agent read access denied.');
    } catch (value) {
      setError(value instanceof Error ? value.message : 'Could not update the permission');
    } finally {
      setPermissionBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-6 py-8">
      <header>
        <Link href="/" className="text-sm font-semibold text-blue-600 hover:underline">← Conclave</Link>
        <h1 className="mt-2 text-3xl font-bold">User memory</h1>
        <p className="mt-1 text-gray-600">Facts and preferences that can carry across rooms and sessions. You control whether agents can use them.</p>
      </header>

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" aria-live="polite" className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">{notice}</p>}

      {loading ? (
        <p className="text-sm text-gray-500">Loading memory settings…</p>
      ) : (
        <>
          <section className="rounded-xl border bg-white p-6">
            <h2 className="mb-3 text-lg font-semibold">Memory controls</h2>
            <form onSubmit={handleSaveSettings} className="space-y-4">
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={settings.memoriesEnabled}
                  onChange={(event) => setSettings((current) => ({ ...current, memoriesEnabled: event.target.checked }))}
                  className="mt-1"
                />
                <span>
                  <span className="block font-medium">Use stored memories in agent prompts</span>
                  <span className="block text-sm text-gray-500">Turn this off to prevent all saved memories from being injected into future agent turns.</span>
                </span>
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-sm font-medium">Maximum memories per prompt</span>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={settings.maxPromptMemories}
                    onChange={(event) => setSettings((current) => ({ ...current, maxPromptMemories: Number(event.target.value) }))}
                    className="w-full rounded-lg border px-3 py-2"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-sm font-medium">Maximum memory characters</span>
                  <input
                    type="number"
                    min={0}
                    max={10000}
                    step={100}
                    value={settings.maxPromptCharacters}
                    onChange={(event) => setSettings((current) => ({ ...current, maxPromptCharacters: Number(event.target.value) }))}
                    className="w-full rounded-lg border px-3 py-2"
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="mb-1 block text-sm font-medium">Default retention (days)</span>
                  <input
                    type="number"
                    min={1}
                    max={3650}
                    value={retentionDays}
                    onChange={(event) => setRetentionDays(event.target.value)}
                    placeholder="Leave blank for no default expiry"
                    className="w-full rounded-lg border px-3 py-2"
                  />
                </label>
              </div>
              <button disabled={settingsBusy} className="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white disabled:opacity-50">
                {settingsBusy ? 'Saving…' : 'Save memory settings'}
              </button>
            </form>
            <p className="mt-3 text-xs leading-5 text-gray-500">Automatic memory extraction is not enabled. Conclave only uses memories you add or edit manually.</p>
          </section>

          <section className="rounded-xl border bg-white p-6">
            <h2 className="mb-3 text-lg font-semibold">Agent read permissions</h2>
            <p className="mb-4 text-sm text-gray-600">Use an agent ID to grant or deny that agent access to memories marked “Available to my agents.” An explicit denial also overrides “Shared with all agents.” Private memories are never shared. Agent write access is not supported.</p>
            <form onSubmit={handleGrant} className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
              <label className="block">
                <span className="mb-1 block text-sm font-medium">Agent ID</span>
                <input
                  required
                  value={agentId}
                  onChange={(event) => setAgentId(event.target.value)}
                  placeholder="Paste the agent UUID"
                  className="w-full rounded-lg border px-3 py-2"
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium">Read access</span>
                <select value={permissionRead ? 'allow' : 'deny'} onChange={(event) => setPermissionRead(event.target.value === 'allow')} className="w-full rounded-lg border px-3 py-2">
                  <option value="allow">Allow</option>
                  <option value="deny">Deny</option>
                </select>
              </label>
              <button disabled={permissionBusy || !agentId.trim()} className="rounded-lg border px-4 py-2 font-semibold disabled:opacity-50">
                {permissionBusy ? 'Saving…' : 'Save rule'}
              </button>
            </form>
            <div className="mt-4 divide-y">
              {permissions.length === 0 ? (
                <p className="py-3 text-sm text-gray-500">No agent-specific permission rules yet.</p>
              ) : permissions.map((permission) => (
                <div key={permission.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="font-medium">{permission.agent?.name ?? 'Agent'} <span className="text-xs font-normal text-gray-500">({permission.agent?.provider ?? 'unknown'} · {permission.agent?.model ?? 'model unavailable'})</span></p>
                    <p className="break-all text-xs text-gray-500">{permission.agentId}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={permission.canRead ? 'text-xs font-semibold text-green-700' : 'text-xs font-semibold text-red-700'}>
                      {permission.canRead ? 'Read allowed' : 'Read denied'}
                    </span>
                    <button disabled={permissionBusy} onClick={() => void handlePermissionChange(permission.agentId, !permission.canRead)} className="text-xs font-medium text-blue-600 hover:underline">
                      {permission.canRead ? 'Deny' : 'Allow'}
                    </button>
                    <button disabled={permissionBusy} onClick={() => void handlePermissionDelete(permission.agentId)} className="text-xs font-medium text-red-600 hover:underline">
                      Remove override
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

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
                  Type
                  <select value={kind} onChange={(event) => setKind(event.target.value)} className="ml-2 rounded-lg border px-3 py-2">
                    <option value="context">Context</option>
                    <option value="preference">Preference</option>
                    <option value="fact">Fact</option>
                    <option value="goal">Goal</option>
                    <option value="project">Project</option>
                    <option value="instruction">Instruction</option>
                  </select>
                </label>
                <label className="text-sm">
                  Visibility
                  <select value={visibility} onChange={(event) => setVisibility(event.target.value as Memory['visibility'])} className="ml-2 rounded-lg border px-3 py-2">
                    <option value="private">Private to me</option>
                    <option value="agents">Available to my agents</option>
                    <option value="all">Shared with all agents</option>
                  </select>
                </label>
                <button disabled={busy || !content.trim()} className="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white disabled:opacity-50">
                  {busy ? 'Saving…' : 'Save memory'}
                </button>
              </div>
            </form>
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
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-gray-500">
                      <span>{memory.kind ?? 'context'} · {memory.visibility} · {memory.source} · confidence {memory.confidence.toFixed(2)} · importance {(memory.importance ?? 0.5).toFixed(2)}</span>
                      <button onClick={() => void handleDelete(memory.id)} className="font-medium text-red-600 hover:underline">Delete</button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
