import { estimateTokens } from '@/domain/ai/models';
import {
  AiProviderError,
  type AiProvider,
  type AiTextRequest,
  type AiTextResult,
} from '@/server/ai/types';
import { readProviderText, readProviderUsage, withTimeout } from './response';

const TIMEOUT_MS = 25_000;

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

  async generateText(request: AiTextRequest): Promise<AiTextResult> {
    let response: Response;
    try {
      response = await withTimeout(
        this.fetchImpl(`${this.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${this.apiKey}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            model: this.model,
            messages: request.messages,
            max_tokens: request.maxTokens,
            temperature: request.temperature,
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
    const raw: unknown = await response.json().catch(() => null);
    const text = readProviderText(raw);
    if (!text) throw new AiProviderError('BAD_RESPONSE', 'Response without text');
    const usage = readProviderUsage(raw);
    const promptText = request.messages.map((message) => message.content).join('\n');
    return {
      text,
      provider: this.name,
      model: this.model,
      inputTokens: usage?.input ?? estimateTokens(promptText),
      outputTokens: usage?.output ?? estimateTokens(text),
    };
  }
}
