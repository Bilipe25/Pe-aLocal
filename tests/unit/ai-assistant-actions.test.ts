import { describe, expect, it } from 'vitest';

import {
  extractActionTags,
  matchProduct,
  numberMentionedByOwner,
  priceMentionedByOwner,
} from '@/domain/ai/assistant-actions';
import { buildAskPrompt } from '@/domain/ai/store-insights';

describe('etiquetas de ação da IA', () => {
  it('tira a etiqueta do texto e lê a intenção', () => {
    const result = extractActionTags(
      'Certo, vou deixar pronto para você confirmar.\n[[ACAO: PAUSAR | Batata Frita]]',
    );
    expect(result.text).toBe('Certo, vou deixar pronto para você confirmar.');
    expect(result.intents).toEqual([
      { kind: 'PAUSE_PRODUCT', target: 'Batata Frita', priceCents: null },
    ]);
  });

  it('aceita acento e caixa diferentes e lê o preço', () => {
    const result = extractActionTags('Ok. [[ação: preço | "X-Bacon" | R$ 32,90]]');
    expect(result.intents).toEqual([{ kind: 'CHANGE_PRICE', target: 'X-Bacon', priceCents: 3290 }]);
  });

  it('ignora etiqueta desconhecida, sem produto ou preço sem valor', () => {
    expect(extractActionTags('[[ACAO: APAGAR | X-Bacon]]').intents).toEqual([]);
    expect(extractActionTags('[[ACAO: PAUSAR | ]]').intents).toEqual([]);
    expect(extractActionTags('[[ACAO: PRECO | X-Bacon | mais barato]]').intents).toEqual([]);
    expect(extractActionTags('Texto sem ação.').intents).toEqual([]);
  });

  it('lê várias ações, sem repetir, até 3', () => {
    const result = extractActionTags(
      '[[ACAO: PAUSAR | Coca]]\n[[ACAO: PAUSAR | coca]]\n[[ACAO: PAUSAR | Suco]]\n[[ACAO: ATIVAR | Água]]\n[[ACAO: ATIVAR | Chá]]',
    );
    expect(result.intents.map((intent) => intent.target)).toEqual(['Coca', 'Suco', 'Água']);
    expect(result.text).toBe('');
  });

  it('lê categoria, loja, tempo e cupom', () => {
    const { intents } = extractActionTags(
      [
        '[[ACAO: PAUSAR_CATEGORIA | Bebidas]]',
        '[[ACAO: LOJA | fechar]]',
        '[[ACAO: TEMPO | 40 | 60 min]]',
      ].join('\n'),
    );
    expect(intents).toEqual([
      { kind: 'PAUSE_CATEGORY', target: 'Bebidas', priceCents: null },
      { kind: 'STORE_STATUS', target: '', priceCents: null, status: 'CLOSED' },
      { kind: 'DELIVERY_TIME', target: '', priceCents: null, minutes: { min: 40, max: 60 } },
    ]);
    expect(extractActionTags('[[ACAO: CUPOM | volta10 | 10%]]').intents[0]).toMatchObject({
      kind: 'CREATE_COUPON',
      coupon: { code: 'VOLTA10', type: 'PERCENTAGE', value: 10 },
    });
    expect(extractActionTags('[[ACAO: CUPOM | FRETE | 5,00]]').intents[0]).toMatchObject({
      coupon: { code: 'FRETE', type: 'FIXED', value: 500 },
    });
  });

  it('recusa loja, tempo e cupom inválidos', () => {
    expect(extractActionTags('[[ACAO: LOJA | talvez]]').intents).toEqual([]);
    expect(extractActionTags('[[ACAO: TEMPO | 60 | 40]]').intents).toEqual([]);
    expect(extractActionTags('[[ACAO: CUPOM | X | 10%]]').intents).toEqual([]);
    expect(extractActionTags('[[ACAO: CUPOM | DESCONTO | 150%]]').intents).toEqual([]);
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

describe('números ditos pelo dono', () => {
  it('confere minutos e percentual na mensagem', () => {
    expect(numberMentionedByOwner('muda o tempo para 40 a 60 minutos', 40)).toBe(true);
    expect(numberMentionedByOwner('muda o tempo para 40 a 60 minutos', 60)).toBe(true);
    expect(numberMentionedByOwner('aumenta um pouco o tempo', 50)).toBe(false);
    expect(numberMentionedByOwner('cria um cupom de 10% de desconto', 10)).toBe(true);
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
