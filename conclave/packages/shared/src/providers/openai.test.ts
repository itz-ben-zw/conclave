import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { GenerateRequest, ProviderConfig, StreamChunk } from '../contracts';
import { OpenAIProvider, OpenAIProviderFactory } from './openai';

const { mockCreate, mockModelsList } = vi.hoisted(() => ({
  mockCreate: vi.fn(),
  mockModelsList: vi.fn(),
}));

vi.mock('openai', () => {
  return {
    default: class OpenAI {
      responses = { create: mockCreate };
      models = { list: mockModelsList };
      constructor(_config: { apiKey?: string; baseURL?: string }) {}
    },
  };
});

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const baseConfig: ProviderConfig = {
  provider: 'openai',
  apiKey: 'sk-test-1234567890abcdef',
};

const baseRequest: GenerateRequest = {
  provider: 'openai',
  model: 'gpt-4o',
  systemPrompt: 'You are a helpful assistant.',
  messages: [
    { role: 'user', content: 'Hello, can you hear me?' },
  ],
  maxTokens: 100,
  temperature: 0.7,
  idempotencyKey: 'test-idempotency-key-001',
};

describe('OpenAIProvider', () => {
  describe('generate()', () => {
    it('returns content, providerRequestId, tokenUsage and latencyMs on success', async () => {
      mockCreate.mockResolvedValue({
        id: 'resp_abc123',
        output_text: 'Yes, I hear you loud and clear!',
        usage: {
          input_tokens: 25,
          output_tokens: 12,
          total_tokens: 37,
        },
      });

      const provider = new OpenAIProvider(baseConfig);
      const result = await provider.generate(baseRequest);

      expect(mockCreate).toHaveBeenCalledTimes(1);
      expect(mockCreate.mock.calls[0][0]).toMatchObject({
        model: 'gpt-4o',
        instructions: 'You are a helpful assistant.',
        max_output_tokens: 100,
        temperature: 0.7,
      });
      expect(result.content).toBe('Yes, I hear you loud and clear!');
      expect(result.providerRequestId).toBe('resp_abc123');
      expect(result.tokenUsage).toEqual({
        inputTokens: 25,
        outputTokens: 12,
        totalTokens: 37,
      });
      expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    });

    it('passes system instructions via the instructions parameter', async () => {
      mockCreate.mockResolvedValue({
        id: 'resp_xyz',
        output_text: 'OK',
        usage: { input_tokens: 10, output_tokens: 2, total_tokens: 12 },
      });

      const provider = new OpenAIProvider(baseConfig);
      await provider.generate(baseRequest);

      const callArgs = mockCreate.mock.calls[0][0];
      expect(callArgs.instructions).toBe('You are a helpful assistant.');
      const systemInInput = callArgs.input.some(
        (m: { role: string }) => m.role === 'system'
      );
      expect(systemInInput).toBe(false);
    });

    it('preserves partial usage without inventing zero token counts', async () => {
      mockCreate.mockResolvedValue({
        id: 'resp_partial_usage',
        output_text: 'Partial usage response.',
        usage: { input_tokens: 25 },
      });

      const provider = new OpenAIProvider(baseConfig);
      const result = await provider.generate(baseRequest);

      expect(result.tokenUsage).toEqual({
        inputTokens: 25,
        outputTokens: undefined,
        totalTokens: undefined,
      });
    });

    it('handles missing usage gracefully', async () => {
      mockCreate.mockResolvedValue({
        id: 'resp_no_usage',
        output_text: 'Response without usage.',
        usage: undefined,
      });

      const provider = new OpenAIProvider(baseConfig);
      const result = await provider.generate(baseRequest);

      expect(result.tokenUsage).toBeNull();
      expect(result.content).toBe('Response without usage.');
    });
  });

  describe('stream()', () => {
    it('yields text chunks and a done event', async () => {
      const events = [
        { type: 'response.created', response_id: 'resp_stream_1' },
        { type: 'response.output_text.delta', delta: 'Hello' },
        { type: 'response.output_text.delta', delta: ' world' },
        { type: 'response.completed', response_id: 'resp_stream_1' },
      ];

      async function* asyncEvents() {
        for (const e of events) yield e;
      }

      mockCreate.mockResolvedValue(asyncEvents());

      const provider = new OpenAIProvider(baseConfig);
      const chunks: StreamChunk[] = [];
      for await (const chunk of provider.stream(baseRequest)) {
        chunks.push(chunk);
      }

      expect(chunks.some((c) => c.type === 'text' && c.content === 'Hello')).toBe(true);
      expect(chunks.some((c) => c.type === 'text' && c.content === ' world')).toBe(true);
      const done = chunks.find((c) => c.type === 'done');
      expect(done).toBeDefined();
      expect(done?.providerRequestId).toBe('resp_stream_1');
      expect(done?.content).toBe('Hello world');
    });

    it('yields an error event when the stream fails', async () => {
      const streamError = new Error('Stream interrupted') as any;
      streamError.status = 502;
      mockCreate.mockRejectedValue(streamError);

      const provider = new OpenAIProvider(baseConfig);
      const chunks: StreamChunk[] = [];
      for await (const chunk of provider.stream(baseRequest)) {
        chunks.push(chunk);
      }

      const errorChunk = chunks.find((c) => c.type === 'error');
      expect(errorChunk).toBeDefined();
      expect(errorChunk?.error).toContain('OpenAI API error (502)');
    });
  });

  describe('validateConfiguration()', () => {
    it('returns true when models.list succeeds', async () => {
      mockModelsList.mockResolvedValue({ data: [] });
      const provider = new OpenAIProvider(baseConfig);
      expect(await provider.validateConfiguration(baseConfig)).toBe(true);
    });

    it('returns false when models.list fails', async () => {
      mockModelsList.mockRejectedValue(new Error('Unauthorized'));
      const provider = new OpenAIProvider(baseConfig);
      expect(await provider.validateConfiguration(baseConfig)).toBe(false);
    });
  });

  describe('estimateUsage()', () => {
    it('returns estimated input and output tokens', async () => {
      const provider = new OpenAIProvider(baseConfig);
      const estimate = await provider.estimateUsage(baseRequest);

      expect(estimate.estimatedInputTokens).toBeGreaterThan(0);
      expect(estimate.estimatedOutputTokens).toBe(100);
      expect(typeof estimate.estimatedInputTokens).toBe('number');
    });
  });

  describe('OpenAIProviderFactory', () => {
    it('creates an OpenAIProvider instance', () => {
      const factory = new OpenAIProviderFactory();
      const provider = factory.create(baseConfig);
      expect(provider).toBeInstanceOf(OpenAIProvider);
      expect((provider as OpenAIProvider).provider).toBe('openai');
    });

    it('returns a default model catalogue', async () => {
      const factory = new OpenAIProviderFactory();
      const models = await factory.getSupportedModels('openai');
      expect(models).toContain('gpt-4o');
      expect(models.length).toBeGreaterThan(0);
    });
  });

  describe('GenerateRequest idempotency key', () => {
    it('is present on the request object and passed through', async () => {
      mockCreate.mockResolvedValue({
        id: 'resp_idem',
        output_text: 'idem',
        usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
      });
      const provider = new OpenAIProvider(baseConfig);
      await provider.generate(baseRequest);
      expect(mockCreate.mock.calls[0][1]).toMatchObject({
        idempotencyKey: 'test-idempotency-key-001',
      });
    });
  });
});