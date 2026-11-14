import type {
  AIProvider,
  GenerateRequest,
  GenerateResponse,
  ProviderConfig,
  StreamChunk,
  UsageEstimate,
} from '../contracts';

type AnthropicMessage = {
  id?: string;
  content?: Array<{ type?: string; text?: string }>;
  usage?: { input_tokens?: number; output_tokens?: number };
  error?: { message?: string };
};

function readEvent(block: string): { event: string; data: string } {
  let event = '';
  const data: string[] = [];

  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
  }

  return { event, data: data.join('\n') };
}

function extractText(message: AnthropicMessage): string {
  return (message.content ?? [])
    .filter((part) => part.type === 'text' || typeof part.text === 'string')
    .map((part) => part.text ?? '')
    .join('');
}

export class AnthropicProvider implements AIProvider {
  readonly provider = 'anthropic' as const;
  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(config: ProviderConfig) {
    if (!config.apiKey) throw new Error('AnthropicProvider requires an API key');
    this.apiKey = config.apiKey;
    this.baseUrl = (config.baseUrl ?? 'https://api.anthropic.com/v1').replace(/\/$/, '');
  }

  private buildRequest(request: GenerateRequest, stream = false) {
    return {
      model: request.model,
      max_tokens: request.maxTokens ?? 500,
      temperature: request.temperature ?? 0.7,
      system: request.systemPrompt ?? undefined,
      messages: request.messages
        .filter((message) => message.role !== 'system')
        .map((message) => ({
          role: message.role === 'assistant' ? 'assistant' : 'user',
          content: message.content,
        })),
      stream: stream || undefined,
    };
  }

  private headers() {
    return {
      'Content-Type': 'application/json',
      'x-api-key': this.apiKey,
      'anthropic-version': '2023-06-01',
    };
  }

  async generate(request: GenerateRequest): Promise<GenerateResponse> {
    const startedAt = Date.now();
    const response = await fetch(this.baseUrl + '/messages', {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(this.buildRequest(request)),
    });

    const payload = await response.json().catch(() => ({})) as AnthropicMessage;
    if (!response.ok) {
      throw new Error(
        'Anthropic API error (' + response.status + '): ' +
        (payload.error?.message ?? response.statusText)
      );
    }

    const usage = payload.usage;
    return {
      content: extractText(payload),
      providerRequestId: payload.id ?? response.headers.get('request-id'),
      tokenUsage: usage ? {
        inputTokens: usage.input_tokens ?? undefined,
        outputTokens: usage.output_tokens ?? undefined,
        totalTokens: usage.input_tokens !== undefined && usage.output_tokens !== undefined
          ? usage.input_tokens + usage.output_tokens
          : undefined,
      } : null,
      latencyMs: Date.now() - startedAt,
    };
  }

  async *stream(request: GenerateRequest): AsyncIterable<StreamChunk> {
    const startedAt = Date.now();
    let accumulated = '';
    let requestId: string | undefined;

    try {
      const response = await fetch(this.baseUrl + '/messages', {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(this.buildRequest(request, true)),
      });

      if (!response.ok) {
        const body = await response.text();
        yield { type: 'error', error: 'Anthropic API error (' + response.status + '): ' + body };
        return;
      }
      if (!response.body) {
        yield { type: 'error', error: 'Anthropic API returned an empty stream' };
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
          const parsed = readEvent(block);
          if (!parsed.data) continue;
          const payload = JSON.parse(parsed.data) as AnthropicMessage;

          if (parsed.event === 'message_start') {
            requestId = (payload as any).message?.id ?? payload.id;
          } else if (parsed.event === 'content_block_delta') {
            const delta = (payload as any).delta;
            if (delta?.type === 'text_delta' && typeof delta.text === 'string') {
              accumulated += delta.text;
              yield { type: 'text', content: delta.text };
            }
          } else if (parsed.event === 'error') {
            yield {
              type: 'error',
              error: payload.error?.message ?? 'Anthropic stream returned an error',
            };
            return;
          }
        }

        if (result.done) break;
      }

      yield {
        type: 'done',
        providerRequestId: requestId,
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
      const response = await fetch(baseUrl + '/models?limit=1', {
        headers: {
          'x-api-key': config.apiKey,
          'anthropic-version': '2023-06-01',
        },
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
