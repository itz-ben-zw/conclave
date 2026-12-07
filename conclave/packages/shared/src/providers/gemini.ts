import type {
  AIProvider,
  GenerateRequest,
  GenerateResponse,
  ProviderConfig,
  StreamChunk,
  UsageEstimate,
} from '../contracts';

type GeminiPayload = {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
  error?: { message?: string };
};

function extractText(payload: GeminiPayload): string {
  return (payload.candidates?.[0]?.content?.parts ?? [])
    .map((part) => part.text ?? '')
    .join('');
}

function readSseData(block: string): string | null {
  const lines = block.split(/\r?\n/);
  const data = lines
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trimStart())
    .join('\n');
  return data || null;
}

export class GeminiProvider implements AIProvider {
  readonly provider = 'gemini' as const;
  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(config: ProviderConfig) {
    if (!config.apiKey) throw new Error('GeminiProvider requires an API key');
    this.apiKey = config.apiKey;
    this.baseUrl = (config.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta')
      .replace(/\/$/, '');
  }

  private buildRequest(request: GenerateRequest) {
    const contents = request.messages
      .filter((message) => message.role !== 'system')
      .map((message) => ({
        role: message.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: message.content }],
      }));

    return {
      contents,
      systemInstruction: request.systemPrompt
        ? { parts: [{ text: request.systemPrompt }] }
        : undefined,
      generationConfig: {
        maxOutputTokens: request.maxTokens ?? 500,
        temperature: request.temperature ?? 0.7,
      },
    };
  }

  private endpoint(model: string, streaming = false): string {
    const normalizedModel = model.startsWith('models/') ? model.slice(7) : model;
    return this.baseUrl + '/models/' + encodeURIComponent(normalizedModel) +
      (streaming ? ':streamGenerateContent?alt=sse' : ':generateContent');
  }

  async generate(request: GenerateRequest): Promise<GenerateResponse> {
    const startedAt = Date.now();
    const response = await fetch(this.endpoint(request.model), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': this.apiKey,
      },
      body: JSON.stringify(this.buildRequest(request)),
    });

    const payload = await response.json().catch(() => ({})) as GeminiPayload;
    if (!response.ok) {
      throw new Error(
        'Gemini API error (' + response.status + '): ' +
        (payload.error?.message ?? response.statusText)
      );
    }

    const usage = payload.usageMetadata;
    return {
      content: extractText(payload),
      providerRequestId: null,
      tokenUsage: usage ? {
        inputTokens: usage.promptTokenCount ?? undefined,
        outputTokens: usage.candidatesTokenCount ?? undefined,
        totalTokens: usage.totalTokenCount ?? undefined,
      } : null,
      latencyMs: Date.now() - startedAt,
    };
  }

  async *stream(request: GenerateRequest): AsyncIterable<StreamChunk> {
    const startedAt = Date.now();
    let accumulated = '';

    try {
      const response = await fetch(this.endpoint(request.model, true), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': this.apiKey,
        },
        body: JSON.stringify(this.buildRequest(request)),
      });

      if (!response.ok) {
        const body = await response.text();
        yield { type: 'error', error: 'Gemini API error (' + response.status + '): ' + body };
        return;
      }
      if (!response.body) {
        yield { type: 'error', error: 'Gemini API returned an empty stream' };
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let pending = '';

      while (true) {
        const result = await reader.read();
        pending += decoder.decode(result.value, { stream: !result.done });
        const blocks = pending.split(/\r?\n\r?\n/);
        pending = blocks.pop() ?? '';

        for (const block of blocks) {
          const data = readSseData(block);
          if (!data || data === '[DONE]') continue;
          const payload = JSON.parse(data) as GeminiPayload;
          const text = extractText(payload);
          if (text) {
            accumulated += text;
            yield { type: 'text', content: text };
          }
        }

        if (result.done) break;
      }

      yield {
        type: 'done',
        content: accumulated,
        latencyMs: Date.now() - startedAt,
      };
    } catch (error) {
      yield {
        type: 'error',
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async validateConfiguration(config: ProviderConfig): Promise<boolean> {
    const baseUrl = (config.baseUrl ?? this.baseUrl).replace(/\/$/, '');
    try {
      const response = await fetch(baseUrl + '/models?pageSize=1', {
        headers: { 'x-goog-api-key': config.apiKey },
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  async estimateUsage(request: GenerateRequest): Promise<UsageEstimate> {
    const input = request.messages.map((message) => message.content).join('\n') +
      (request.systemPrompt ?? '');
    return {
      estimatedInputTokens: Math.ceil(input.length / 4),
      estimatedOutputTokens: request.maxTokens ?? 500,
    };
  }
}
