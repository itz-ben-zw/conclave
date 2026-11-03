'use client';

import { getRoom, sendMessage, startRoom, pauseRoom, resumeRoom, stopRoom, getRoomStatus, getAgents, addAgentToRoom, removeAgentFromRoom } from '@/lib/api';
import React from 'react';
import { useRouter } from 'next/navigation';

export default function RoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: roomId } = React.use(params);
  const [messages, setMessages] = React.useState<any[]>([]);
  const [content, setContent] = React.useState('');
  const [status, setStatus] = React.useState<any>(null);
  const [sending, setSending] = React.useState(false);
  const [availableAgents, setAvailableAgents] = React.useState<any[]>([]);
  const [roomAgents, setRoomAgents] = React.useState<any[]>([]);
  const [selectedAgent, setSelectedAgent] = React.useState('');
  const [agentError, setAgentError] = React.useState('');

  React.useEffect(() => {
    loadRoom();
    loadStatus();
    getAgents().then(setAvailableAgents).catch((err) => {
      if (err instanceof Error && err.message === 'Not authenticated') router.replace('/login');
      else console.error(err);
    });

    // SSE for real-time updates
    const es = new EventSource(
      `${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'}/api/v1/rooms/${roomId}/events`,
      { withCredentials: true }
    );
    es.onmessage = () => {
      void loadRoom();
      void loadStatus();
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
          <p className="text-gray-500 text-sm">{roomId}</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={async () => { await startRoom(roomId); loadStatus(); }}
            className="px-4 py-2 bg-green-600 text-white rounded-lg text-sm"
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

      <div className="flex-1 overflow-y-auto space-y-4 mb-4 border-b">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`max-w-[80%] p-3 rounded-lg ${
              m.senderType === 'human' ? 'ml-auto bg-blue-500 text-white' : 'mr-auto bg-gray-200 text-gray-900'
            }`}
          >
            <div className="text-xs font-semibold mb-1 opacity-70">
              {m.senderType === 'human' ? 'You' : m.senderType === 'agent' ? 'Agent' : 'System'}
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