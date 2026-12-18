import type { AssistantActionProposal } from '@/domain/ai/assistant-actions';

export interface AskStreamDone {
  text: string;
  actions: AssistantActionProposal[];
  quota: { used: number; limit: number; remaining: number };
  cached: boolean;
  /** Identifica a resposta guardada (para 👍/👎). */
  answerKey?: string;
}

export class AskStreamError extends Error {
  constructor(
    message: string,
    /** Já tinha chegado texto quando falhou. */
    readonly partial: boolean,
  ) {
    super(message);
    this.name = 'AskStreamError';
  }
}

const GENERIC_ERROR = 'O assistente de IA não respondeu agora. Tente de novo em alguns instantes.';

/**
 * Pergunta ao assistente e recebe a resposta aos poucos (NDJSON). `onDelta`
 * recebe o texto visível até agora. Abortar com `signal` para de mostrar.
 */
export async function askAssistantStream(
  payload: {
    storeId: string;
    question: string;
    history: Array<{ role: 'user' | 'assistant'; content: string }>;
  },
  options: {
    signal?: AbortSignal;
    onDelta: (text: string) => void;
    /** Aviso enquanto o assistente consulta dados (ferramentas). */
    onStatus?: (text: string) => void;
  },
): Promise<AskStreamDone> {
  let response: Response;
  try {
    response = await fetch('/api/tenant/ai/ask', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-store-id': payload.storeId },
      body: JSON.stringify(payload),
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new AskStreamError(
      'Sem conexão com o servidor. Confira a internet e tente de novo.',
      false,
    );
  }

  if (!response.ok || !response.body) {
    const data = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new AskStreamError(data?.message ?? GENERIC_ERROR, false);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let partial = false;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newline = buffer.indexOf('\n');
    while (newline >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf('\n');
      if (!line) continue;
      const event = JSON.parse(line) as
        | { type: 'delta'; text: string }
        | { type: 'status'; text: string }
        | ({ type: 'done' } & AskStreamDone)
        | { type: 'error'; message: string };
      if (event.type === 'delta') {
        partial = true;
        options.onDelta(event.text);
      } else if (event.type === 'status') {
        options.onStatus?.(event.text);
      } else if (event.type === 'done') {
        return event;
      } else {
        throw new AskStreamError(event.message, partial);
      }
    }
  }
  throw new AskStreamError(GENERIC_ERROR, partial);
}
