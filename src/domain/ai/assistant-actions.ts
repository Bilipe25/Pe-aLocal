import { pricesInText } from '@/domain/ai/catalog-assist';

// =============================================================================
// Fase 4: ações sugeridas pelo assistente, sempre com confirmação
// =============================================================================
//
// A IA nunca executa nada. Quando o dono pede uma ação, ela termina a resposta
// com uma etiqueta ([[ACAO: ...]]). O servidor confere a etiqueta (produto
// existe, preço foi dito pelo dono, permissão) e a tela mostra um botão de
// confirmar que chama as mesmas ações do painel.

export type AssistantActionKind =
  'PAUSE_PRODUCT' | 'RESUME_PRODUCT' | 'CHANGE_PRICE' | 'CREATE_PROMOTION';

export interface AssistantActionIntent {
  kind: AssistantActionKind;
  productName: string;
  priceCents: number | null;
}

const TAG_KINDS: Record<string, AssistantActionKind> = {
  PAUSAR: 'PAUSE_PRODUCT',
  ATIVAR: 'RESUME_PRODUCT',
  PRECO: 'CHANGE_PRICE',
  PROMOCAO: 'CREATE_PROMOTION',
};

export const ASSISTANT_ACTION_RULES = [
  'Ações: se o dono pedir para FAZER uma destas, explique em uma frase o que será feito e termine com a etiqueta na última linha (só uma por resposta):',
  '- pausar ou marcar como esgotado um produto: [[ACAO: PAUSAR | nome do produto]]',
  '- voltar a vender um produto: [[ACAO: ATIVAR | nome do produto]]',
  '- mudar o preço, só se o dono disser o novo valor: [[ACAO: PRECO | nome do produto | 32,90]]',
  '- criar promoção para um produto: [[ACAO: PROMOCAO | nome do produto]]',
  'Nunca diga que já fez: o dono confirma num botão. Não use etiqueta se o dono só fez uma pergunta. Para outros pedidos, diga em qual tela do painel fazer.',
].join('\n');

function normalizeKind(value: string) {
  return value
    .toLocaleUpperCase('pt-BR')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Z]/g, '');
}

/** Tira a etiqueta do texto e devolve a intenção (se houver uma válida). */
export function extractActionTag(raw: string): {
  text: string;
  intent: AssistantActionIntent | null;
} {
  const pattern = /\[\[\s*A[CÇ][AÃ]O\s*:([^\]]*)\]\]/gi;
  let intent: AssistantActionIntent | null = null;
  for (const match of raw.matchAll(pattern)) {
    if (intent) break;
    const [kindPart, namePart, pricePart] = match[1]!.split('|').map((part) => part.trim());
    const kind = TAG_KINDS[normalizeKind(kindPart ?? '')];
    const productName = (namePart ?? '').replace(/^["“']|["”']$/g, '').trim();
    if (!kind || productName.length < 2) continue;
    let priceCents: number | null = null;
    if (kind === 'CHANGE_PRICE') {
      const prices = [...pricesInText(pricePart ?? '')];
      if (prices.length !== 1) continue;
      priceCents = prices[0]!;
    }
    intent = { kind, productName, priceCents };
  }
  return { text: raw.replace(pattern, '').trim(), intent };
}

export function normalizeProductName(name: string) {
  return name
    .toLocaleLowerCase('pt-BR')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Acha o produto pelo nome dito. Aceita só um resultado: nome igual, ou um
 * único produto que contém (ou está contido no) nome. Ambíguo → nenhum.
 */
export function matchProduct<T extends { name: string }>(query: string, products: T[]): T | null {
  const target = normalizeProductName(query);
  if (!target) return null;
  const exact = products.filter((product) => normalizeProductName(product.name) === target);
  if (exact.length === 1) return exact[0]!;
  if (exact.length > 1) return null;
  const partial = products.filter((product) => {
    const name = normalizeProductName(product.name);
    return name.includes(target) || (target.length >= 4 && target.includes(name));
  });
  return partial.length === 1 ? partial[0]! : null;
}

/** O novo preço precisa ter sido dito pelo dono (a IA não escolhe preço). */
export function priceMentionedByOwner(question: string, priceCents: number) {
  return pricesInText(question).has(priceCents);
}

export interface AssistantActionProposal {
  kind: AssistantActionKind;
  productId: string;
  productName: string;
  /** Frase do cartão de confirmação. */
  summary: string;
  /** Texto do botão. */
  confirmLabel: string;
  currentPriceCents?: number;
  newPriceCents?: number;
  /** Promoção: abre o formulário já com o produto escolhido. */
  href?: string;
  /** Como o produto estava, para o botão "Desfazer". */
  wasAvailable?: boolean;
  wasSoldOut?: boolean;
}
