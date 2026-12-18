export interface AiChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AiTextRequest {
  messages: AiChatMessage[];
  maxTokens: number;
  temperature: number;
  /** Tempo máximo de espera; o padrão do provedor serve para textos curtos. */
  timeoutMs?: number;
  /** Imagens (data URI) junto da última mensagem do usuário: modelos com visão. */
  images?: string[];
}

/** Mensagens no formato com imagens (Chat Completions), quando houver. */
export function messagesWithImages(request: AiTextRequest): unknown[] {
  if (!request.images?.length) return request.messages;
  const lastUser = request.messages.map((message) => message.role).lastIndexOf('user');
  return request.messages.map((message, index) =>
    index === lastUser
      ? {
          role: message.role,
          content: [
            { type: 'text', text: message.content },
            ...request.images!.map((url) => ({ type: 'image_url', image_url: { url } })),
          ],
        }
      : message,
  );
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
}

export interface AiProvider {
  readonly name: string;
  readonly model: string;
  generateText(request: AiTextRequest): Promise<AiTextResult>;
  /** Mesmo pedido, devolvendo o texto aos poucos; o retorno final traz o uso. */
  streamText?(request: AiTextRequest): AsyncGenerator<string, AiTextResult>;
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
