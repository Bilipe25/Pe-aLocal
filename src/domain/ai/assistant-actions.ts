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
  | 'PAUSE_PRODUCT'
  | 'RESUME_PRODUCT'
  | 'CHANGE_PRICE'
  | 'CREATE_PROMOTION'
  | 'PAUSE_CATEGORY'
  | 'RESUME_CATEGORY'
  | 'STORE_STATUS'
  | 'DELIVERY_TIME'
  | 'CREATE_COUPON'
  | 'REMEMBER';

export type AssistantStoreStatus = 'OPEN' | 'CLOSED' | 'PAUSED';

export interface AssistantCouponDraft {
  code: string;
  type: 'PERCENTAGE' | 'FIXED';
  /** Percentual (1 a 100) ou valor em centavos. */
  value: number;
}

export interface AssistantActionIntent {
  kind: AssistantActionKind;
  /** Produto, categoria ou código do cupom (vazio para loja e tempo). */
  target: string;
  priceCents: number | null;
  status?: AssistantStoreStatus;
  minutes?: { min: number; max: number };
  coupon?: AssistantCouponDraft;
}

/** Uma resposta pode trazer até 3 ações (ex.: pausar duas bebidas). */
export const ASSISTANT_ACTIONS_MAX = 3;

const TAG_KINDS: Record<string, AssistantActionKind> = {
  PAUSAR: 'PAUSE_PRODUCT',
  ATIVAR: 'RESUME_PRODUCT',
  PRECO: 'CHANGE_PRICE',
  PROMOCAO: 'CREATE_PROMOTION',
  PAUSARCATEGORIA: 'PAUSE_CATEGORY',
  ATIVARCATEGORIA: 'RESUME_CATEGORY',
  LOJA: 'STORE_STATUS',
  TEMPO: 'DELIVERY_TIME',
  CUPOM: 'CREATE_COUPON',
  LEMBRAR: 'REMEMBER',
};

const STORE_STATUS_WORDS: Record<string, AssistantStoreStatus> = {
  ABRIR: 'OPEN',
  ABERTA: 'OPEN',
  FECHAR: 'CLOSED',
  FECHADA: 'CLOSED',
  PAUSAR: 'PAUSED',
  PAUSADA: 'PAUSED',
};

export const ASSISTANT_ACTION_RULES = [
  'Ações: se o dono pedir para FAZER uma destas, explique em uma frase o que será feito e termine com a etiqueta, uma por linha (no máximo 3):',
  '- pausar ou marcar como esgotado um produto: [[ACAO: PAUSAR | nome do produto]]',
  '- voltar a vender um produto: [[ACAO: ATIVAR | nome do produto]]',
  '- mudar o preço, só se o dono disser o novo valor: [[ACAO: PRECO | nome do produto | 32,90]]',
  '- criar promoção para um produto: [[ACAO: PROMOCAO | nome do produto]]',
  '- tirar ou voltar uma categoria inteira do cardápio: [[ACAO: PAUSAR_CATEGORIA | nome]] ou [[ACAO: ATIVAR_CATEGORIA | nome]]',
  '- abrir, fechar ou pausar a loja: [[ACAO: LOJA | ABRIR]] (ou FECHAR, PAUSAR)',
  '- mudar o tempo de entrega, só com os minutos ditos pelo dono: [[ACAO: TEMPO | 40 | 60]]',
  '- criar cupom, só com o valor dito pelo dono: [[ACAO: CUPOM | CODIGO | 10%]] ou [[ACAO: CUPOM | CODIGO | 5,00]]',
  '- guardar algo que o dono pediu AGORA, nesta mensagem, para você lembrar sobre a loja: [[ACAO: LEMBRAR | frase curta com o que lembrar]]. Nunca repita o que já está anotado.',
  'Nunca diga que já fez: o dono confirma num botão. Não use etiqueta se o dono só fez uma pergunta. Para outros pedidos, diga em qual tela do painel fazer.',
].join('\n');

function normalizeKind(value: string) {
  return value
    .toLocaleUpperCase('pt-BR')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z]/g, '');
}

function wholeNumber(value: string | undefined) {
  const match = /^\s*(\d{1,4})\s*(?:min(?:utos)?)?\s*$/i.exec(value ?? '');
  return match ? Number(match[1]) : null;
}

function parseCoupon(codePart: string, valuePart: string): AssistantCouponDraft | null {
  const code = codePart
    .toLocaleUpperCase('pt-BR')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '');
  if (!/^[A-Z0-9_-]{3,32}$/.test(code)) return null;
  const percent = /^\s*(\d{1,3})\s*%\s*$/.exec(valuePart);
  if (percent) {
    const value = Number(percent[1]);
    return value >= 1 && value <= 100 ? { code, type: 'PERCENTAGE', value } : null;
  }
  const prices = [...pricesInText(valuePart)];
  if (prices.length !== 1 || prices[0]! <= 0) return null;
  return { code, type: 'FIXED', value: prices[0]! };
}

function parseIntent(body: string): AssistantActionIntent | null {
  const [kindPart, first = '', second = '', third] = body.split('|').map((part) => part.trim());
  const kind = TAG_KINDS[normalizeKind(kindPart ?? '')];
  if (!kind) return null;
  const target = first.replace(/^["“']|["”']$/g, '').trim();
  switch (kind) {
    case 'STORE_STATUS': {
      const status = STORE_STATUS_WORDS[normalizeKind(first)];
      return status ? { kind, target: '', priceCents: null, status } : null;
    }
    case 'DELIVERY_TIME': {
      const min = wholeNumber(first);
      const max = wholeNumber(second || first);
      if (min === null || max === null || min < 1 || max > 1440 || max < min) return null;
      return { kind, target: '', priceCents: null, minutes: { min, max } };
    }
    case 'CREATE_COUPON': {
      const coupon = parseCoupon(first, [second, third].filter(Boolean).join(' '));
      return coupon ? { kind, target: coupon.code, priceCents: null, coupon } : null;
    }
    case 'REMEMBER': {
      // A anotação pode ter "|"? Junta o resto da etiqueta.
      const text = [first, second, third].filter(Boolean).join(' ').trim();
      return text.length >= 3 ? { kind, target: text.slice(0, 200), priceCents: null } : null;
    }
    case 'CHANGE_PRICE': {
      if (target.length < 2) return null;
      const prices = [...pricesInText(second)];
      if (prices.length !== 1) return null;
      return { kind, target, priceCents: prices[0]! };
    }
    default:
      return target.length >= 2 ? { kind, target, priceCents: null } : null;
  }
}

/** Tira as etiquetas do texto e devolve as intenções válidas (até 3, sem repetir). */
export function extractActionTags(raw: string): {
  text: string;
  intents: AssistantActionIntent[];
} {
  const pattern = /\[\[\s*A[CÇ][AÃ]O\s*:([^\]]*)\]\]/gi;
  const intents: AssistantActionIntent[] = [];
  const seen = new Set<string>();
  for (const match of raw.matchAll(pattern)) {
    if (intents.length >= ASSISTANT_ACTIONS_MAX) break;
    const intent = parseIntent(match[1]!);
    if (!intent) continue;
    const key = `${intent.kind}|${normalizeProductName(intent.target)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    intents.push(intent);
  }
  return { text: raw.replace(pattern, '').trim(), intents };
}

/** O número precisa estar na mensagem do dono (a IA não escolhe valores). */
export function numberMentionedByOwner(question: string, value: number) {
  return pricesInText(question).has(Math.round(value * 100));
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
  const amounts = [
    ...question.matchAll(
      /(?:\b(?:para|por|pra|de|a)\s+(?:r\$\s*)?|r\$\s*|(?<![\w.,])(?=\d+[.,]\d{2}\b))(\d+(?:[.,]\d{1,2})?)(?![\w.,]\d|\w|\s*(?:%|ml\b|g\b|kg\b|l\b|un\b|min|litro|grama|itens|unidades))/gi,
    ),
  ];
  return amounts.length === 1 && priceCents > 0 && pricesInText(amounts[0][1]).has(priceCents);
}

export interface AssistantActionProposal {
  kind: AssistantActionKind;
  /** Produto, categoria ou loja. */
  targetId: string;
  targetName: string;
  /** Frase do cartão de confirmação. */
  summary: string;
  /** Texto do botão. */
  confirmLabel: string;
  /** Antes → depois, já em texto. */
  before?: string;
  after?: string;
  /** Pode desfazer depois de confirmar? */
  undoable: boolean;
  version?: number;
  currentPriceCents?: number;
  newPriceCents?: number;
  /** Promoção e cupom: abre o formulário já preenchido. */
  href?: string;
  /** Como o produto estava, para o botão "Desfazer". */
  wasAvailable?: boolean;
  wasSoldOut?: boolean;
  /** Loja: versão da configuração e o que muda. */
  configurationVersion?: number;
  previousStatus?: AssistantStoreStatus;
  newStatus?: AssistantStoreStatus;
  previousMinutes?: { min: number; max: number };
  newMinutes?: { min: number; max: number };
  /** Memória: texto a guardar. */
  memoryText?: string;
}
