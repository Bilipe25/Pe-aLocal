import type { AiToolCall } from '@/server/ai/types';

/**
 * Lê o texto e o uso de tokens das respostas dos provedores. Os modelos do
 * Workers AI respondem em formatos diferentes: `{ response }` (modelos antigos),
 * Chat Completions (`choices`) ou Responses (`output`).
 */
export function readProviderText(raw: unknown): string | null {
  if (typeof raw === 'string') return raw;
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;

  checkCompletion(data);
  if (typeof data.response === 'string') return data.response;

  const choices = data.choices as { message?: { content?: unknown }; text?: unknown }[] | undefined;
  const choice = choices?.[0];
  if (typeof choice?.message?.content === 'string') return choice.message.content;
  if (typeof choice?.text === 'string') return choice.text;

  if (typeof data.output_text === 'string') return data.output_text;
  const output = data.output as { type?: string; content?: { type?: string; text?: unknown }[] }[];
  if (Array.isArray(output)) {
    const texts = output
      .filter((item) => item?.type === 'message')
      .flatMap((item) => item.content ?? [])
      .filter((part) => part?.type === 'output_text' && typeof part.text === 'string')
      .map((part) => part.text as string);
    if (texts.length > 0) return texts.join('');
  }
  return null;
}

export function readProviderUsage(
  raw: unknown,
): { input: number; output: number; neurons?: number } | null {
  if (!raw || typeof raw !== 'object') return null;
  const usage = (raw as { usage?: Record<string, unknown> }).usage;
  if (!usage) return null;
  const input = Number(usage.prompt_tokens ?? usage.input_tokens);
  const output = Number(usage.completion_tokens ?? usage.output_tokens);
  if (!Number.isFinite(input) || !Number.isFinite(output)) return null;
  // O Workers AI informa os neurons gastos de verdade.
  const neurons = Number(usage.neurons);
  return Number.isFinite(neurons) ? { input, output, neurons } : { input, output };
}

export async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('AI_TIMEOUT')), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Pedidos de ferramenta numa resposta inteira (Chat Completions ou formato antigo). */
export function readProviderToolCalls(raw: unknown): AiToolCall[] {
  if (!raw || typeof raw !== 'object') return [];
  const data = raw as Record<string, unknown>;
  const message = (data.choices as { message?: { tool_calls?: unknown } }[] | undefined)?.[0]
    ?.message;
  const calls = (message?.tool_calls ?? data.tool_calls) as unknown[] | undefined;
  if (!Array.isArray(calls)) return [];
  return calls.flatMap((call, index) => {
    const item = call as {
      id?: unknown;
      name?: unknown;
      arguments?: unknown;
      function?: { name?: unknown; arguments?: unknown };
    };
    const name = item.function?.name ?? item.name;
    const args = item.function?.arguments ?? item.arguments ?? {};
    if (typeof name !== 'string' || !name) return [];
    return [
      {
        id: typeof item.id === 'string' && item.id ? item.id : `call_${index}`,
        name,
        arguments: typeof args === 'string' ? args : JSON.stringify(args),
      },
    ];
  });
}

/**
 * Junta os pedaços de ferramenta que chegam no streaming (por índice: o
 * primeiro traz id e nome; os seguintes, partes dos argumentos).
 */
export class StreamToolCallCollector {
  private readonly calls = new Map<number, AiToolCall>();

  add(raw: unknown) {
    if (!raw || typeof raw !== 'object') return;
    const choice = (
      (raw as { choices?: unknown[] }).choices as { delta?: { tool_calls?: unknown } }[] | undefined
    )?.[0];
    const deltas = choice?.delta?.tool_calls;
    if (!Array.isArray(deltas)) return;
    for (const delta of deltas as {
      index?: number;
      id?: string | null;
      function?: { name?: string | null; arguments?: string | null };
    }[]) {
      const index = typeof delta.index === 'number' ? delta.index : this.calls.size;
      const current = this.calls.get(index) ?? { id: '', name: '', arguments: '' };
      if (delta.id) current.id = delta.id;
      if (delta.function?.name) current.name += delta.function.name;
      if (delta.function?.arguments) current.arguments += delta.function.arguments;
      this.calls.set(index, current);
    }
  }

  result(): AiToolCall[] {
    return [...this.calls.entries()]
      .sort(([a], [b]) => a - b)
      .filter(([, call]) => call.name)
      .map(([index, call]) => ({
        id: call.id || `call_${index}`,
        name: call.name,
        arguments: call.arguments || '{}',
      }));
  }
}

/** Pedaço de texto de um evento de streaming (Workers AI ou Chat Completions). */
export function readStreamDelta(raw: unknown): string {
  if (!raw || typeof raw !== 'object') return '';
  const data = raw as Record<string, unknown>;
  checkCompletion(data);
  if (typeof data.response === 'string') return data.response;
  const choice = (
    data.choices as { delta?: { content?: unknown }; text?: unknown }[] | undefined
  )?.[0];
  if (typeof choice?.delta?.content === 'string') return choice.delta.content;
  if (typeof choice?.text === 'string') return choice.text;
  return '';
}

/**
 * Lê um corpo em Server-Sent Events e devolve o JSON de cada linha "data:".
 * Se o provedor ficar `idleMs` sem mandar nada, falha com AI_TIMEOUT.
 */
function checkCompletion(data: Record<string, unknown>) {
  const reason =
    (data.choices as { finish_reason?: string }[] | undefined)?.[0]?.finish_reason ??
    data.finish_reason;
  if (
    data.error ||
    data.success === false ||
    data.status === 'incomplete' ||
    data.status === 'failed' ||
    (reason && !['stop', 'tool_calls', 'function_call'].includes(String(reason)))
  )
    throw new Error('AI_INCOMPLETE');
  return Boolean(reason);
}
export async function* readSseJson(
  body: ReadableStream<Uint8Array>,
  idleMs: number,
): AsyncGenerator<unknown> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finished = false;
  try {
    while (true) {
      const { done, value } = await withTimeout(reader.read(), idleMs);
      if (done) {
        if (!finished || buffer.trim()) throw new Error('AI_INCOMPLETE');
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      if (buffer.length > 1048576) throw new Error('AI_INCOMPLETE');
      let newline = buffer.indexOf('\n');
      while (newline >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf('\n');
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') return;
        const event = JSON.parse(data);
        finished = checkCompletion(event) || finished;
        yield event;
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
