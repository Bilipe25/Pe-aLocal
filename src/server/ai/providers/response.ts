/**
 * Lê o texto e o uso de tokens das respostas dos provedores. Os modelos do
 * Workers AI respondem em formatos diferentes: `{ response }` (modelos antigos),
 * Chat Completions (`choices`) ou Responses (`output`).
 */
export function readProviderText(raw: unknown): string | null {
  if (typeof raw === 'string') return raw;
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;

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
