import { estimateTokens } from '@/domain/ai/models';
import {
  AiProviderError,
  type AiProvider,
  type AiTextRequest,
  type AiTextResult,
} from '@/server/ai/types';
import { readProviderText, readProviderUsage, withTimeout } from './response';

const TIMEOUT_MS = 20_000;

/**
 * Modelos com "modo raciocínio" (Gemma 4, GLM, Qwen 3…): sem desligar, gastam
 * os tokens pensando em inglês e voltam sem texto. Para textos curtos não
 * precisamos disso.
 */
function hasThinkingMode(model: string) {
  return /gemma-4|glm-|qwen3/.test(model);
}

/** gpt-oss no Workers AI usa o formato Responses (instructions + input). */
function usesResponsesFormat(model: string) {
  return model.includes('gpt-oss');
}

function buildInput(model: string, request: AiTextRequest): Record<string, unknown> {
  if (usesResponsesFormat(model)) {
    const instructions = request.messages
      .filter((message) => message.role === 'system')
      .map((message) => message.content)
      .join('\n');
    const input = request.messages
      .filter((message) => message.role !== 'system')
      .map((message) => ({ role: message.role, content: message.content }));
    return {
      instructions,
      input,
      max_output_tokens: request.maxTokens,
      temperature: request.temperature,
      reasoning: { effort: 'low' },
    };
  }

  return {
    messages: request.messages,
    max_tokens: request.maxTokens,
    temperature: request.temperature,
    ...(hasThinkingMode(model) ? { chat_template_kwargs: { enable_thinking: false } } : {}),
  };
}

export class WorkersAiProvider implements AiProvider {
  readonly name = 'workers-ai';

  constructor(
    private readonly binding: Ai,
    readonly model: string,
    private readonly gatewayId: string | null,
  ) {}

  async generateText(request: AiTextRequest): Promise<AiTextResult> {
    const options = this.gatewayId
      ? { gateway: { id: this.gatewayId, skipCache: false, cacheTtl: 86_400 } }
      : undefined;

    let raw: unknown;
    try {
      raw = await withTimeout(
        (
          this.binding.run as (model: string, input: unknown, options?: unknown) => Promise<unknown>
        )(this.model, buildInput(this.model, request), options),
        request.timeoutMs ?? TIMEOUT_MS,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message === 'AI_TIMEOUT') throw new AiProviderError('TIMEOUT', 'Workers AI timeout');
      if (/neuron|quota|limit|429|capacity/i.test(message)) {
        throw new AiProviderError('PROVIDER_LIMIT', message);
      }
      throw new AiProviderError('UNAVAILABLE', message);
    }

    const text = readProviderText(raw);
    if (!text) throw new AiProviderError('BAD_RESPONSE', 'Workers AI response without text');
    const usage = readProviderUsage(raw);
    const promptText = request.messages.map((message) => message.content).join('\n');
    return {
      text,
      provider: this.name,
      model: this.model,
      inputTokens: usage?.input ?? estimateTokens(promptText),
      outputTokens: usage?.output ?? estimateTokens(text),
      neurons: usage?.neurons,
    };
  }
}
