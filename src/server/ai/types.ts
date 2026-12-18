/** Pedido de ferramenta feito pelo modelo (argumentos em JSON, como vieram). */
export interface AiToolCall {
  id: string;
  name: string;
  arguments: string;
}

export type AiChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls?: AiToolCall[] }
  | { role: 'tool'; content: string; toolCallId: string };

/** Ferramenta que o modelo pode pedir (parâmetros em JSON Schema). */
export interface AiToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface AiTextRequest {
  messages: AiChatMessage[];
  maxTokens: number;
  temperature: number;
  /** Tempo máximo de espera; o padrão do provedor serve para textos curtos. */
  timeoutMs?: number;
  /** Imagens (data URI) junto da última mensagem do usuário: modelos com visão. */
  images?: string[];
  /** Ferramentas de consulta que o modelo pode pedir antes de responder. */
  tools?: AiToolDefinition[];
}

/**
 * Mensagens no formato Chat Completions: imagens junto da última mensagem do
 * usuário e o vai e vem das ferramentas (tool_calls / role "tool").
 */
export function toProviderMessages(request: AiTextRequest): unknown[] {
  const lastUser = request.images?.length
    ? request.messages.map((message) => message.role).lastIndexOf('user')
    : -1;
  return request.messages.map((message, index) => {
    if (message.role === 'tool') {
      return { role: 'tool', tool_call_id: message.toolCallId, content: message.content };
    }
    if (message.role === 'assistant' && message.toolCalls?.length) {
      return {
        role: 'assistant',
        content: message.content || null,
        tool_calls: message.toolCalls.map((call) => ({
          id: call.id,
          type: 'function',
          function: { name: call.name, arguments: call.arguments },
        })),
      };
    }
    if (index === lastUser) {
      return {
        role: message.role,
        content: [
          { type: 'text', text: message.content },
          ...request.images!.map((url) => ({ type: 'image_url', image_url: { url } })),
        ],
      };
    }
    return { role: message.role, content: message.content };
  });
}

/** Ferramentas no formato Chat Completions. */
export function toProviderTools(request: AiTextRequest) {
  return request.tools?.length
    ? request.tools.map((tool) => ({ type: 'function', function: tool }))
    : undefined;
}

export interface AiTextResult {
  text: string;
  provider: string;
  model: string;
  /** Tokens informados pelo provedor; se ele não informar, estimados. */
  inputTokens: number;
  outputTokens: number;
  /** Neurons informados pelo Workers AI (mais preciso que a estimativa). */
  neurons?: number;
  /** O modelo pediu ferramentas em vez de responder (texto vazio). */
  toolCalls?: AiToolCall[];
}

export interface AiTranscriptionRequest {
  /** Áudio gravado (WAV 16 kHz de preferência). */
  audio: Uint8Array;
  /** Idioma falado (ISO 639-1), ex.: "pt". */
  language: string;
  /** Palavras que ajudam a reconhecer (nomes de produtos etc.). */
  prompt?: string;
}

export interface AiTranscriptionResult {
  text: string;
  provider: string;
  model: string;
}

export interface AiProvider {
  readonly name: string;
  readonly model: string;
  generateText(request: AiTextRequest): Promise<AiTextResult>;
  /** Mesmo pedido, devolvendo o texto aos poucos; o retorno final traz o uso. */
  streamText?(request: AiTextRequest): AsyncGenerator<string, AiTextResult>;
  /** Fala → texto. Só os provedores que têm um modelo de voz. */
  transcribe?(request: AiTranscriptionRequest): Promise<AiTranscriptionResult>;
}

export type AiProviderErrorCode = 'UNAVAILABLE' | 'TIMEOUT' | 'BAD_RESPONSE' | 'PROVIDER_LIMIT';

/** Falha do provedor. A mensagem fica no servidor; o lojista vê um aviso genérico. */
export class AiProviderError extends Error {
  constructor(
    readonly code: AiProviderErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'AiProviderError';
  }
}
