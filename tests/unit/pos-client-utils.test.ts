import { describe, expect, it, vi } from 'vitest';

import {
  countLabel,
  isInvalidPosMoney,
  isPosNetworkError,
  parsePosMoneyToCents,
  POS_NETWORK_ERROR_CODE,
  posBlockingMessages,
  stablePosKey,
  withNetworkGuard,
} from '@/features/pos/pos-client-utils';

describe('parsePosMoneyToCents', () => {
  it.each([
    ['50', 5000],
    ['50,00', 5000],
    // Teclado numérico de tablet: ponto como vírgula. Antes virava R$ 5.000,00.
    ['50.00', 5000],
    ['10.5', 1050],
    ['10,5', 1050],
    ['1.234,56', 123456],
    ['1.250', 125000],
    ['R$ 100,00', 10000],
    [' 42,50 ', 4250],
  ])('%j → %i centavos', (text, cents) => {
    expect(parsePosMoneyToCents(text)).toBe(cents);
  });

  it.each(['', '  ', 'abc', '0', '0,00', '-5', '10,999'])('%j → undefined', (text) => {
    expect(parsePosMoneyToCents(text)).toBeUndefined();
  });
});

describe('isInvalidPosMoney', () => {
  it('campo vazio não é erro; texto ilegível é', () => {
    expect(isInvalidPosMoney('')).toBe(false);
    expect(isInvalidPosMoney('50.00')).toBe(false);
    expect(isInvalidPosMoney('cinquenta')).toBe(true);
    expect(isInvalidPosMoney('0')).toBe(true);
  });
});

describe('withNetworkGuard', () => {
  it('devolve o resultado da ação quando ela responde', async () => {
    const action = vi.fn(async (value: number) => ({ success: true as const, data: value * 2 }));
    await expect(withNetworkGuard(action)(21)).resolves.toEqual({ success: true, data: 42 });
    expect(action).toHaveBeenCalledWith(21);
  });

  it('transforma falha de rede em erro visível, sem rejeitar', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const action = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    const result = await withNetworkGuard(action)();
    expect(result.success).toBe(false);
    expect(isPosNetworkError(result)).toBe(true);
    if (!result.success) {
      expect(result.error.code).toBe(POS_NETWORK_ERROR_CODE);
      expect(result.error.message).toMatch(/Sem conexão/);
    }
    warn.mockRestore();
  });

  it('erro de regra do servidor não é tratado como falta de internet', () => {
    expect(
      isPosNetworkError({ success: false, error: { code: 'CART_INVALID', message: 'x' } }),
    ).toBe(false);
  });
});

describe('textos do pedido', () => {
  it('concorda a quantidade com o nome', () => {
    expect([0, 1, 2].map((count) => countLabel(count, 'item', 'itens'))).toEqual([
      '0 itens',
      '1 item',
      '2 itens',
    ]);
  });

  it('diz quanto falta para o pedido mínimo', () => {
    const issues = [
      { code: 'MIN_ORDER_NOT_REACHED' as const, message: 'Adicione mais itens.' },
      { code: 'STORE_UNAVAILABLE' as const, message: 'Loja fechada.' },
    ];
    expect(posBlockingMessages(issues, 550).map((text) => text.replace(/\u00a0/g, ' '))).toEqual([
      'Faltam R$ 5,50 para o pedido mínimo.',
      'Loja fechada.',
    ]);
    expect(posBlockingMessages(issues)[0]).toBe('Adicione mais itens.');
  });
});

describe('stablePosKey', () => {
  it('ignora a ordem das chaves e campos vazios, para reconhecer o mesmo pedido', () => {
    expect(stablePosKey({ b: 1, a: { d: undefined, c: [2, { y: 1, x: 2 }] } })).toBe(
      stablePosKey({ a: { c: [2, { x: 2, y: 1 }] }, b: 1 }),
    );
  });

  it('muda quando o pedido muda', () => {
    expect(stablePosKey({ items: [1] })).not.toBe(stablePosKey({ items: [1, 2] }));
  });
});
