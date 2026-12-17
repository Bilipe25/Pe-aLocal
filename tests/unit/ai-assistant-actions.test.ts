import { describe, expect, it } from 'vitest';

import {
  extractActionTag,
  matchProduct,
  priceMentionedByOwner,
} from '@/domain/ai/assistant-actions';
import { buildAskPrompt } from '@/domain/ai/store-insights';

describe('etiqueta de ação da IA', () => {
  it('tira a etiqueta do texto e lê a intenção', () => {
    const result = extractActionTag(
      'Certo, vou deixar pronto para você confirmar.\n[[ACAO: PAUSAR | Batata Frita]]',
    );
    expect(result.text).toBe('Certo, vou deixar pronto para você confirmar.');
    expect(result.intent).toEqual({
      kind: 'PAUSE_PRODUCT',
      productName: 'Batata Frita',
      priceCents: null,
    });
  });

  it('aceita acento e caixa diferentes e lê o preço', () => {
    const result = extractActionTag('Ok. [[ação: preço | "X-Bacon" | R$ 32,90]]');
    expect(result.intent).toEqual({
      kind: 'CHANGE_PRICE',
      productName: 'X-Bacon',
      priceCents: 3290,
    });
  });

  it('ignora etiqueta desconhecida, sem produto ou preço sem valor', () => {
    expect(extractActionTag('[[ACAO: APAGAR | X-Bacon]]').intent).toBeNull();
    expect(extractActionTag('[[ACAO: PAUSAR | ]]').intent).toBeNull();
    expect(extractActionTag('[[ACAO: PRECO | X-Bacon | mais barato]]').intent).toBeNull();
    expect(extractActionTag('Texto sem ação.').intent).toBeNull();
  });

  it('usa só a primeira etiqueta válida', () => {
    const result = extractActionTag('[[ACAO: ATIVAR | Coca]] [[ACAO: PAUSAR | Suco]]');
    expect(result.intent?.kind).toBe('RESUME_PRODUCT');
    expect(result.text).toBe('');
  });
});

describe('achar o produto pelo nome', () => {
  const products = [
    { id: '1', name: 'X-Bacon' },
    { id: '2', name: 'X-Salada' },
    { id: '3', name: 'Batata Frita' },
    { id: '4', name: 'Coca-Cola 350ml' },
    { id: '5', name: 'Coca-Cola 2L' },
  ];

  it('acha pelo nome exato, sem acento e sem caixa', () => {
    expect(matchProduct('x bacon', products)?.id).toBe('1');
    expect(matchProduct('BATATA FRITA', products)?.id).toBe('3');
  });

  it('acha por parte do nome quando só um produto combina', () => {
    expect(matchProduct('batata', products)?.id).toBe('3');
    expect(matchProduct('a batata frita grande', products)?.id).toBe('3');
  });

  it('não escolhe quando é ambíguo ou não existe', () => {
    expect(matchProduct('coca-cola', products)).toBeNull();
    expect(matchProduct('pizza', products)).toBeNull();
    expect(matchProduct('x', products)).toBeNull();
  });
});

describe('preço dito pelo dono', () => {
  it('só aceita o preço que está na mensagem do dono', () => {
    expect(priceMentionedByOwner('muda o X-Bacon para 32,90', 3290)).toBe(true);
    expect(priceMentionedByOwner('aumenta o X-Bacon pra 32 reais', 3200)).toBe(true);
    expect(priceMentionedByOwner('aumenta um pouco o X-Bacon', 3290)).toBe(false);
  });
});

describe('prompt do chat com ações', () => {
  it('só explica as etiquetas quando o perfil pode agir', () => {
    const input = { question: 'Pausa a batata', history: [] };
    expect(buildAskPrompt('FICHA', input).system).not.toContain('[[ACAO');
    expect(buildAskPrompt('FICHA', input, { actions: true }).system).toContain(
      '[[ACAO: PAUSAR | nome do produto]]',
    );
  });
});
