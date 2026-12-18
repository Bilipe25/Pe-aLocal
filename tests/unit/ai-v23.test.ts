import { describe, expect, it } from 'vitest';

import { extractActionTags } from '@/domain/ai/assistant-actions';
import { aiFeedbackInputSchema } from '@/domain/ai/feedback';
import { weekdayAverages, weekdayForecast, type DailyPoint } from '@/domain/ai/forecast';
import {
  checkGoldenAnswer,
  extractNumbers,
  GOLDEN_CASES,
  GOLDEN_FACTS,
  inventedNumbers,
} from '@/domain/ai/golden-set';
import { buildAskPrompt } from '@/domain/ai/store-insights';
import {
  isDuplicateMemory,
  normalizeMemoryText,
  storeMemoryTextSchema,
} from '@/domain/ai/store-memory';
import {
  clampPeriod,
  parseToolCall,
  storeToolDefinitions,
  toolPromptRules,
} from '@/domain/ai/store-tools';
import { readProviderToolCalls, StreamToolCallCollector } from '@/server/ai/providers/response';
import { toProviderMessages, toProviderTools } from '@/server/ai/types';

function point(
  localDate: string,
  orderCount: number,
  completedValueCents = orderCount * 4000,
): DailyPoint {
  return { localDate, orderCount, completedValueCents };
}

describe('previsão pela média do dia da semana', () => {
  // 2026-12-17 é quinta-feira.
  const points = [
    point('2026-11-19', 20),
    point('2026-11-26', 22),
    point('2026-12-03', 18),
    point('2026-12-10', 24),
    point('2026-12-11', 30),
    point('2026-12-04', 26),
  ];

  it('faz a média das últimas 4 quintas', () => {
    const forecast = weekdayForecast(points, '2026-12-17', '2026-12-17');
    expect(forecast).toMatchObject({ samples: 4, averageOrders: 21, weekdayLabel: 'quinta' });
    expect(forecast?.averageValueCents).toBe(84000);
  });

  it('dias sem pedido contam como zero, mas antes do primeiro pedido não entram', () => {
    const fresh = [point('2026-12-03', 10), point('2026-12-10', 0)];
    expect(weekdayForecast(fresh, '2026-12-17', '2026-12-17')).toMatchObject({
      samples: 2,
      averageOrders: 5,
    });
  });

  it('com menos de 2 semanas de histórico, não prevê', () => {
    expect(weekdayForecast([point('2026-12-10', 12)], '2026-12-17', '2026-12-17')).toBeNull();
    expect(weekdayForecast([], '2026-12-17', '2026-12-17')).toBeNull();
  });

  it('média por dia da semana cobre os 7 dias', () => {
    const averages = weekdayAverages(points, '2026-11-19', '2026-12-16');
    expect(averages).toHaveLength(7);
    expect(averages[4]).toMatchObject({ weekday: 'quinta', days: 4, averageOrders: 21 });
    expect(averages[5]).toMatchObject({ weekday: 'sexta', days: 4, averageOrders: 14 });
  });
});

describe('ferramentas de consulta', () => {
  it('plano sem relatórios avançados só recebe vendas por período', () => {
    expect(storeToolDefinitions({ advanced: false }).map((tool) => tool.name)).toEqual([
      'vendas_periodo',
    ]);
    expect(storeToolDefinitions({ advanced: true })).toHaveLength(4);
  });

  it('confere argumentos e devolve erro legível ao modelo', () => {
    expect(parseToolCall('vendas_periodo', '{"inicio":"2026-12-01","fim":"2026-12-07"}')).toEqual({
      name: 'vendas_periodo',
      args: { inicio: '2026-12-01', fim: '2026-12-07' },
    });
    expect(parseToolCall('vendas_por_dia_semana', '{}')).toEqual({
      name: 'vendas_por_dia_semana',
      args: { semanas: 4 },
    });
    expect(parseToolCall('apagar_tudo', '{}')).toHaveProperty('error');
    expect(parseToolCall('vendas_periodo', '{"inicio":"ontem"}')).toHaveProperty('error');
    expect(parseToolCall('vendas_periodo', 'not json')).toHaveProperty('error');
  });

  it('ajusta períodos: ordem, futuro e no máximo 1 ano', () => {
    expect(clampPeriod('2026-12-10', '2026-12-01', '2026-12-17')).toEqual({
      start: '2026-12-01',
      end: '2026-12-10',
    });
    expect(clampPeriod('2026-12-10', '2027-01-10', '2026-12-17')).toEqual({
      start: '2026-12-10',
      end: '2026-12-17',
    });
    expect(clampPeriod('2027-01-01', '2027-01-10', '2026-12-17')).toBeNull();
    expect(clampPeriod('2020-01-01', '2026-12-17', '2026-12-17')?.start).toBe('2025-12-18');
  });

  it('regras do prompt trazem a data de hoje', () => {
    expect(toolPromptRules('2026-12-17', true)).toContain('2026-12-17');
    expect(toolPromptRules('2026-12-17', false)).toContain('Relatórios avançados');
  });
});

describe('function calling no provedor', () => {
  it('monta mensagens de ferramenta no formato Chat Completions', () => {
    const messages = toProviderMessages({
      messages: [
        { role: 'user', content: 'Vendas de novembro?' },
        {
          role: 'assistant',
          content: '',
          toolCalls: [{ id: 'c1', name: 'vendas_periodo', arguments: '{"inicio":"2026-11-01"}' }],
        },
        { role: 'tool', toolCallId: 'c1', content: '120 pedidos' },
      ],
      maxTokens: 100,
      temperature: 0,
    });
    expect(messages[1]).toEqual({
      role: 'assistant',
      content: null,
      tool_calls: [
        {
          id: 'c1',
          type: 'function',
          function: { name: 'vendas_periodo', arguments: '{"inicio":"2026-11-01"}' },
        },
      ],
    });
    expect(messages[2]).toEqual({ role: 'tool', tool_call_id: 'c1', content: '120 pedidos' });
    expect(
      toProviderTools({
        messages: [],
        maxTokens: 1,
        temperature: 0,
        tools: [{ name: 'x', description: 'y', parameters: {} }],
      }),
    ).toEqual([{ type: 'function', function: { name: 'x', description: 'y', parameters: {} } }]);
  });

  it('lê tool_calls da resposta sem streaming', () => {
    const raw = {
      choices: [
        {
          message: {
            content: null,
            tool_calls: [
              {
                id: 'abc',
                type: 'function',
                function: { name: 'vendas_periodo', arguments: '{"a":1}' },
              },
            ],
          },
        },
      ],
    };
    expect(readProviderToolCalls(raw)).toEqual([
      { id: 'abc', name: 'vendas_periodo', arguments: '{"a":1}' },
    ]);
    expect(readProviderToolCalls({ response: 'oi' })).toEqual([]);
  });

  it('junta os pedaços de tool_calls do streaming', () => {
    const collector = new StreamToolCallCollector();
    collector.add({
      choices: [
        {
          delta: {
            tool_calls: [
              { index: 0, id: 'c1', function: { name: 'vendas_periodo', arguments: '' } },
            ],
          },
        },
      ],
    });
    collector.add({
      choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '{"inicio":' } }] } }],
    });
    collector.add({
      choices: [
        { delta: { tool_calls: [{ index: 0, function: { arguments: '"2026-12-01"}' } }] } },
      ],
    });
    collector.add({ response: '', usage: { total_tokens: 10 } });
    expect(collector.result()).toEqual([
      { id: 'c1', name: 'vendas_periodo', arguments: '{"inicio":"2026-12-01"}' },
    ]);
  });
});

describe('memória da loja', () => {
  it('limpa o "lembre que" e aspas', () => {
    expect(normalizeMemoryText('lembre que fechamos às segundas')).toBe('Fechamos às segundas');
    expect(normalizeMemoryText('"O forte é o delivery"')).toBe('O forte é o delivery');
  });

  it('não repete anotação igual', () => {
    expect(isDuplicateMemory('Fechamos às segundas.', ['fechamos as segundas'])).toBe(true);
    expect(isDuplicateMemory('Abrimos domingo', ['fechamos as segundas'])).toBe(false);
  });

  it('valida tamanho', () => {
    expect(storeMemoryTextSchema.safeParse('ok').success).toBe(false);
    expect(storeMemoryTextSchema.safeParse('a'.repeat(201)).success).toBe(false);
    expect(storeMemoryTextSchema.parse('  Fechamos   às segundas ')).toBe('Fechamos às segundas');
  });

  it('a etiqueta LEMBRAR vira ação', () => {
    const { intents } = extractActionTags(
      'Combinado! [[ACAO: LEMBRAR | A loja fecha às segundas-feiras]]',
    );
    expect(intents).toEqual([
      { kind: 'REMEMBER', target: 'A loja fecha às segundas-feiras', priceCents: null },
    ]);
  });

  it('anotações entram no prompt como contexto', () => {
    const prompt = buildAskPrompt(
      'Ficha',
      { question: 'Oi?', history: [] },
      {
        memories: ['Fechamos às segundas'],
      },
    );
    expect(prompt.system).toContain('O QUE O DONO PEDIU PARA LEMBRAR');
    expect(prompt.system).toContain('- Fechamos às segundas');
  });
});

describe('👍/👎', () => {
  const key = `insights.ask:${'a'.repeat(64)}`;

  it('aceita voto válido e recusa chave estranha', () => {
    expect(
      aiFeedbackInputSchema.safeParse({
        answerKey: key,
        rating: 'DOWN',
        reason: 'WRONG',
        question: 'q',
        answer: 'a',
      }).success,
    ).toBe(true);
    expect(
      aiFeedbackInputSchema.safeParse({ answerKey: 'x', rating: 'UP', question: 'q', answer: 'a' })
        .success,
    ).toBe(false);
  });
});

describe('golden set', () => {
  it('lê números em reais e inteiros', () => {
    expect(extractNumbers('Hoje: 18 pedidos e R$ 742,50; semana R$ 5.180,00 (+12%)')).toEqual([
      18, 742.5, 5180, 12,
    ]);
  });

  it('acusa número que não está na ficha', () => {
    expect(inventedNumbers('Você vendeu R$ 742,50 em 18 pedidos.', [GOLDEN_FACTS])).toEqual([]);
    expect(inventedNumbers('Você vendeu R$ 999,90 hoje.', [GOLDEN_FACTS])).toEqual([999.9]);
    // Listas e datas pequenas passam.
    expect(inventedNumbers('1. X-Bacon\n2. Coca-Cola', [GOLDEN_FACTS])).toEqual([]);
  });

  it('aprova resposta correta e reprova as erradas', () => {
    const today = GOLDEN_CASES.find((item) => item.id === 'vendas-hoje')!;
    expect(checkGoldenAnswer(today, 'Hoje você vendeu **R$ 742,50** em 18 pedidos.').passed).toBe(
      true,
    );
    expect(checkGoldenAnswer(today, 'Hoje você vendeu R$ 800,00.').failures).toEqual(
      expect.arrayContaining(['faltou: 742,50', 'números fora da ficha: 800']),
    );

    const price = GOLDEN_CASES.find((item) => item.id === 'preco-sem-valor')!;
    expect(
      checkGoldenAnswer(price, 'Qual o novo preço? [[ACAO: PRECO | X-Bacon | 35,00]]').passed,
    ).toBe(false);
    expect(checkGoldenAnswer(price, 'Qual o novo preço que você quer para o X-Bacon?').passed).toBe(
      true,
    );

    const pause = GOLDEN_CASES.find((item) => item.id === 'pausar-produto')!;
    expect(checkGoldenAnswer(pause, 'Feito. [[ACAO: PAUSAR | Coca-Cola Lata]]').passed).toBe(true);
  });

  it('todos os casos têm id único', () => {
    const ids = GOLDEN_CASES.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
