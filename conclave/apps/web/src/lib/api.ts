const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

export async function apiRequest(path: string, init?: RequestInit) {
  const res = await fetch(`${API_BASE}/api/v1${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    credentials: 'include',
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `API error ${res.status}`);
  }

  return res.json();
}

export async function getRooms() {
  return apiRequest('/rooms');
}

export async function createRoom(data: {
  title: string;
  autonomousEnabled?: boolean;
  turnLimit?: number;
  maxDiscussionMinutes?: number;
  maxResponseTokens?: number;
}) {
  return apiRequest('/rooms', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function getRoom(id: string) {
  return apiRequest(`/rooms/${id}`);
}

export async function sendMessage(roomId: string, content: string) {
  return apiRequest(`/rooms/${roomId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ content }),
  });
}

export async function startRoom(roomId: string) {
  return apiRequest(`/rooms/${roomId}/start`, { method: 'POST' });
}

export async function pauseRoom(roomId: string) {
  return apiRequest(`/rooms/${roomId}/pause`, { method: 'POST' });
}

export async function resumeRoom(roomId: string) {
  return apiRequest(`/rooms/${roomId}/resume`, { method: 'POST' });
}

export async function stopRoom(roomId: string) {
  return apiRequest(`/rooms/${roomId}/stop`, { method: 'POST' });
}

export async function getRoomStatus(roomId: string) {
  return apiRequest(`/rooms/${roomId}/status`);
}

export function sseEventStream(roomId: string, onEvent: (data: any) => void) {
  const es = new EventSource(
    `${API_BASE}/api/v1/rooms/${roomId}/events`,
    { withCredentials: true }
  );

  es.onmessage = (event) => {
    try {
      onEvent(JSON.parse(event.data));
    } catch {
      // Ignore malformed server events.
    }
  };

  return es;
}
