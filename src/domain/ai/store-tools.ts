import { z } from 'zod';

import { addLocalDays } from '@/domain/reports/report-period';

// =============================================================================
// Ferramentas de consulta do assistente (function calling)
// =============================================================================
//
// Só leitura, sempre na loja de quem pergunta. A ficha resolve a maioria das
// perguntas; as ferramentas entram quando o dono pede outro período, um
// produto específico ou dias da semana.

export const STORE_TOOL_NAMES = [
  'vendas_periodo',
  'vendas_produto',
  'ranking_produtos',
  'vendas_por_dia_semana',
] as const;
export type StoreToolName = (typeof STORE_TOOL_NAMES)[number];

/** Ferramentas que dependem dos relatórios avançados do plano. */
const ADVANCED_TOOLS = new Set<StoreToolName>([
  'vendas_produto',
  'ranking_produtos',
  'vendas_por_dia_semana',
]);

const dateField = (description: string) => ({
  type: 'string',
  description: `${description} (AAAA-MM-DD)`,
});

const DEFINITIONS: Record<
  StoreToolName,
  { description: string; parameters: Record<string, unknown> }
> = {
  vendas_periodo: {
    description:
      'Pedidos, vendas concluídas, ticket médio e cancelamentos de um período, comparado ao período anterior de mesmo tamanho.',
    parameters: {
      type: 'object',
      properties: { inicio: dateField('Primeiro dia'), fim: dateField('Último dia') },
      required: ['inicio', 'fim'],
    },
  },
  vendas_produto: {
    description:
      'Quantidade vendida e faturamento de um produto num período (padrão: últimos 30 dias), comparado ao período anterior, com preço e situação atuais.',
    parameters: {
      type: 'object',
      properties: {
        produto: { type: 'string', description: 'Nome do produto como o dono falou' },
        inicio: dateField('Primeiro dia, opcional'),
        fim: dateField('Último dia, opcional'),
      },
      required: ['produto'],
    },
  },
  ranking_produtos: {
    description:
      'Produtos mais (ou menos) vendidos num período, com quantidade e variação contra o período anterior.',
    parameters: {
      type: 'object',
      properties: {
        inicio: dateField('Primeiro dia'),
        fim: dateField('Último dia'),
        ordem: { type: 'string', enum: ['mais', 'menos'], description: 'mais ou menos vendidos' },
      },
      required: ['inicio', 'fim'],
    },
  },
  vendas_por_dia_semana: {
    description:
      'Média de pedidos e vendas por dia da semana (domingo a sábado) nas últimas semanas.',
    parameters: {
      type: 'object',
      properties: {
        semanas: { type: 'integer', description: 'Quantas semanas olhar (1 a 12, padrão 4)' },
      },
    },
  },
};

export function storeToolDefinitions(options: { advanced: boolean }) {
  return STORE_TOOL_NAMES.filter((name) => options.advanced || !ADVANCED_TOOLS.has(name)).map(
    (name) => ({ name, ...DEFINITIONS[name] }),
  );
}

export function isAdvancedTool(name: string) {
  return ADVANCED_TOOLS.has(name as StoreToolName);
}

const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data no formato AAAA-MM-DD.');

const SCHEMAS = {
  vendas_periodo: z.object({ inicio: localDate, fim: localDate }),
  vendas_produto: z.object({
    produto: z.string().trim().min(2).max(80),
    inicio: localDate.optional(),
    fim: localDate.optional(),
  }),
  ranking_produtos: z.object({
    inicio: localDate,
    fim: localDate,
    ordem: z.enum(['mais', 'menos']).default('mais'),
  }),
  vendas_por_dia_semana: z.object({
    semanas: z.coerce.number().int().min(1).max(12).default(4),
  }),
} satisfies Record<StoreToolName, z.ZodType>;

export type StoreToolArgs = { [K in StoreToolName]: z.infer<(typeof SCHEMAS)[K]> };

export type ParsedToolCall =
  { [K in StoreToolName]: { name: K; args: StoreToolArgs[K] } }[StoreToolName] | { error: string };

/** Confere nome e argumentos do pedido do modelo. Erro vira texto para o modelo. */
export function parseToolCall(name: string, rawArguments: string): ParsedToolCall {
  if (!STORE_TOOL_NAMES.includes(name as StoreToolName)) {
    return { error: `Ferramenta desconhecida: ${name}.` };
  }
  let json: unknown;
  try {
    json = rawArguments ? JSON.parse(rawArguments) : {};
  } catch {
    return { error: 'Argumentos inválidos (JSON).' };
  }
  const parsed = SCHEMAS[name as StoreToolName].safeParse(json ?? {});
  if (!parsed.success) {
    return { error: `Argumentos inválidos: ${parsed.error.issues[0]?.message ?? 'confira'}.` };
  }
  return { name, args: parsed.data } as ParsedToolCall;
}

/**
 * Ajusta um período pedido pelo modelo: ordena as datas, não passa de hoje e
 * fica entre 1 e 365 dias. Devolve null se o período todo for no futuro.
 */
export function clampPeriod(start: string, end: string, today: string) {
  let [from, to] = start <= end ? [start, end] : [end, start];
  if (from > today) return null;
  if (to > today) to = today;
  const earliest = addLocalDays(to, -364);
  if (from < earliest) from = earliest;
  return { start: from, end: to };
}

/** Regras extras do prompt quando as ferramentas estão disponíveis. */
export function toolPromptRules(today: string, advanced: boolean) {
  return [
    `Ferramentas: se a ficha não tiver o dado pedido (outro período, ${advanced ? 'um produto específico, ranking ou dias da semana' : 'outro intervalo de datas'}), use uma ferramenta antes de responder. Hoje é ${today}; datas no formato AAAA-MM-DD.`,
    'Não use ferramenta quando a ficha já responde. Nunca invente o resultado de uma ferramenta.',
    ...(advanced
      ? []
      : [
          'Dados por produto, ranking e dias da semana são dos Relatórios avançados, que não estão no plano: diga isso se perguntarem.',
        ]),
  ].join('\n');
}

/** O que aparece na tela enquanto a ferramenta roda. */
export function toolStatusLabel(name: string) {
  switch (name) {
    case 'vendas_periodo':
      return 'Consultando vendas do período…';
    case 'vendas_produto':
      return 'Consultando vendas do produto…';
    case 'ranking_produtos':
      return 'Montando o ranking de produtos…';
    case 'vendas_por_dia_semana':
      return 'Calculando a média por dia da semana…';
    default:
      return 'Consultando os dados da loja…';
  }
}
