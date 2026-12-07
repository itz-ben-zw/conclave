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
    let message = text || `API error ${res.status}`;
    try {
      const payload = JSON.parse(text);
      if (typeof payload.error === 'string') message = payload.error;
    } catch {
      // Keep the raw response text when it is not JSON.
    }
    throw new Error(message);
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

export async function getSession() {
  return apiRequest('/auth/session');
}

export async function signIn(email: string, password: string) {
  return apiRequest('/auth/sign-in', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export async function registerAccount(email: string, password: string, name?: string) {
  return apiRequest('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email, password, name }),
  });
}

export async function signOut() {
  return apiRequest('/auth/sign-out', { method: 'POST' });
}

export type ProviderName = 'openai' | 'gemini' | 'anthropic';

export type ProviderCredentialMetadata = {
  provider: ProviderName;
  createdAt: string;
  updatedAt: string;
};

export async function getProviderCredentials(): Promise<{ credentials: ProviderCredentialMetadata[] }> {
  return apiRequest('/credentials');
}

export async function saveProviderCredential(
  provider: ProviderName,
  apiKey: string
): Promise<{ credential: ProviderCredentialMetadata }> {
  return apiRequest(`/credentials/${provider}`, {
    method: 'PUT',
    body: JSON.stringify({ apiKey }),
  });
}

export async function deleteProviderCredential(
  provider: ProviderName
): Promise<{ ok: boolean; deleted: boolean }> {
  return apiRequest(`/credentials/${provider}`, { method: 'DELETE' });
}

export type UsageBudget = {
  configured: boolean;
  periodStart: string;
  monthlyLimitMicroUsd: string | null;
  spentMicroUsd: string;
  reservedMicroUsd: string;
  committedMicroUsd: string;
  remainingMicroUsd?: string;
};

export type UsageLedgerEntry = {
  id: string;
  eventType: string;
  provider: string;
  model: string;
  roomId: string;
  agentId: string;
  attempt: number;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  estimatedCostMicroUsd: string;
  reservedMicroUsd: string;
  actualCostMicroUsd: string | null;
  usageStatus: string;
  pricingCatalogVersion: string | null;
  createdAt: string;
};

export type UsageSummary = {
  periodStart: string;
  configured: boolean;
  monthlyLimitMicroUsd: string | null;
  spentMicroUsd: string;
  reservedMicroUsd: string;
  committedMicroUsd: string;
  recentEntries: UsageLedgerEntry[];
};

export async function getUsageBudget(): Promise<UsageBudget> {
  return apiRequest('/usage/budget');
}

export async function setUsageBudget(monthlyLimitMicroUsd: string): Promise<{
  configured: boolean;
  monthlyLimitMicroUsd: string;
  updatedAt: string;
}> {
  return apiRequest('/usage/budget', {
    method: 'PUT',
    body: JSON.stringify({ monthlyLimitMicroUsd }),
  });
}

export async function getUsageSummary(): Promise<UsageSummary> {
  return apiRequest('/usage/summary');
}

export async function getAgents() {
  return apiRequest('/agents');
}

export async function createAgent(data: {
  name: string;
  provider: 'openai' | 'gemini' | 'anthropic';
  model: string;
  systemPrompt?: string;
  personality?: string;
}) {
  return apiRequest('/agents', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function getRoomAgents(roomId: string) {
  return apiRequest(`/rooms/${roomId}/agents`);
}

export async function addAgentToRoom(roomId: string, agentId: string, position = 0) {
  return apiRequest(`/rooms/${roomId}/agents`, {
    method: 'POST',
    body: JSON.stringify({ agentId, position, enabled: true }),
  });
}

export async function removeAgentFromRoom(roomId: string, agentId: string) {
  return apiRequest(`/rooms/${roomId}/agents/${agentId}`, {
    method: 'DELETE',
  });
}

export type UserMemorySettings = {
  memoriesEnabled: boolean;
  autoCaptureEnabled: false;
  maxPromptMemories: number;
  maxPromptCharacters: number;
  defaultRetentionDays: number | null;
  updatedAt: string;
};

export type MemoryPermission = {
  id: string;
  agentId: string;
  userId: string;
  canRead: boolean;
  canWrite: false;
  createdAt: string;
  agent?: {
    id: string;
    name: string;
    provider: string;
    model: string;
    ownerId: string;
  };
};

export async function getUserMemorySettings(): Promise<UserMemorySettings> {
  return apiRequest('/users/me/memory-settings');
}

export async function updateUserMemorySettings(data: {
  memoriesEnabled?: boolean;
  maxPromptMemories?: number;
  maxPromptCharacters?: number;
  defaultRetentionDays?: number | null;
}): Promise<UserMemorySettings> {
  return apiRequest('/users/me/memory-settings', {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

export async function getMemoryPermissions(): Promise<MemoryPermission[]> {
  return apiRequest('/users/me/memory-permissions');
}

export async function setMemoryPermission(agentId: string, canRead: boolean): Promise<MemoryPermission> {
  return apiRequest(`/users/me/memory-permissions/${encodeURIComponent(agentId)}`, {
    method: 'PUT',
    body: JSON.stringify({ canRead, canWrite: false }),
  });
}

export async function deleteMemoryPermission(agentId: string): Promise<{ ok: boolean }> {
  return apiRequest(`/users/me/memory-permissions/${encodeURIComponent(agentId)}`, {
    method: 'DELETE',
  });
}

export async function getUserMemories() {
  return apiRequest('/users/me/memories');
}

export async function createUserMemory(data: {
  content: string;
  kind?: 'context' | 'preference' | 'fact' | 'goal' | 'project' | 'instruction';
  importance?: number;
  visibility: 'private' | 'agents' | 'all';
  confidence?: number;
  source?: string;
  expiresAt?: string;
}) {
  return apiRequest('/users/me/memories', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteUserMemory(memoryId: string) {
  return apiRequest(`/users/me/memories/${memoryId}`, { method: 'DELETE' });
}

export async function getRoomMemories(roomId: string) {
  return apiRequest(`/rooms/${roomId}/memories`);
}

export async function createRoomMemory(roomId: string, data: {
  content: string;
  confidence?: number;
  source?: string;
  expiresAt?: string;
}) {
  return apiRequest(`/rooms/${roomId}/memories`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteRoomMemory(roomId: string, memoryId: string) {
  return apiRequest(`/rooms/${roomId}/memories/${memoryId}`, { method: 'DELETE' });
}

export async function getAgentMemories(agentId: string) {
  return apiRequest(`/agents/${agentId}/memories`);
}

export async function createAgentMemory(agentId: string, data: {
  content: string;
  confidence?: number;
  source?: string;
  expiresAt?: string;
}) {
  return apiRequest(`/agents/${agentId}/memories`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteAgentMemory(agentId: string, memoryId: string) {
  return apiRequest(`/agents/${agentId}/memories/${memoryId}`, { method: 'DELETE' });
}
