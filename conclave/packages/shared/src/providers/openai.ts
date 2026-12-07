import OpenAI from 'openai';
import type {
  AIProvider,
  GenerateRequest,
  GenerateResponse,
  StreamChunk,
  UsageEstimate,
  ProviderConfig,
  ProviderName,
} from '../contracts';

const DEFAULT_MAX_OUTPUT_TOKENS = 500;
const DEFAULT_TEMPERATURE = 0.7;

export class OpenAIProvider implements AIProvider {
  readonly provider: ProviderName = 'openai';
  private readonly client: OpenAI;

  constructor(config: ProviderConfig) {
    if (!config.apiKey) {
      throw new Error('OpenAIProvider requires an API key');
    }
    this.client = new OpenAI({
      apiKey: config.apiKey,
      baseURL: config.baseUrl,
    });
  }

  async generate(request: GenerateRequest): Promise<GenerateResponse> {
    const startTime = Date.now();
    try {
      const response = await this.client.responses.create({
        model: request.model,
        input: this.normalizeInput(request.messages),
        instructions: request.systemPrompt || undefined,
        max_output_tokens: request.maxTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
        temperature: request.temperature ?? DEFAULT_TEMPERATURE,
      }, {
        idempotencyKey: request.idempotencyKey,
      });
      const latencyMs = Date.now() - startTime;
      const content = response.output_text ?? '';
      const usage = response.usage
        ? {
            inputTokens: response.usage.input_tokens ?? undefined,
            outputTokens: response.usage.output_tokens ?? undefined,
            totalTokens: response.usage.total_tokens ?? undefined,
          }
        : null;
      return {
        content,
        providerRequestId: response.id ?? null,
        tokenUsage: usage,
        latencyMs,
      };
    } catch (err) {
      throw this.normalizeError(err);
    }
  }

  async *stream(request: GenerateRequest): AsyncIterable<StreamChunk> {
    const startTime = Date.now();
    let providerRequestId: string | null = null;
    let accumulated = '';
    try {
      const stream = await this.client.responses.create({
        model: request.model,
        input: this.normalizeInput(request.messages),
        instructions: request.systemPrompt || undefined,
        max_output_tokens: request.maxTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
        temperature: request.temperature ?? DEFAULT_TEMPERATURE,
        stream: true,
      }, {
        idempotencyKey: request.idempotencyKey,
      });
      for await (const chunk of stream) {
        const event = chunk as unknown as Record<string, unknown>;
        if (!providerRequestId && typeof event.response_id === 'string') {
          providerRequestId = event.response_id;
        }
        if (event.type === 'response.output_text.delta' && typeof event.delta === 'string') {
          accumulated += event.delta;
          yield { type: 'text', content: event.delta };
        }
        if (event.type === 'response.completed') {
          providerRequestId = providerRequestId ?? ((event.response_id as string | null) ?? null);
          break;
        }
      }
      const latencyMs = Date.now() - startTime;
      yield {
        type: 'done',
        providerRequestId: providerRequestId ?? undefined,
        content: accumulated || undefined,
        latencyMs,
      };
    } catch (err) {
      yield { type: 'error', error: this.normalizeError(err).message };
    }
  }

  async validateConfiguration(config: ProviderConfig): Promise<boolean> {
    try {
      await this.client.models.list();
      return true;
    } catch {
      return false;
    }
  }

  async estimateUsage(request: GenerateRequest): Promise<UsageEstimate> {
    const inputText = request.messages.map((m: { content: string }) => m.content).join('\n');
    const systemText = request.systemPrompt ?? '';
    const totalInputChars = inputText.length + systemText.length;
    const estimatedInputTokens = Math.ceil(totalInputChars / 4);
    const estimatedOutputTokens = request.maxTokens ?? DEFAULT_MAX_OUTPUT_TOKENS;
    return {
      estimatedInputTokens,
      estimatedOutputTokens,
    };
  }

  private normalizeInput(
    messages: GenerateRequest['messages']
  ): Array<{ role: 'user' | 'assistant' | 'system'; content: string }> {
    return messages.map((m: { role: string; content: string }) => ({
      role: m.role as 'user' | 'assistant' | 'system',
      content: m.content,
    }));
  }

  private normalizeError(err: unknown): Error {
    const sdkErr = err as { status?: number; code?: string; message?: string; type?: string };
    if (sdkErr.status !== undefined || sdkErr.code) {
      const status = sdkErr.status ?? 0;
      const code = sdkErr.code ? ` [${sdkErr.code}]` : '';
      const type = sdkErr.type ? ` (${sdkErr.type})` : '';
      return new Error(
        `OpenAI API error (${status})${type}${code}: ${sdkErr.message ?? String(err)}`
      );
    }
    if (err instanceof Error) {
      return err;
    }
    return new Error(String(err));
  }
}

/**
 * Registry of provider adapters. The orchestration engine uses this to
 * instantiate the correct provider based on the agent's configuration.
 */
export class OpenAIProviderFactory {
  create(config: ProviderConfig): AIProvider {
    return new OpenAIProvider(config);
  }

  async getSupportedModels(_provider: ProviderName): Promise<string[]> {
    return [
      'gpt-5',
      'gpt-5-mini',
      'gpt-5-nano',
      'gpt-4o',
      'gpt-4o-mini',
      'gpt-4-turbo',
      'gpt-3.5-turbo',
    ];
  }
}