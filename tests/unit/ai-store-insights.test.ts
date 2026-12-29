import { describe, expect, it } from 'vitest';

import {
  aiAskInputSchema,
  buildAskPrompt,
  buildDailySummaryPrompt,
  cleanChatOutput,
  formatStoreFacts,
  hasActivityToSummarize,
  type StoreFactsInput,
  type StoreFactsReport,
} from '@/domain/ai/store-insights';

const up = { direction: 'UP' as const, changePercent: 20, label: '' };
const none = { direction: 'NO_BASE' as const, changePercent: null, label: '' };

function report(overrides: Partial<StoreFactsReport> = {}): StoreFactsReport {
  return {
    period: {
      preset: 'LAST_7_DAYS',
      label: 'Últimos 7 dias',
      comparisonLabel: 'Os 7 dias anteriores',
      startLocalDate: '2026-12-11',
      endLocalDate: '2026-12-17',
      todayLocalDate: '2026-12-17',
      timeZone: 'America/Sao_Paulo',
      granularity: 'DAY',
    },
    summary: {
      salesCents: 123450,
      orderCount: 30,
      averageTicketCents: 4409,
      cancelledOrders: 2,
      cancelledRatePercent: 6.7,
      pendingCents: 2880,
      refundedOrders: 0,
      refundedCents: 0,
      previous: null,
      comparisons: {
        sales: up,
        orderCount: up,
        averageTicket: none,
        cancelledOrders: none,
      },
    },
    series: [
      {
        key: '2026-12-16',
        label: '16/12',
        fullLabel: 'ter, 16/12',
        orderCount: 5,
        salesCents: 20000,
      },
    ],
    products: {
      top: [{ productId: 'p1', name: 'X-Bacon', quantity: 12, salesCents: 0 }],
      stopped: [],
      addOns: [],
      combos: [],
      movements: [
        {
          productId: 'p1',
          name: 'X-Bacon',
          currentQuantity: 12,
          previousQuantity: 6,
          direction: 'UP',
          changePercent: 100,
          label: 'subiu 100%',
        },
      ],
    },
    hours: {
      peak: { startHour: 19, endHour: 21, label: '19h–21h', orderCount: 10, sharePercent: 33.3 },
      quiet: null,
      strongestWeekday: null,
    },
    operation: {
      averageAcceptanceSeconds: 90,
      acceptanceSampleSize: 20,
      acceptanceComparison: {
        direction: 'NO_BASE',
        changeSeconds: null,
        changePercent: null,
        label: '',
      },
      averagePreparationSeconds: 1080,
      preparationSampleSize: 20,
      preparationComparison: {
        direction: 'NO_BASE',
        changeSeconds: null,
        changePercent: null,
        label: '',
      },
      bottleneck: null,
      sla: null,
    },
    modalities: [
      {
        modality: 'DELIVERY',
        label: 'Entrega',
        orderCount: 20,
        sharePercent: 66.7,
        salesCents: 96000,
        averageTicketCents: 4800,
        cancelledOrders: 1,
        cancelledRatePercent: 5,
      },
    ],
    insights: [],
    ...overrides,
  };
}

function facts(overrides: Partial<StoreFactsInput> = {}): StoreFactsInput {
  return {
    storeName: 'Burger do Zé',
    localDate: '2026-12-17',
    today: report(),
    last7: report(),
    last30: report(),
    advanced: true,
    reviews: { average: 4.6, count: 12 },
    catalog: {
      activeProducts: 20,
      withoutImage: 5,
      withoutDescription: 3,
      unavailable: 1,
      categories: 4,
    },
    ...overrides,
  };
}

describe('ficha da loja para a IA', () => {
  it('traz números já formatados, com comparação e saúde do cardápio', () => {
    const text = formatStoreFacts(facts());
    expect(text).toContain('Loja: Burger do Zé');
    expect(text).toContain('quinta-feira');
    expect(text).toContain('30 pedidos (+20%)');
    expect(text).toContain('R$ 1.234,50');
    expect(text).toContain('Mais vendidos em 30 dias: X-Bacon (12 un.)');
    expect(text).toContain('pico 19h–21h (33,3% dos pedidos)');
    expect(text).toContain('Entrega 66,7%');
    expect(text).toContain('preparar 18 min');
    expect(text).toContain('média 4,6 de 5 em 12');
    expect(text).toContain('5 sem foto, 3 sem descrição');
  });

  it('sem relatórios avançados no plano, não entrega horários nem tendências', () => {
    const text = formatStoreFacts(facts({ advanced: false }));
    expect(text).not.toContain('pico 19h');
    expect(text).not.toContain('subiu 100%');
    expect(text).toContain('Relatórios avançados');
  });

  it('só resume quando houve pedidos na semana', () => {
    expect(hasActivityToSummarize(facts())).toBe(true);
    const empty = report();
    empty.summary = { ...empty.summary, orderCount: 0 };
    expect(hasActivityToSummarize(facts({ last7: empty }))).toBe(false);
  });
});

describe('prompts do resumo e do chat', () => {
  it('o resumo leva a ficha e pede poucas frases', () => {
    const prompt = buildDailySummaryPrompt('FICHA');
    expect(prompt.messages[0]!.content).toContain('FICHA');
    expect(prompt.system).toContain('Não invente números');
    expect(prompt.maxTokens).toBeLessThanOrEqual(250);
  });

  it('o chat guarda só as últimas trocas, encurtadas', () => {
    const history = Array.from({ length: 8 }, (_, index) => ({
      role: index % 2 === 0 ? ('user' as const) : ('assistant' as const),
      content: `mensagem ${index} ${'x'.repeat(600)}`,
    }));
    const input = aiAskInputSchema.parse({ question: 'E ontem?', history });
    const prompt = buildAskPrompt('FICHA', input);
    expect(prompt.system).toContain('FICHA DA LOJA\nFICHA');
    expect(prompt.messages).toHaveLength(5);
    expect(prompt.messages[0]!.content.startsWith('mensagem 4')).toBe(true);
    expect(prompt.messages[0]!.content.length).toBe(400);
    expect(prompt.messages.at(-1)).toEqual({ role: 'user', content: 'E ontem?' });
  });

  it('recusa pergunta vazia ou longa demais', () => {
    expect(aiAskInputSchema.safeParse({ question: 'a' }).success).toBe(false);
    expect(aiAskInputSchema.safeParse({ question: 'x'.repeat(301) }).success).toBe(false);
  });

  it('limpa markdown, mantém negrito e listas simples', () => {
    expect(
      cleanChatOutput('<think>x</think>## Resumo\n**Vendas** subiram.\n\n\n* item um\n• item dois'),
    ).toBe('Resumo\n**Vendas** subiram.\n\n- item um\n- item dois');
  });

  it('o resumo do dia pede só os comentários: os números são do sistema', () => {
    const content = buildDailySummaryPrompt('FICHA').messages[0]!.content;
    expect(content).not.toContain('Movimento');
    expect(content).toContain('- **Destaque:**');
    expect(content).toContain('Não escreva quantidades, valores nem porcentagens');
    expect(content).toContain('- **Para hoje:**');
  });
});
