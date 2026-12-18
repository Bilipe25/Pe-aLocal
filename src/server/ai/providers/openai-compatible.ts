import { estimateTokens } from '@/domain/ai/models';
import {
  AiProviderError,
  toProviderMessages,
  toProviderTools,
  type AiProvider,
  type AiTextRequest,
  type AiTextResult,
} from '@/server/ai/types';
import {
  readProviderText,
  readProviderToolCalls,
  readProviderUsage,
  readSseJson,
  readStreamDelta,
  StreamToolCallCollector,
  withTimeout,
} from './response';

const TIMEOUT_MS = 25_000;
const STREAM_IDLE_MS = 15_000;

/**
 * Qualquer API no formato Chat Completions da OpenAI: OpenAI, Groq, OpenRouter,
 * Gemini (endpoint compatível) ou o endpoint unificado do AI Gateway da
 * Cloudflare, que fala com vários provedores pelo mesmo formato.
 */
export class OpenAiCompatibleProvider implements AiProvider {
  readonly name = 'openai-compatible';

  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    readonly model: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async post(request: AiTextRequest, stream: boolean): Promise<Response> {
    let response: Response;
    try {
      response = await withTimeout(
        this.fetchImpl(`${this.baseUrl}/chat/completions`, {
          method: 'POST',
          signal: AbortSignal.timeout(request.timeoutMs ?? TIMEOUT_MS),
          headers: {
            authorization: `Bearer ${this.apiKey}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            model: this.model,
            messages: toProviderMessages(request),
            tools: toProviderTools(request),
            max_tokens: request.maxTokens,
            temperature: request.temperature,
            ...(stream ? { stream: true, stream_options: { include_usage: true } } : {}),
          }),
        }),
        request.timeoutMs ?? TIMEOUT_MS,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new AiProviderError(message === 'AI_TIMEOUT' ? 'TIMEOUT' : 'UNAVAILABLE', message);
    }

    if (!response.ok) {
      throw new AiProviderError(
        response.status === 429 ? 'PROVIDER_LIMIT' : 'UNAVAILABLE',
        `HTTP ${response.status}`,
      );
    }
    return response;
  }

  async *streamText(request: AiTextRequest): AsyncGenerator<string, AiTextResult> {
    const response = await this.post(request, true);
    if (!response.body) throw new AiProviderError('BAD_RESPONSE', 'Stream without body');
    let text = '';
    let usage: ReturnType<typeof readProviderUsage> = null;
    const tools = new StreamToolCallCollector();
    try {
      for await (const event of readSseJson(response.body, STREAM_IDLE_MS)) {
        const delta = readStreamDelta(event);
        if (delta) {
          text += delta;
          yield delta;
        }
        tools.add(event);
        usage = readProviderUsage(event) ?? usage;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new AiProviderError(message === 'AI_TIMEOUT' ? 'TIMEOUT' : 'UNAVAILABLE', message);
    }
    const toolCalls = tools.result();
    if (!text && toolCalls.length === 0) {
      throw new AiProviderError('BAD_RESPONSE', 'Stream without text');
    }
    const promptText = request.messages.map((message) => message.content).join('\n');
    return {
      text,
      provider: this.name,
      model: this.model,
      inputTokens: usage?.input ?? estimateTokens(promptText),
      outputTokens: usage?.output ?? estimateTokens(text),
      ...(toolCalls.length ? { toolCalls } : {}),
    };
  }

  async generateText(request: AiTextRequest): Promise<AiTextResult> {
    const response = await this.post(request, false);
    const raw: unknown = await response.json().catch(() => null);
    const text = readProviderText(raw) ?? '';
    const toolCalls = readProviderToolCalls(raw);
    if (!text && toolCalls.length === 0) {
      throw new AiProviderError('BAD_RESPONSE', 'Response without text');
    }
    const usage = readProviderUsage(raw);
    const promptText = request.messages.map((message) => message.content).join('\n');
    return {
      text,
      provider: this.name,
      model: this.model,
      inputTokens: usage?.input ?? estimateTokens(promptText),
      outputTokens: usage?.output ?? estimateTokens(text),
      ...(toolCalls.length ? { toolCalls } : {}),
    };
  }
}
