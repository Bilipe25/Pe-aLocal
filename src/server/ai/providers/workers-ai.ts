import { estimateTokens } from '@/domain/ai/models';
import {
  AiProviderError,
  toProviderMessages,
  toProviderTools,
  type AiProvider,
  type AiToolCall,
  type AiTextRequest,
  type AiTextResult,
  type AiTranscriptionRequest,
  type AiTranscriptionResult,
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

const TIMEOUT_MS = 20_000;
/** Whisper turbo: rápido, barato (~47 neurons por minuto de áudio) e bom em português. */
export const WORKERS_AI_SPEECH_MODEL = '@cf/openai/whisper-large-v3-turbo';
const TRANSCRIBE_TIMEOUT_MS = 20_000;

/** Base64 em pedaços (o áudio pode passar de 1 MB e estourar a pilha de uma vez). */
function toBase64(bytes: Uint8Array) {
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

function readTranscript(raw: unknown) {
  if (!raw || typeof raw !== 'object') return '';
  const value = raw as { text?: unknown; transcription_info?: { text?: unknown } };
  if (typeof value.text === 'string') return value.text;
  return typeof value.transcription_info?.text === 'string' ? value.transcription_info.text : '';
}
/** No streaming, o tempo máximo sem chegar nenhum pedaço novo. */
const STREAM_IDLE_MS = 15_000;

function toProviderError(error: unknown): AiProviderError {
  if (error instanceof AiProviderError) return error;
  const message = error instanceof Error ? error.message : String(error);
  if (message === 'AI_TIMEOUT') return new AiProviderError('TIMEOUT', 'Workers AI timeout');
  if (/neuron|quota|limit|429|capacity/i.test(message)) {
    return new AiProviderError('PROVIDER_LIMIT', message);
  }
  return new AiProviderError('UNAVAILABLE', message);
}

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
    messages: toProviderMessages(request),
    ...(request.tools?.length ? { tools: toProviderTools(request) } : {}),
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

  private runOptions() {
    return this.gatewayId
      ? { gateway: { id: this.gatewayId, skipCache: false, cacheTtl: 86_400 } }
      : undefined;
  }

  private run(input: Record<string, unknown>) {
    return (
      this.binding.run as (model: string, input: unknown, options?: unknown) => Promise<unknown>
    )(this.model, input, this.runOptions());
  }

  async *streamText(request: AiTextRequest): AsyncGenerator<string, AiTextResult> {
    // O formato Responses (gpt-oss) não tem streaming simples: responde de uma vez.
    if (usesResponsesFormat(this.model)) {
      const result = await this.generateText(request);
      yield result.text;
      return result;
    }

    let text = '';
    let usage: ReturnType<typeof readProviderUsage> = null;
    const tools = new StreamToolCallCollector();
    let streamedCalls: AiToolCall[] = [];
    try {
      const raw = await withTimeout(
        this.run({ ...buildInput(this.model, request), stream: true }),
        request.timeoutMs ?? TIMEOUT_MS,
      );
      if (raw instanceof ReadableStream) {
        for await (const event of readSseJson(raw as ReadableStream<Uint8Array>, STREAM_IDLE_MS)) {
          const delta = readStreamDelta(event);
          if (delta) {
            text += delta;
            yield delta;
          }
          tools.add(event);
          usage = readProviderUsage(event) ?? usage;
        }
      } else {
        // Alguns modelos ignoram o pedido de streaming e respondem inteiro.
        text = readProviderText(raw) ?? '';
        usage = readProviderUsage(raw);
        streamedCalls = readProviderToolCalls(raw);
        if (text) yield text;
      }
    } catch (error) {
      throw toProviderError(error);
    }

    const toolCalls = streamedCalls.length ? streamedCalls : tools.result();
    if (!text && toolCalls.length === 0) {
      throw new AiProviderError('BAD_RESPONSE', 'Workers AI stream without text');
    }
    const promptText = request.messages.map((message) => message.content).join('\n');
    return {
      text,
      provider: this.name,
      model: this.model,
      inputTokens: usage?.input ?? estimateTokens(promptText),
      outputTokens: usage?.output ?? estimateTokens(text),
      neurons: usage?.neurons,
      ...(toolCalls.length ? { toolCalls } : {}),
    };
  }

  async transcribe(request: AiTranscriptionRequest): Promise<AiTranscriptionResult> {
    let raw: unknown;
    try {
      raw = await withTimeout(
        (
          this.binding.run as (model: string, input: unknown, options?: unknown) => Promise<unknown>
        )(
          WORKERS_AI_SPEECH_MODEL,
          {
            audio: toBase64(request.audio),
            task: 'transcribe',
            language: request.language,
            vad_filter: true,
            condition_on_previous_text: false,
            ...(request.prompt ? { initial_prompt: request.prompt } : {}),
          },
          this.runOptions(),
        ),
        TRANSCRIBE_TIMEOUT_MS,
      );
    } catch (error) {
      throw toProviderError(error);
    }
    return { text: readTranscript(raw), provider: this.name, model: WORKERS_AI_SPEECH_MODEL };
  }

  async generateText(request: AiTextRequest): Promise<AiTextResult> {
    let raw: unknown;
    try {
      raw = await withTimeout(
        this.run(buildInput(this.model, request)),
        request.timeoutMs ?? TIMEOUT_MS,
      );
    } catch (error) {
      throw toProviderError(error);
    }

    const text = readProviderText(raw) ?? '';
    const toolCalls = readProviderToolCalls(raw);
    if (!text && toolCalls.length === 0) {
      throw new AiProviderError('BAD_RESPONSE', 'Workers AI response without text');
    }
    const usage = readProviderUsage(raw);
    const promptText = request.messages.map((message) => message.content).join('\n');
    return {
      text,
      provider: this.name,
      model: this.model,
      inputTokens: usage?.input ?? estimateTokens(promptText),
      outputTokens: usage?.output ?? estimateTokens(text),
      neurons: usage?.neurons,
      ...(toolCalls.length ? { toolCalls } : {}),
    };
  }
}
