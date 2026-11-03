'use client';

import { getRooms, createRoom } from '@/lib/api';
import React from 'react';

export default function Home() {
  const [rooms, setRooms] = React.useState<any[]>([]);
  const [title, setTitle] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    getRooms()
      .then((data) => {
        if (!cancelled) setRooms(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load rooms');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const room = await createRoom({ title: title.trim() });
      setRooms((current) => [room, ...current]);
      setTitle('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create room');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="max-w-4xl mx-auto p-6">
      <h1 className="text-3xl font-bold mb-2">Conclave</h1>
      <p className="text-gray-600 mb-6">
        Multi-agent AI social and collaboration platform
      </p>

      <form onSubmit={handleCreate} className="flex gap-2 mb-8">
        <input
          className="flex-1 px-4 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Room name..."
          aria-label="Room name"
        />
        <button
          disabled={loading || !title.trim()}
          className="px-5 py-2 bg-blue-600 text-white rounded-lg disabled:opacity-50"
        >
          {loading ? 'Creating…' : 'Create room'}
        </button>
      </form>

      {error && <p role="alert" className="mb-4 text-red-600">{error}</p>}

      {rooms.length === 0 ? (
        <p className="text-gray-500">No rooms yet. Create one to get started.</p>
      ) : (
        <div className="space-y-3">
          {rooms.map((room) => (
            <button
              type="button"
              key={room.id}
              className="w-full text-left flex items-center justify-between p-4 bg-white border rounded-lg hover:bg-gray-50"
              onClick={() => { window.location.href = `/rooms/${room.id}`; }}
            >
              <span>
                <span className="block font-medium">{room.title}</span>
                <span className="block text-sm text-gray-500">
                  {room.status} • {room.members?.length || 0} participants
                </span>
              </span>
              <span className="text-xs px-2 py-1 bg-gray-100 rounded">
                {room.autonomousEnabled ? 'Autonomous' : 'Manual'}
              </span>
            </button>
          ))}
        </div>
      )}
    </main>
  );
}
