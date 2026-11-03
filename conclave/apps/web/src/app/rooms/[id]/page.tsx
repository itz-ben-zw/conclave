'use client';

import { getRoom, sendMessage, startRoom, pauseRoom, resumeRoom, stopRoom, getRoomStatus, getAgents, addAgentToRoom, removeAgentFromRoom, getRoomMemories, createRoomMemory, deleteRoomMemory } from '@/lib/api';
import React from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

export default function RoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: roomId } = React.use(params);
  const router = useRouter();
  const [messages, setMessages] = React.useState<any[]>([]);
  const [content, setContent] = React.useState('');
  const [status, setStatus] = React.useState<any>(null);
  const [sending, setSending] = React.useState(false);
  const [availableAgents, setAvailableAgents] = React.useState<any[]>([]);
  const [roomAgents, setRoomAgents] = React.useState<any[]>([]);
  const [selectedAgent, setSelectedAgent] = React.useState('');
  const [agentError, setAgentError] = React.useState('');
  const [roomMemories, setRoomMemories] = React.useState<any[]>([]);
  const [newRoomMemory, setNewRoomMemory] = React.useState('');
  const [memoryError, setMemoryError] = React.useState('');
  const [savingMemory, setSavingMemory] = React.useState(false);

  React.useEffect(() => {
    loadRoom();
    loadStatus();
    loadRoomMemories();
    getAgents().then(setAvailableAgents).catch((err) => {
      if (err instanceof Error && err.message === 'Not authenticated') router.replace('/login');
      else console.error(err);
    });

    // SSE for real-time updates
    const es = new EventSource(
      `${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'}/api/v1/rooms/${roomId}/events`,
      { withCredentials: true }
    );
    // The initial requests above may race with stream establishment. Refresh
    // once the server has established its cursor so no event falls into the gap.
    es.onopen = () => {
      void loadRoom();
      void loadStatus();
      void loadRoomMemories();
    };
    es.onmessage = () => {
      void loadRoom();
      void loadStatus();
      void loadRoomMemories();
    };
    return () => es.close();
  }, [roomId, router]);

  async function loadRoom() {
    try {
      const data = await getRoom(roomId);
      setMessages(data.messages || []);
      setRoomAgents((data.members || []).filter((member: any) => member.agent).map((member: any) => member.agent));
    } catch (err) {
      if (err instanceof Error && err.message === 'Not authenticated') router.replace('/login');
      else console.error(err);
    }
  }

  async function loadStatus() {
    try {
      const data = await getRoomStatus(roomId);
      setStatus(data);
    } catch (err) {
      if (err instanceof Error && err.message === 'Not authenticated') router.replace('/login');
      else console.error(err);
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!content.trim()) return;
    setSending(true);
    try {
      const msg = await sendMessage(roomId, content);
      setMessages((prev) => [...prev, msg]);
      setContent('');
    } catch (err) {
      console.error(err);
    } finally {
      setSending(false);
    }
  }

  async function loadRoomMemories() {
    try {
      setRoomMemories(await getRoomMemories(roomId));
    } catch (err) {
      if (err instanceof Error && err.message === 'Not authenticated') router.replace('/login');
      else setMemoryError(err instanceof Error ? err.message : 'Could not load room memory');
    }
  }

  async function handleAddRoomMemory(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!newRoomMemory.trim()) return;
    setSavingMemory(true);
    setMemoryError('');
    try {
      await createRoomMemory(roomId, { content: newRoomMemory.trim(), source: 'manual' });
      setNewRoomMemory('');
      await loadRoomMemories();
    } catch (err) {
      setMemoryError(err instanceof Error ? err.message : 'Could not save room memory');
    } finally {
      setSavingMemory(false);
    }
  }

  async function handleDeleteRoomMemory(memoryId: string) {
    setMemoryError('');
    try {
      await deleteRoomMemory(roomId, memoryId);
      setRoomMemories((current) => current.filter((memory) => memory.id !== memoryId));
    } catch (err) {
      setMemoryError(err instanceof Error ? err.message : 'Could not delete room memory');
    }
  }

  async function handleAddAgent() {
    if (!selectedAgent) return;
    setAgentError('');
    try {
      await addAgentToRoom(roomId, selectedAgent, roomAgents.length);
      setSelectedAgent('');
      await loadRoom();
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : 'Could not add agent');
    }
  }

  async function handleRemoveAgent(agentId: string) {
    setAgentError('');
    try {
      await removeAgentFromRoom(roomId, agentId);
      await loadRoom();
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : 'Could not remove agent');
    }
  }

  return (
    <div className="max-w-4xl mx-auto p-6 h-[calc(100vh-4rem)] flex flex-col">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold">Room</h1>
          <p className="text-gray-500 text-sm">{roomId} · {status?.status ?? "loading"}</p>
        </div>
        <div className="flex gap-2">
          <button
            disabled={roomAgents.length === 0}
            onClick={async () => { await startRoom(roomId); loadStatus(); }}
            className="px-4 py-2 bg-green-600 text-white rounded-lg text-sm disabled:opacity-40"
          >
            Start
          </button>
          <button
            onClick={async () => { await pauseRoom(roomId); loadStatus(); }}
            className="px-4 py-2 bg-yellow-600 text-white rounded-lg text-sm"
          >
            Pause
          </button>
          <button
            onClick={async () => { await resumeRoom(roomId); loadStatus(); }}
            className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm"
          >
            Resume
          </button>
          <button
            onClick={async () => { await stopRoom(roomId); loadStatus(); }}
            className="px-4 py-2 bg-red-600 text-white rounded-lg text-sm"
          >
            Stop
          </button>
        </div>
      </div>

      <section className="mb-4 rounded-xl border bg-white p-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-semibold">AI participants ({roomAgents.length})</h2>
            <p className="text-xs text-gray-500">Add agents to take part in this room's round-robin discussion.</p>
          </div>
          <Link href="/agents" className="text-sm font-medium text-blue-600 hover:underline">Manage agents</Link>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {roomAgents.map((agent) => (
            <span key={agent.id} className="inline-flex items-center gap-2 rounded-full bg-gray-100 px-3 py-1.5 text-sm">
              {agent.name}
              <button type="button" onClick={() => void handleRemoveAgent(agent.id)} aria-label={'Remove ' + agent.name} className="font-bold text-gray-500 hover:text-red-600">×</button>
            </span>
          ))}
          {roomAgents.length === 0 && <span className="text-sm text-gray-500">No agents in this room yet.</span>}
        </div>

        <div className="mt-3 flex gap-2">
          <select value={selectedAgent} onChange={(event) => setSelectedAgent(event.target.value)} className="min-w-0 flex-1 rounded-lg border px-3 py-2 text-sm">
            <option value="">Choose an agent to add...</option>
            {availableAgents.filter((agent) => !roomAgents.some((member) => member.id === agent.id)).map((agent) => (
              <option key={agent.id} value={agent.id}>{agent.name} · {agent.provider}</option>
            ))}
          </select>
          <button type="button" disabled={!selectedAgent} onClick={() => void handleAddAgent()} className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">Add agent</button>
        </div>
        {agentError && <p role="alert" className="mt-2 text-sm text-red-600">{agentError}</p>}
      </section>

      <section className="mb-4 rounded-xl border bg-white p-4">
        <h2 className="font-semibold">Room memory ({roomMemories.length})</h2>
        <p className="mt-1 text-xs text-gray-500">Shared reference notes available to every AI agent in this room.</p>
        <div className="mt-3 space-y-2">
          {roomMemories.map((memory) => (
            <article key={memory.id} className="rounded-lg bg-gray-50 p-3">
              <div className="whitespace-pre-wrap text-sm">{memory.content}</div>
              <div className="mt-2 flex items-center justify-between text-xs text-gray-500">
                <span>{memory.source} · confidence {Number(memory.confidence).toFixed(2)}</span>
                <button type="button" onClick={() => void handleDeleteRoomMemory(memory.id)} className="font-medium text-red-600 hover:underline">Delete</button>
              </div>
            </article>
          ))}
          {roomMemories.length === 0 && <p className="text-sm text-gray-500">No shared notes yet.</p>}
        </div>
        <form onSubmit={handleAddRoomMemory} className="mt-3 flex gap-2">
          <input value={newRoomMemory} onChange={(event) => setNewRoomMemory(event.target.value)} maxLength={5000} className="min-w-0 flex-1 rounded-lg border px-3 py-2 text-sm" placeholder="Add a useful room fact or decision..." />
          <button disabled={savingMemory || !newRoomMemory.trim()} className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">
            {savingMemory ? 'Saving...' : 'Save'}
          </button>
        </form>
        {memoryError && <p role="alert" className="mt-2 text-sm text-red-600">{memoryError}</p>}
      </section>

      <div className="flex-1 overflow-y-auto space-y-4 mb-4 border-b">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`max-w-[80%] p-3 rounded-lg ${
              m.senderType === 'human' ? 'ml-auto bg-blue-500 text-white' : 'mr-auto bg-gray-200 text-gray-900'
            }`}
          >
            <div className="text-xs font-semibold mb-1 opacity-70">
              {m.senderType === 'human' ? 'You' : m.senderType === 'agent' ? (roomAgents.find((agent) => agent.id === m.senderId)?.name || availableAgents.find((agent) => agent.id === m.senderId)?.name || 'Agent') : 'System'}
            </div>
            <div>{m.content}</div>
          </div>
        ))}
      </div>

      <form onSubmit={handleSend} className="flex gap-2">
        <input
          className="flex-1 px-4 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none disabled:opacity-50"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Type a message..."
          disabled={sending}
        />
        <button
          disabled={sending || !content.trim()}
          className="px-5 py-2 bg-blue-600 text-white rounded-lg disabled:opacity-50"
        >
          Send
        </button>
      </form>
    </div>
  );
}