'use client';

import { getRooms, createRoom, signOut } from '@/lib/api';
import React from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

export default function Home() {
  const router = useRouter();
  const [rooms, setRooms] = React.useState<any[]>([]);
  const [title, setTitle] = React.useState('');
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    loadRooms();
  }, []);

  async function loadRooms() {
    try {
      const data = await getRooms();
      setRooms(data);
    } catch (err) {
      if (err instanceof Error && err.message === 'Not authenticated') {
        router.replace('/login');
        return;
      }
      console.error(err);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setLoading(true);
    try {
      const room = await createRoom({ title });
      setRooms([room, ...rooms]);
      setTitle('');
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-4xl mx-auto p-6">
      <div className="mb-2 flex items-center justify-between">
        <h1 className="text-3xl font-bold">Conclave</h1>
        <button
          onClick={async () => { await signOut(); router.replace('/login'); }}
          className="rounded-lg border px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"
        >
          Sign out
        </button>
      </div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-gray-600">Multi-agent AI social and collaboration platform</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Link href="/agents" className="rounded-lg border px-3 py-2 text-sm font-medium hover:bg-gray-50">Manage agents</Link>
          <Link href="/memory" className="rounded-lg border px-3 py-2 text-sm font-medium hover:bg-gray-50">Memory</Link>
          <Link href="/settings/providers" className="rounded-lg border px-3 py-2 text-sm font-medium hover:bg-gray-50">Provider keys</Link>
          <Link href="/settings/usage" className="rounded-lg border px-3 py-2 text-sm font-medium hover:bg-gray-50">Usage &amp; budget</Link>
        </div>
      </div>

      <form onSubmit={handleCreate} className="flex gap-2 mb-8">
        <input
          className="flex-1 px-4 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Room name..."
        />
        <button
          disabled={loading}
          className="px-5 py-2 bg-blue-600 text-white rounded-lg disabled:opacity-50"
        >
          Create room
        </button>
      </form>

      {rooms.length === 0 ? (
        <p className="text-gray-500">No rooms yet. Create one to get started.</p>
      ) : (
        <div className="space-y-3">
          {rooms.map((room) => (
            <div
              key={room.id}
              className="flex items-center justify-between p-4 bg-white border rounded-lg hover:bg-gray-50 cursor-pointer"
              onClick={() => {
                // navigate to room
                window.location.href = `/rooms/${room.id}`;
              }}
            >
              <div>
                <div className="font-medium">{room.title}</div>
                <div className="text-sm text-gray-500">
                  {room.status} • {room.members?.length || 0} participants
                </div>
              </div>
              <span className="text-xs px-2 py-1 bg-gray-100 rounded">
                {room.autonomousEnabled ? 'Autonomous' : 'Manual'}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}