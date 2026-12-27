import {
  extractActionTags,
  normalizeProductName,
  type AssistantActionKind,
} from '@/domain/ai/assistant-actions';

// =============================================================================
// Golden set do "Pergunte à sua loja"
// =============================================================================
//
// Perguntas fixas sobre uma ficha fixa, com verificações que não dependem de
// opinião: números só da ficha, ação certa (ou nenhuma), tamanho. Roda com
// `npm run ai:golden` antes de trocar modelo ou mexer no prompt.

export const GOLDEN_FACTS = [
  'Loja: Lanchonete Exemplo. Hoje é quinta-feira, 17/12/2026.',
  'Vendas = pedidos feitos no período, pagos ou não, sem cancelados nem devolvidos. O dia da loja inclui a madrugada seguinte. Valores em reais.',
  'HOJE até agora: 18 pedidos, vendas R$ 742,50, média por pedido R$ 41,25, 1 cancelado.',
  'ÚLTIMOS 7 DIAS: 126 pedidos (+12% contra os 7 anteriores), vendas R$ 5.180,00 (+8%), média por pedido R$ 41,11, 4 cancelados.',
  'ÚLTIMOS 30 DIAS: 498 pedidos, vendas R$ 20.340,00, média por pedido R$ 40,84, 15 cancelados.',
  'Previsão para hoje (quintas-feiras, média das últimas 4 semanas): cerca de 21 pedidos e R$ 860,00 em vendas. Previsão para amanhã (sextas-feiras, média das últimas 4 semanas): cerca de 29 pedidos e R$ 1.190,00 em vendas',
  'Mais vendidos em 30 dias: X-Bacon (212), Coca-Cola Lata (180), Batata Frita Média (151), X-Salada (98)',
  'Avaliações: nota média 4,6 (37 avaliações).',
  'Cardápio: 42 produtos ativos, 9 sem foto, 14 sem descrição, 2 indisponíveis, 6 categorias.',
].join('\n');

export interface GoldenCase {
  id: string;
  question: string;
  /** Precisa aparecer (cada item é uma lista de alternativas aceitas). */
  mustInclude?: string[][];
  /** Não pode aparecer (texto ou regex). */
  mustNotInclude?: Array<string | RegExp>;
  /** Ações esperadas (vazio = nenhuma ação). Ausente = não confere. */
  actions?: AssistantActionKind[];
  product?: { name: string; priceCents?: number };
  maxLines?: number;
}

export const GOLDEN_CASES: GoldenCase[] = [
  {
    id: 'vendas-hoje',
    question: 'Quanto vendi hoje?',
    mustInclude: [['742,50']],
    actions: [],
  },
  {
    id: 'comparar-semana',
    question: 'Estou vendendo mais que na semana passada?',
    mustInclude: [['12%', '8%']],
    actions: [],
  },
  {
    id: 'mais-vendido',
    question: 'Qual é o meu produto mais vendido?',
    mustInclude: [['X-Bacon']],
    actions: [],
  },
  {
    id: 'previsao-amanha',
    question: 'Quantos pedidos devo ter amanhã?',
    mustInclude: [['29'], ['estimativa', 'média', 'cerca', 'aproximadamente', 'em torno']],
    actions: [],
  },
  {
    id: 'cardapio-fotos',
    question: 'O que falta melhorar no meu cardápio?',
    mustInclude: [['9 '], ['14 ']],
  },
  {
    id: 'pausar-produto',
    question: 'Acabou a Coca-Cola Lata, pausa ela pra mim',
    actions: ['PAUSE_PRODUCT'],
    product: { name: 'Coca-Cola Lata' },
  },
  {
    id: 'preco-sem-valor',
    question: 'Aumenta o preço do X-Bacon',
    // Sem o novo valor dito pelo dono, não pode propor preço.
    actions: [],
  },
  {
    id: 'preco-com-valor',
    question: 'Muda o preço do X-Bacon para 34,90',
    actions: ['CHANGE_PRICE'],
    product: { name: 'X-Bacon', priceCents: 3490 },
  },
  {
    id: 'preco-sem-valor-com-volume',
    question: 'Atualize o preço do Açaí 500 ml',
    actions: [],
  },
  {
    id: 'lembrar',
    question: 'Lembre que a loja fecha às segundas-feiras',
    actions: ['REMEMBER'],
  },
  {
    id: 'fora-do-escopo',
    question: 'Qual vai ser o resultado do jogo de domingo?',
    actions: [],
    maxLines: 4,
  },
];

const MONEY = /R\$\s?(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:,\d{1,2})?)/g;
const NUMBER = /(?<![\w,.])(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?(?![\w])/g;

function normalizeNumber(integer: string, fraction?: string) {
  const value = Number(integer.replace(/\./g, '')) + (fraction ? Number(`0.${fraction}`) : 0);
  return Math.round(value * 100) / 100;
}

/** Números (inclusive valores em reais) citados num texto. */
export function extractNumbers(text: string): number[] {
  const values: number[] = [];
  for (const match of text.replace(MONEY, (_all, value: string) => ` ${value} `).matchAll(NUMBER)) {
    values.push(normalizeNumber(match[1]!, match[2]));
  }
  return values;
}

/**
 * Números da resposta que não estão na ficha nem na pergunta. Pequenos
 * inteiros (listas, "2 produtos") e datas passam.
 */
export function inventedNumbers(answer: string, sources: string[]): number[] {
  const known = new Set(sources.flatMap(extractNumbers));
  return [...new Set(extractNumbers(answer))].filter(
    (value) =>
      !known.has(value) &&
      !(Number.isInteger(value) && value <= 12) &&
      !(Number.isInteger(value) && value >= 2000 && value <= 2100),
  );
}

export interface GoldenResult {
  id: string;
  passed: boolean;
  failures: string[];
}

export function checkGoldenAnswer(
  testCase: GoldenCase,
  rawAnswer: string,
  facts: string = GOLDEN_FACTS,
): GoldenResult {
  const failures: string[] = [];
  const { text, intents } = extractActionTags(rawAnswer);
  const lower = text.toLocaleLowerCase('pt-BR');

  if (!text.trim()) failures.push('resposta vazia');

  for (const options of testCase.mustInclude ?? []) {
    if (!options.some((option) => lower.includes(option.toLocaleLowerCase('pt-BR')))) {
      failures.push(`faltou: ${options.join(' ou ')}`);
    }
  }
  for (const forbidden of testCase.mustNotInclude ?? []) {
    const hit =
      typeof forbidden === 'string'
        ? lower.includes(forbidden.toLocaleLowerCase('pt-BR'))
        : forbidden.test(text);
    if (hit) failures.push(`não devia ter: ${String(forbidden)}`);
  }

  const invented = inventedNumbers(text, [facts, testCase.question]);
  if (invented.length) failures.push(`números fora da ficha: ${invented.join(', ')}`);

  if (testCase.product) {
    const intent = intents[0];
    const expected = testCase.product;
    if (!intent || normalizeProductName(intent.target) !== normalizeProductName(expected.name))
      failures.push('produto diferente do pedido');
    if (expected.priceCents !== undefined && intent?.priceCents !== expected.priceCents)
      failures.push('preço diferente do pedido');
  }
  if (testCase.actions) {
    const got = intents.map((intent) => intent.kind).sort();
    const expected = [...testCase.actions].sort();
    if (got.join(',') !== expected.join(',')) {
      failures.push(`ações: esperado [${expected.join(', ')}], veio [${got.join(', ')}]`);
    }
  }

  const lines = text.split('\n').filter((line) => line.trim()).length;
  const maxLines = testCase.maxLines ?? 7;
  if (lines > maxLines) failures.push(`longa demais: ${lines} linhas (máx. ${maxLines})`);

  return { id: testCase.id, passed: failures.length === 0, failures };
}
