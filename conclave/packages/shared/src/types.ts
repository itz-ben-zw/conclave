export type ProviderName = 'openai' | 'gemini' | 'anthropic';
export type ParticipantType = 'human' | 'agent';
export type RoomStatus = 'idle' | 'running' | 'paused' | 'completed' | 'failed';
export type MessageSenderType = 'human' | 'agent' | 'system';
export type RunStatus = 'idle' | 'running' | 'paused' | 'completed' | 'failed';
export type MemoryKind = 'context' | 'preference' | 'fact' | 'goal' | 'project' | 'instruction';

export interface User {
  id: string;
  email: string;
  name: string | null;
  image: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface Room {
  id: string;
  ownerId: string;
  title: string;
  status: RoomStatus;
  autonomousEnabled: boolean;
  turnLimit: number;
  maxDiscussionMinutes: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface Agent {
  id: string;
  ownerId: string;
  name: string;
  provider: ProviderName;
  model: string;
  systemPrompt: string | null;
  personality: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface RoomMember {
  id: string;
  roomId: string;
  agentId: string | null;
  userId: string | null;
  role: 'owner' | 'participant' | 'observer';
  enabled: boolean;
  position: number;
  createdAt: Date;
}

export interface Message {
  id: string;
  roomId: string;
  senderType: MessageSenderType;
  senderId: string | null;
  content: string;
  providerRequestId: string | null;
  tokenUsage: any | null;
  createdAt: Date;
}

export interface AgentRun {
  id: string;
  agentId: string;
  roomId: string;
  status: RunStatus;
  usage: any | null;
  idempotencyKey: string | null;
  startedAt: Date | null;
  completedAt: Date | null;
}

export interface MemoryMetadata {
  kind: MemoryKind;
  importance: number;
  lastUsedAt: Date | null;
  updatedAt: Date;
}

export interface AgentMemory extends MemoryMetadata {
  id: string;
  agentId: string;
  content: string;
  confidence: number;
  source: string;
  expiresAt: Date | null;
  createdAt: Date;
}

export interface RoomMemory extends MemoryMetadata {
  id: string;
  roomId: string;
  content: string;
  confidence: number;
  source: string;
  expiresAt: Date | null;
  createdAt: Date;
}

export interface UserMemory extends MemoryMetadata {
  id: string;
  userId: string;
  content: string;
  confidence: number;
  source: string;
  visibility: 'private' | 'agents' | 'all';
  expiresAt: Date | null;
  createdAt: Date;
}

export interface UserMemorySettings {
  id: string;
  userId: string;
  memoriesEnabled: boolean;
  autoCaptureEnabled: boolean;
  maxPromptMemories: number;
  maxPromptCharacters: number;
  defaultRetentionDays: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface RoomSettings {
  id: string;
  roomId: string;
  autonomousEnabled: boolean;
  maxConsecutiveAgentTurns: number;
  maxDiscussionDurationMinutes: number;
  maxResponseTokens: number;
  maxActiveAgents: number;
  humanStopEnabled: boolean;
}

export interface ProviderCredential {
  id: string;
  userId: string;
  provider: ProviderName;
  encryptedSecret: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface MemoryPermission {
  id: string;
  agentId: string;
  userId: string;
  canRead: boolean;
  canWrite: boolean;
  createdAt: Date;
}
