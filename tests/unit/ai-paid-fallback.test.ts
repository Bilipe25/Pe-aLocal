import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AiProviderError, type AiProvider, type AiTextRequest } from '@/server/ai/types';

const mocks = vi.hoisted(() => ({
  config: {} as Record<string, unknown>,
  primary: null as AiProvider | null,
  fallback: null as AiProvider | null,
  lock: Promise.resolve(),
  successCount: 0,
  neurons: 0,
  paidMicroUsd: 0,
  created: [] as Array<Record<string, unknown>>,
  cache: new Map<string, string>(),
  saved: [] as Array<{ key: string; text: string; ttlSeconds: number }>,
}));

vi.mock('@/server/services/ai-answer-cache.service', () => ({
  readCachedAnswer: async (_storeId: string, key: string) => {
    const text = mocks.cache.get(key);
    return text ? { text, createdAt: new Date() } : null;
  },
  saveCachedAnswer: async (input: { key: string; text: string; ttlSeconds: number }) => {
    mocks.saved.push(input);
    mocks.cache.set(input.key, input.text);
  },
}));

vi.mock('next/cache', () => ({ unstable_cache: (fn: () => unknown) => fn }));
vi.mock('@/server/rate-limit', () => ({
  getRateLimiter: () => ({ check: async () => ({ allowed: true }) }),
  RATE_LIMITS: { aiAssistant: { maxAttempts: 10, windowInSeconds: 60 } },
}));
vi.mock('@/server/ai', async () => {
  const types = await import('@/server/ai/types');
  return {
    AiProviderError: types.AiProviderError,
    readAiConfig: () => mocks.config,
    getAiProvider: () => mocks.primary,
    getAiFallbackProvider: () => mocks.fallback,
  };
});
vi.mock('@/server/database/client', () => ({
  getDb: function fakeDb() {
    return {
      $transaction: async (fn: (tx: unknown) => unknown) => {
        const previous = mocks.lock;
        let release!: () => void;
        mocks.lock = new Promise<void>((resolve) => {
          release = resolve;
        });
        try {
          return await fn({
            ...fakeDb(),
            $executeRaw: async (sql: TemplateStringsArray) => {
              expect(sql[0]).toContain('pg_advisory_xact_lock');
              await previous;
            },
          });
        } finally {
          release();
        }
      },
      aiUsageEvent: {
        count: async () =>
          mocks.successCount +
          mocks.created.filter((e) => e.status === 'SUCCESS' || e.errorCode === 'RESERVED').length,
        aggregate: async ({ where }: { where: { provider: unknown } }) =>
          where.provider === 'workers-ai'
            ? {
                _sum: {
                  neurons:
                    mocks.neurons +
                    mocks.created.reduce((sum, event) => sum + Number(event.neurons), 0),
                },
              }
            : { _sum: { costMicroUsd: mocks.paidMicroUsd } },
        create: async ({ data }: { data: Record<string, unknown> }) => {
          data.id = String(mocks.created.length);
          mocks.created.push(data);
          return data;
        },
        updateMany: async () => ({ count: 0 }),
        update: async ({ where, data }: { where: { id: string }; data: object }) =>
          Object.assign(mocks.created[Number(where.id)]!, data),
      },
    };
  },
}));

const { runAiTextTask, streamAiTextTask } = await import('@/server/services/ai-assistant.service');

function provider(name: string, model: string, behavior: () => Promise<string>): AiProvider {
  return {
    name,
    model,
    generateText: vi.fn(async () => ({
      text: await behavior(),
      provider: name,
      model,
      inputTokens: 100,
      outputTokens: 50,
    })),
  };
}

const context = {
  tenantId: 't',
  storeId: 's',
  userId: 'u',
  timeZone: 'America/Sao_Paulo',
  entitlement: null,
};
const request: AiTextRequest = {
  messages: [{ role: 'user', content: 'Oi' }],
  maxTokens: 100,
  temperature: 0.3,
};

describe('reserva paga do assistente', () => {
  beforeEach(() => {
    mocks.cache.clear();
    mocks.config = {
      dailyNeuronBudget: 9000,
      paidDailyBudgetUsd: 1,
      paidPricing: { inputUsdPerMillion: 1, outputUsdPerMillion: 4 },
    };
    mocks.successCount = 0;
    mocks.neurons = 0;
    mocks.paidMicroUsd = 0;
    mocks.created = [];
    mocks.cache.clear();
    mocks.saved = [];
    mocks.primary = provider('workers-ai', '@cf/google/gemma-4-26b-a4b-it', async () => 'grátis');
    mocks.fallback = provider('openai-compatible', 'modelo-pago', async () => 'pago');
  });

  it('reserva o último uso uma vez mesmo com 20 solicitações simultâneas', async () => {
    mocks.successCount = 9;
    const outcomes = await Promise.allSettled(
      Array.from({ length: 20 }, (_, i) => runAiTextTask(context, 'teste' + i, request)),
    );
    expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
    expect(mocks.primary!.generateText).toHaveBeenCalledTimes(1);
    expect(mocks.created[0]).toMatchObject({ status: 'SUCCESS', errorCode: null });
  });
  it('reserva o saldo global entre lojas antes da primeira resposta', async () => {
    mocks.neurons = 8997;
    mocks.fallback = null;
    const outcomes = await Promise.allSettled(
      Array.from({ length: 10 }, (_, i) =>
        runAiTextTask({ ...context, storeId: 's' + i }, 'teste' + i, request),
      ),
    );
    expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
  });
  it('usa o Workers AI quando ele responde', async () => {
    const result = await runAiTextTask(context, 'teste', request);
    expect(result.text).toBe('grátis');
    expect(mocks.fallback!.generateText).not.toHaveBeenCalled();
  });

  it('cai na reserva paga quando o Workers AI falha, registrando os dois', async () => {
    mocks.primary = provider('workers-ai', 'gemma', async () => {
      throw new AiProviderError('UNAVAILABLE', 'fora do ar');
    });
    const result = await runAiTextTask(context, 'teste', request);
    expect(result.text).toBe('pago');
    expect(mocks.created.map((event) => [event.provider, event.status])).toEqual([
      ['workers-ai', 'ERROR'],
      ['openai-compatible', 'SUCCESS'],
    ]);
    // 100 tokens a US$ 1/M + 50 a US$ 4/M = US$ 0,0003 = 300 milionésimos.
    expect(mocks.created[1]).toMatchObject({ neurons: 0, costMicroUsd: 300 });
  });

  it('cai na reserva quando a franquia de neurons acaba', async () => {
    mocks.neurons = 9000;
    const result = await runAiTextTask(context, 'teste', request);
    expect(result.text).toBe('pago');
    expect(mocks.primary!.generateText).not.toHaveBeenCalled();
  });

  it('respeita o teto em dólar: sem franquia e sem verba, avisa a hora da volta', async () => {
    mocks.neurons = 9000;
    mocks.paidMicroUsd = 1_000_000;
    await expect(runAiTextTask(context, 'teste', request)).rejects.toThrow(
      /atingiu o limite de hoje da plataforma/,
    );
    expect(mocks.fallback!.generateText).not.toHaveBeenCalled();
  });

  it('sem reserva configurada, a falha vira a mensagem de indisponível', async () => {
    mocks.fallback = null;
    mocks.primary = provider('workers-ai', 'gemma', async () => {
      throw new AiProviderError('TIMEOUT', 'lento');
    });
    await expect(runAiTextTask(context, 'teste', request)).rejects.toThrow(/não respondeu agora/);
  });

  it('a cota diária da loja vale também para a reserva', async () => {
    mocks.successCount = 10;
    await expect(runAiTextTask(context, 'teste', request)).rejects.toThrow(/pedidos de IA de hoje/);
    expect(mocks.primary!.generateText).not.toHaveBeenCalled();
  });
});

function streamingProvider(name: string, pieces: string[], failAfter?: number): AiProvider {
  return {
    name,
    model: `${name}-model`,
    generateText: vi.fn(async () => {
      throw new Error('não deveria usar a chamada sem streaming');
    }),
    async *streamText() {
      for (const [index, piece] of pieces.entries()) {
        if (failAfter !== undefined && index === failAfter) {
          throw new AiProviderError('UNAVAILABLE', 'caiu no meio');
        }
        yield piece;
      }
      return {
        text: pieces.join(''),
        provider: name,
        model: `${name}-model`,
        inputTokens: 100,
        outputTokens: 50,
      };
    },
  };
}

async function collect(iterator: AsyncGenerator<string, { text: string; cached: boolean }>) {
  const pieces: string[] = [];
  while (true) {
    const step = await iterator.next();
    if (step.done) return { pieces, result: step.value };
    pieces.push(step.value);
  }
}

describe('resposta aos poucos (streaming)', () => {
  beforeEach(() => {
    mocks.config = {
      dailyNeuronBudget: 9000,
      paidDailyBudgetUsd: 1,
      paidPricing: { inputUsdPerMillion: 1, outputUsdPerMillion: 4 },
    };
    mocks.successCount = 0;
    mocks.neurons = 0;
    mocks.paidMicroUsd = 0;
    mocks.created = [];
    mocks.cache.clear();
    mocks.saved = [];
    mocks.fallback = provider('openai-compatible', 'modelo-pago', async () => 'pago');
  });

  it('entrega o texto em pedaços, registra o uso e guarda a resposta', async () => {
    mocks.primary = streamingProvider('workers-ai', ['Olá', ', ', 'dono!']);
    const { pieces, result } = await collect(
      streamAiTextTask(context, 'insights.ask', request, { cacheTtlSeconds: 600 }),
    );
    expect(pieces).toEqual(['Olá', ', ', 'dono!']);
    expect(result).toMatchObject({ text: 'Olá, dono!', cached: false });
    expect(mocks.created).toHaveLength(1);
    expect(mocks.saved[0]).toMatchObject({ text: 'Olá, dono!', ttlSeconds: 600 });
  });

  it('a mesma pergunta volta guardada, sem chamar a IA nem gastar cota', async () => {
    mocks.primary = streamingProvider('workers-ai', ['Resposta']);
    await collect(streamAiTextTask(context, 'insights.ask', request, { cacheTtlSeconds: 600 }));
    mocks.successCount = 10; // cota esgotada não importa para resposta guardada
    const again = await collect(
      streamAiTextTask(context, 'insights.ask', request, { cacheTtlSeconds: 600 }),
    );
    expect(again.result).toMatchObject({ text: 'Resposta', cached: true });
    expect(mocks.created).toHaveLength(1);
  });

  it('se o Workers AI cair antes do texto, a reserva assume', async () => {
    mocks.primary = streamingProvider('workers-ai', ['x'], 0);
    mocks.fallback = streamingProvider('openai-compatible', ['Pela ', 'reserva']);
    const { result } = await collect(
      streamAiTextTask(context, 'insights.ask', request, { cacheTtlSeconds: 600 }),
    );
    expect(result.text).toBe('Pela reserva');
  });

  it('se cair no meio do texto, avisa em vez de misturar respostas', async () => {
    mocks.primary = streamingProvider('workers-ai', ['Começo', ' meio'], 1);
    await expect(
      collect(streamAiTextTask(context, 'insights.ask', request, { cacheTtlSeconds: 600 })),
    ).rejects.toThrow(/não respondeu agora/);
    expect(mocks.fallback!.generateText).not.toHaveBeenCalled();
    expect(mocks.saved).toHaveLength(0);
  });
});
