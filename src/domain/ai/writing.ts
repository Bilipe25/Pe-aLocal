// =============================================================================
// Escrita com IA: textos curtos do painel (descrições)
// =============================================================================
//
// Uma chamada curta por pedido. As instruções ficam pequenas de propósito:
// cada token de entrada consome a franquia da conta.

import { z } from 'zod';

export const AI_WRITING_KINDS = [
  'PRODUCT_DESCRIPTION',
  'CATEGORY_DESCRIPTION',
  'OFFER_DESCRIPTION',
  'COMBO_DESCRIPTION',
  'STORE_DESCRIPTION',
] as const;

export type AiWritingKind = (typeof AI_WRITING_KINDS)[number];

interface WritingSpec {
  /** O que pedir ao modelo. */
  task: string;
  /** Rótulo do campo "nome" no pedido. */
  nameLabel: string;
  /** Rótulo do campo extra (categoria, tipo de oferta…). */
  extraLabel?: string;
  maxChars: number;
  maxTokens: number;
}

export const AI_WRITING_SPECS: Record<AiWritingKind, WritingSpec> = {
  PRODUCT_DESCRIPTION: {
    task: 'Descrição de um produto do cardápio, em 1 ou 2 frases.',
    nameLabel: 'Produto',
    extraLabel: 'Categoria',
    maxChars: 180,
    maxTokens: 110,
  },
  CATEGORY_DESCRIPTION: {
    task: 'Descrição curta de uma categoria do cardápio, em 1 frase.',
    nameLabel: 'Categoria',
    maxChars: 120,
    maxTokens: 80,
  },
  OFFER_DESCRIPTION: {
    task: 'Descrição curta de uma promoção, em 1 frase convidativa.',
    nameLabel: 'Promoção',
    extraLabel: 'Detalhes da promoção',
    maxChars: 160,
    maxTokens: 100,
  },
  COMBO_DESCRIPTION: {
    task: 'Descrição curta de um combo, em 1 frase dizendo o que vem nele.',
    nameLabel: 'Combo',
    extraLabel: 'O que vem no combo',
    maxChars: 160,
    maxTokens: 100,
  },
  STORE_DESCRIPTION: {
    task: 'Texto "sobre a loja" para o cardápio digital, em até 2 frases.',
    nameLabel: 'Loja',
    extraLabel: 'O que a loja vende',
    maxChars: 240,
    maxTokens: 140,
  },
};

export const aiWritingInputSchema = z.object({
  kind: z.enum(AI_WRITING_KINDS),
  name: z.string().trim().max(120).default(''),
  current: z.string().trim().max(500).default(''),
  extra: z.string().trim().max(300).default(''),
  /** 0 = primeira sugestão; 1+ = "gerar outra" (muda o pedido e a criatividade). */
  variant: z.number().int().min(0).max(20).default(0),
});

export type AiWritingInput = z.infer<typeof aiWritingInputSchema>;

const SYSTEM_PROMPT = [
  'Você escreve textos curtos para o cardápio digital de um negócio de comida no Brasil.',
  'Regras: português do Brasil; tom próximo, claro e apetitoso, sem exagero;',
  'responda só com o texto final, sem aspas, títulos, listas, emojis ou hashtags;',
  'não invente preço, desconto, prêmio, tempo de história, endereço nem ingrediente que não foi informado.',
].join(' ');

export interface AiWritingPrompt {
  system: string;
  user: string;
  maxTokens: number;
  temperature: number;
  maxChars: number;
}

export function buildWritingPrompt(input: AiWritingInput, storeName: string): AiWritingPrompt {
  const spec = AI_WRITING_SPECS[input.kind];
  const lines = [`Tarefa: ${spec.task} Máximo de ${spec.maxChars} caracteres.`];
  // Só a promoção cita a loja; nos outros textos o nome dela sobra.
  if (input.kind === 'OFFER_DESCRIPTION') lines.push(`Loja: ${storeName}`);
  lines.push(`${spec.nameLabel}: ${input.name || storeName}`);
  if (spec.extraLabel && input.extra) lines.push(`${spec.extraLabel}: ${input.extra}`);
  if (input.current) {
    lines.push(
      `Texto atual do lojista (use como base e melhore, mantendo as informações): ${input.current}`,
    );
  } else if (input.kind === 'PRODUCT_DESCRIPTION') {
    lines.push(
      'Sem ingredientes informados: descreva de forma geral, sem citar ingredientes, massa, preparo ou qualidade dos insumos.',
    );
  }
  if (input.variant > 0) lines.push('Escreva uma versão diferente, com outras palavras.');

  return {
    system: SYSTEM_PROMPT,
    user: lines.join('\n'),
    maxTokens: spec.maxTokens,
    temperature: input.variant > 0 ? 0.9 : 0.6,
    maxChars: spec.maxChars,
  };
}

/** Pedido mínimo para a IA ter do que falar. */
export function writingInputProblem(input: AiWritingInput): string | null {
  if (input.kind === 'STORE_DESCRIPTION') return null;
  if (input.name.length < 2) return 'Preencha o nome primeiro para a IA saber do que falar.';
  return null;
}

/**
 * Limpa a resposta do modelo: tira raciocínio (<think>), aspas, rótulos,
 * markdown e quebras, e corta no limite sem partir palavra.
 */
export function cleanWritingOutput(raw: string, maxChars: number): string {
  const QUOTES = /^["'“”‘’«»]+|["'“”‘’«»]+$/g;
  const LABEL = /^(descrição|texto|sobre a loja|resposta)\s*:\s*/i;
  const text = raw
    .replace(/<think>[\s\S]*?(<\/think>|$)/gi, '')
    .replace(/[*_#`]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(QUOTES, '')
    .replace(LABEL, '')
    .replace(QUOTES, '')
    .trim();
  if (text.length <= maxChars) return text;

  const cut = text.slice(0, maxChars);
  const sentenceEnd = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '));
  if (sentenceEnd >= maxChars * 0.5) return cut.slice(0, sentenceEnd + 1).trim();
  const wordEnd = cut.lastIndexOf(' ');
  return `${cut.slice(0, wordEnd > 0 ? wordEnd : maxChars).replace(/[,;:\s]+$/, '')}…`;
}
