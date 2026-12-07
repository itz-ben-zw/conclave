'use client';

import { getRoom, sendMessage, startRoom, pauseRoom, resumeRoom, stopRoom, getRoomStatus, getAgents, addAgentToRoom, removeAgentFromRoom, getRoomMemories, createRoomMemory, deleteRoomMemory } from '@/lib/api';
import React from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AppShell } from '@/components/app-shell';

export default function RoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: roomId } = React.use(params);
  const router = useRouter();
  const [messages, setMessages] = React.useState<any[]>([]);
  const [roomTitle, setRoomTitle] = React.useState('Conversation');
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
      setRoomTitle(data.title || 'Conversation');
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
    <AppShell active="rooms" title={roomTitle}>
      <div className="chat-layout">
        <header className="chat-header">
          <div className="min-w-0">
            <div className="eyebrow">Shared room</div>
            <h1 className="chat-title mt-1 truncate">{roomTitle}</h1>
            <p className="chat-subtitle">{roomAgents.length} AI {roomAgents.length === 1 ? 'participant' : 'participants'} · {status?.status || 'Connecting'}</p>
          </div>
          <div className="chat-tools">
            <button disabled={roomAgents.length === 0} onClick={async () => { await startRoom(roomId); void loadStatus(); }} className="primary-button !py-2 !px-3">Start</button>
            <button onClick={async () => { await pauseRoom(roomId); void loadStatus(); }} className="secondary-button">Pause</button>
            <button onClick={async () => { await resumeRoom(roomId); void loadStatus(); }} className="secondary-button">Resume</button>
            <button onClick={async () => { await stopRoom(roomId); void loadStatus(); }} className="secondary-button">Stop</button>
          </div>
        </header>

        <details className="chat-details">
          <summary>Participants and room memory · {roomAgents.length} {roomAgents.length === 1 ? 'agent' : 'agents'} · {roomMemories.length} notes</summary>
          <div className="chat-details-body grid gap-5 md:grid-cols-2">
            <section>
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-[12px] font-semibold">AI participants</h2>
                <Link href="/agents" className="text-[11px] text-[#2878e8]">Manage agents</Link>
              </div>
              <div className="mt-2 flex flex-wrap">
                {roomAgents.map((agent) => (
                  <span key={agent.id} className="agent-chip">
                    {agent.name}
                    <button type="button" onClick={() => void handleRemoveAgent(agent.id)} aria-label={'Remove ' + agent.name} className="text-[#929399] hover:text-red-600">×</button>
                  </span>
                ))}
                {roomAgents.length === 0 && <p className="muted-copy">No agents in this room yet.</p>}
              </div>
              <div className="mt-3 flex gap-2">
                <select aria-label="Choose an agent" value={selectedAgent} onChange={(event) => setSelectedAgent(event.target.value)} className="field min-w-0 flex-1 !py-2 !text-xs">
                  <option value="">Add an agent…</option>
                  {availableAgents.filter((agent) => !roomAgents.some((member) => member.id === agent.id)).map((agent) => (
                    <option key={agent.id} value={agent.id}>{agent.name} · {agent.provider}</option>
                  ))}
                </select>
                <button type="button" disabled={!selectedAgent} onClick={() => void handleAddAgent()} className="secondary-button disabled:opacity-40">Add</button>
              </div>
              {agentError && <p role="alert" className="error-copy mt-2">{agentError}</p>}
            </section>

            <section>
              <h2 className="text-[12px] font-semibold">Room memory</h2>
              <p className="muted-copy mt-1">Shared notes available to agents in this room.</p>
              <div className="mt-2 space-y-2">
                {roomMemories.map((memory) => (
                  <article key={memory.id} className="rounded-lg border border-[#e7e7eb] bg-white p-3">
                    <p className="whitespace-pre-wrap text-xs leading-5">{memory.content}</p>
                    <div className="mt-2 flex items-center justify-between text-[10px] text-[#929399]">
                      <span>{memory.source} · confidence {Number(memory.confidence).toFixed(2)}</span>
                      <button type="button" onClick={() => void handleDeleteRoomMemory(memory.id)} className="text-red-600">Delete</button>
                    </div>
                  </article>
                ))}
                {roomMemories.length === 0 && <p className="muted-copy">No shared notes yet.</p>}
              </div>
              <form onSubmit={handleAddRoomMemory} className="mt-3 flex gap-2">
                <input aria-label="New room memory" value={newRoomMemory} onChange={(event) => setNewRoomMemory(event.target.value)} maxLength={5000} className="field min-w-0 !py-2 !text-xs" placeholder="Add a shared note…" />
                <button disabled={savingMemory || !newRoomMemory.trim()} className="secondary-button disabled:opacity-40">{savingMemory ? 'Saving…' : 'Save'}</button>
              </form>
              {memoryError && <p role="alert" className="error-copy mt-2">{memoryError}</p>}
            </section>
          </div>
        </details>

        <section className="chat-transcript" aria-label="Conversation">
          {messages.length === 0 ? (
            <div className="m-auto max-w-sm py-12 text-center">
              <div className="empty-state-icon">✳</div>
              <h2 className="text-[14px] font-semibold">Start the conversation</h2>
              <p className="muted-copy mt-2">Send a message to the room. Your agents can join when you start the discussion.</p>
            </div>
          ) : messages.map((message) => {
            const isHuman = message.senderType === 'human';
            const author = isHuman
              ? 'You'
              : message.senderType === 'agent'
                ? (roomAgents.find((agent) => agent.id === message.senderId)?.name || availableAgents.find((agent) => agent.id === message.senderId)?.name || 'Agent')
                : 'Conclave';
            return (
              <article key={message.id} className={`chat-message ${isHuman ? 'chat-message-human' : 'chat-message-agent'}`}>
                <div className="message-author">{author}</div>
                <div className="message-bubble">{message.content}</div>
              </article>
            );
          })}
        </section>

        <div className="chat-composer-wrap">
          <form onSubmit={handleSend} className="chat-composer">
            <label className="chat-composer-label" htmlFor="room-message">Message the room</label>
            <textarea
              id="room-message"
              rows={1}
              value={content}
              onChange={(event) => setContent(event.target.value)}
              placeholder="Message your room…"
              disabled={sending}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <button aria-label="Send message" className="chat-send" disabled={sending || !content.trim()}>↑</button>
          </form>
          <p className="chat-footnote">Conclave brings your agents into one conversation. Enter to send · Shift + Enter for a new line.</p>
        </div>
      </div>
    </AppShell>
  );
}