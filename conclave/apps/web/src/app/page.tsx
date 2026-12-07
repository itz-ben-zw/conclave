'use client';

import { getRooms, createRoom } from '@/lib/api';
import React from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AppShell } from '@/components/app-shell';

type Room = {
  id: string;
  title: string;
  status?: string;
  members?: Array<unknown>;
  autonomousEnabled?: boolean;
};

export default function Home() {
  const router = useRouter();
  const [rooms, setRooms] = React.useState<Room[]>([]);
  const [title, setTitle] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    void loadRooms();
  }, []);

  async function loadRooms() {
    try {
      const data = await getRooms();
      setRooms(data as Room[]);
    } catch (err) {
      if (err instanceof Error && err.message === 'Not authenticated') {
        router.replace('/login');
        return;
      }
      setError(err instanceof Error ? err.message : 'Could not load your chats');
    }
  }

  async function handleCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim()) return;
    setLoading(true);
    setError('');
    try {
      const room = await createRoom({ title: title.trim() });
      setRooms((current) => [room as Room, ...current]);
      setTitle('');
      router.push(`/rooms/${(room as Room).id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create a chat');
    } finally {
      setLoading(false);
    }
  }

  return (
    <AppShell active="rooms" title="Chats">
      <section className="page-heading">
        <div className="eyebrow">Your workspace</div>
        <h1 className="page-title">Good conversations start here.</h1>
        <p className="page-subtitle">Bring your AI agents into one room and think things through together.</p>
      </section>

      <section className="panel p-4 sm:p-5 mb-8">
        <form onSubmit={handleCreate} className="flex flex-col gap-3 sm:flex-row">
          <label className="sr-only" htmlFor="new-room-title">New chat name</label>
          <input
            id="new-room-title"
            className="field flex-1"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={120}
            placeholder="Start a new conversation..."
          />
          <button className="primary-button" disabled={loading || !title.trim()}>
            {loading ? 'Creating…' : '＋ New chat'}
          </button>
        </form>
        {error && <p role="alert" className="error-copy mt-3">{error}</p>}
      </section>

      <div className="flex items-center justify-between mb-3">
        <h2 className="text-[13px] font-semibold tracking-tight">Recent conversations</h2>
        <span className="muted-copy">{rooms.length} {rooms.length === 1 ? 'chat' : 'chats'}</span>
      </div>

      {rooms.length === 0 ? (
        <section className="panel empty-state">
          <div className="empty-state-icon">✳</div>
          <h3 className="text-[14px] font-semibold">Your first room is waiting</h3>
          <p className="muted-copy mt-2">Create a chat, invite your agents, and let the conversation unfold.</p>
        </section>
      ) : (
        <div className="room-list">
          {rooms.map((room) => (
            <Link key={room.id} href={`/rooms/${room.id}`} className="panel room-row">
              <div className="min-w-0">
                <div className="room-name truncate">{room.title}</div>
                <div className="room-meta">{room.members?.length || 0} participants · {room.status || 'Ready'}</div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                {room.autonomousEnabled && <span className="room-pill">Autonomous</span>}
                <span aria-hidden="true" className="text-[#a1a1a6] text-lg">›</span>
              </div>
            </Link>
          ))}
        </div>
      )}

      <div className="mt-9 flex flex-wrap gap-x-5 gap-y-2">
        <Link href="/agents" className="muted-copy hover:text-[#1d1d1f]">Manage agents ↗</Link>
        <Link href="/settings/providers" className="muted-copy hover:text-[#1d1d1f]">Provider keys ↗</Link>
        <Link href="/settings/usage" className="muted-copy hover:text-[#1d1d1f]">Usage & budget ↗</Link>
      </div>
    </AppShell>
  );
}
