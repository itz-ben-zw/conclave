import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnthropicProvider } from './anthropic';

describe('AnthropicProvider', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends a Messages API request and normalizes content and usage', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: new Headers({ 'request-id': 'req_anthropic_test' }),
      json: async () => ({
        id: 'msg_anthropic_test',
        content: [{ type: 'text', text: 'Claude response' }],
        usage: { input_tokens: 15, output_tokens: 9 },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const provider = new AnthropicProvider({ provider: 'anthropic', apiKey: 'test-key' });
    const result = await provider.generate({
      provider: 'anthropic',
      model: 'claude-sonnet-4-5',
      systemPrompt: 'Be concise',
      idempotencyKey: 'test-turn-1',
      messages: [{ role: 'user', content: 'Hello' }],
      maxTokens: 200,
    });

    expect(result.content).toBe('Claude response');
    expect(result.providerRequestId).toBe('msg_anthropic_test');
    expect(result.tokenUsage).toEqual({
      inputTokens: 15,
      outputTokens: 9,
      totalTokens: 24,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.anthropic.com/v1/messages',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'x-api-key': 'test-key',
          'anthropic-version': '2023-06-01',
        }),
      })
    );
  });

  it('preserves partial usage without inventing missing output tokens', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: new Headers({ 'request-id': 'req_partial_usage' }),
      json: async () => ({
        id: 'msg_partial_usage',
        content: [{ type: 'text', text: 'Partial usage' }],
        usage: { input_tokens: 15 },
      }),
    }));

    const provider = new AnthropicProvider({ provider: 'anthropic', apiKey: 'test-key' });
    const result = await provider.generate({
      provider: 'anthropic',
      model: 'claude-sonnet-4-5',
      systemPrompt: null,
      idempotencyKey: 'test-partial-usage',
      messages: [{ role: 'user', content: 'Hello' }],
    });

    expect(result.tokenUsage).toEqual({
      inputTokens: 15,
      outputTokens: undefined,
      totalTokens: undefined,
    });
  });

  it('surfaces provider HTTP errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      json: async () => ({ error: { message: 'Invalid API key' } }),
    }));

    const provider = new AnthropicProvider({ provider: 'anthropic', apiKey: 'bad-key' });
    await expect(provider.generate({
      provider: 'anthropic',
      model: 'claude-sonnet-4-5',
      systemPrompt: null,
      idempotencyKey: 'test-turn-2',
      messages: [{ role: 'user', content: 'Hello' }],
    })).rejects.toThrow('Invalid API key');
  });
});
