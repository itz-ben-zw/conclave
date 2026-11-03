import type { ProviderName } from './types';
export type { ProviderName };

export interface GenerateRequest {
  provider: ProviderName;
  model: string;
  systemPrompt: string | null;
  messages: Array<{
    role: 'system' | 'user' | 'assistant';
    content: string;
    name?: string;
  }>;
  maxTokens?: number;
  temperature?: number;
  idempotencyKey: string;
}

export interface GenerateResponse {
  content: string;
  providerRequestId: string | null;
  tokenUsage: { inputTokens?: number; outputTokens?: number; totalTokens?: number } | null;
  latencyMs: number;
}

export interface StreamChunk {
  type: 'text' | 'done' | 'error';
  content?: string;
  providerRequestId?: string;
  error?: string;
  latencyMs?: number;
}

export interface UsageEstimate {
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
}

export interface ProviderConfig {
  provider: ProviderName;
  apiKey: string;
  baseUrl?: string;
}

export interface AIProvider {
  generate(request: GenerateRequest): Promise<GenerateResponse>;
  stream(request: GenerateRequest): AsyncIterable<StreamChunk>;
  validateConfiguration(config: ProviderConfig): Promise<boolean>;
  estimateUsage(request: GenerateRequest): Promise<UsageEstimate>;
}

export interface ProviderFactory {
  create(provider: ProviderName, config: ProviderConfig): AIProvider;
  getSupportedModels(provider: ProviderName): Promise<string[]>;
}