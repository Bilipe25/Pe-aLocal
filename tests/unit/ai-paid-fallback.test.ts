import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AiProviderError, type AiProvider, type AiTextRequest } from '@/server/ai/types';

const mocks = vi.hoisted(() => ({
  config: {} as Record<string, unknown>,
  primary: null as AiProvider | null,
  fallback: null as AiProvider | null,
  successCount: 0,
  neurons: 0,
  paidMicroUsd: 0,
  created: [] as Array<Record<string, unknown>>,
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
  getDb: () => ({
    aiUsageEvent: {
      count: async () => mocks.successCount,
      aggregate: async ({ where }: { where: { provider: unknown } }) =>
        where.provider === 'workers-ai'
          ? { _sum: { neurons: mocks.neurons } }
          : { _sum: { costMicroUsd: mocks.paidMicroUsd } },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        mocks.created.push(data);
        return data;
      },
    },
  }),
}));

const { runAiTextTask } = await import('@/server/services/ai-assistant.service');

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
    mocks.config = {
      dailyNeuronBudget: 9000,
      paidDailyBudgetUsd: 1,
      paidPricing: { inputUsdPerMillion: 1, outputUsdPerMillion: 4 },
    };
    mocks.successCount = 0;
    mocks.neurons = 0;
    mocks.paidMicroUsd = 0;
    mocks.created = [];
    mocks.primary = provider('workers-ai', '@cf/google/gemma-4-26b-a4b-it', async () => 'grátis');
    mocks.fallback = provider('openai-compatible', 'modelo-pago', async () => 'pago');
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
