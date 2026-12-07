import { afterEach, describe, expect, it, vi } from 'vitest';
import { GeminiProvider } from './gemini';

describe('GeminiProvider', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends a generateContent request and normalizes text and usage', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'Gemini response' }] } }],
        usageMetadata: {
          promptTokenCount: 12,
          candidatesTokenCount: 7,
          totalTokenCount: 19,
        },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const provider = new GeminiProvider({ provider: 'gemini', apiKey: 'test-key' });
    const result = await provider.generate({
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      systemPrompt: 'Be concise',
      idempotencyKey: 'test-turn-1',
      messages: [{ role: 'user', content: 'Hello' }],
    });

    expect(result.content).toBe('Gemini response');
    expect(result.tokenUsage).toEqual({
      inputTokens: 12,
      outputTokens: 7,
      totalTokens: 19,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/models/gemini-2.5-flash:generateContent'),
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'x-goog-api-key': 'test-key' }),
      })
    );
  });

  it('preserves partial usage without treating missing counts as zero', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'Partial usage' }] } }],
        usageMetadata: { promptTokenCount: 12 },
      }),
    }));

    const provider = new GeminiProvider({ provider: 'gemini', apiKey: 'test-key' });
    const result = await provider.generate({
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      systemPrompt: null,
      idempotencyKey: 'test-partial-usage',
      messages: [{ role: 'user', content: 'Hello' }],
    });

    expect(result.tokenUsage).toEqual({
      inputTokens: 12,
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

    const provider = new GeminiProvider({ provider: 'gemini', apiKey: 'bad-key' });
    await expect(provider.generate({
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      systemPrompt: null,
      idempotencyKey: 'test-turn-2',
      messages: [{ role: 'user', content: 'Hello' }],
    })).rejects.toThrow('Invalid API key');
  });
});
