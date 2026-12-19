import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { freeDeliveryAmount, summarizeAdjustments } from '@/lib/checkout/adjustment-summary';
import {
  couponRejectionMessage,
  merchandiseAutomaticDiscount,
} from '@/server/services/checkout-quote.service';

const now = new Date('2026-12-19T15:00:00Z');
const baseCoupon = {
  isActive: true,
  startsAt: null,
  expiresAt: null,
  maxUsages: null,
  usageCount: 0,
  minOrderValue: null,
  _count: { reservations: 0 },
};

describe('motivo de recusa do cupom', () => {
  it('aceita cupom válido', () => {
    expect(couponRejectionMessage(baseCoupon, 5000, now, 'America/Sao_Paulo')).toBeNull();
  });

  it('explica cada motivo sem mensagem genérica', () => {
    expect(couponRejectionMessage(null, 5000, now, 'America/Sao_Paulo')).toMatch(/não encontrado/);
    expect(
      couponRejectionMessage({ ...baseCoupon, isActive: false }, 5000, now, 'America/Sao_Paulo'),
    ).toBe('Este cupom não está mais ativo.');
    expect(
      couponRejectionMessage(
        { ...baseCoupon, expiresAt: new Date('2026-12-18T00:00:00Z') },
        5000,
        now,
        'America/Sao_Paulo',
      ),
    ).toBe('Este cupom venceu.');
    expect(
      couponRejectionMessage(
        { ...baseCoupon, maxUsages: 2, usageCount: 1, _count: { reservations: 1 } },
        5000,
        now,
        'America/Sao_Paulo',
      ),
    ).toBe('Este cupom esgotou.');
  });

  it('mostra a data de início no horário da loja', () => {
    expect(
      couponRejectionMessage(
        { ...baseCoupon, startsAt: new Date('2026-12-20T13:30:00Z') },
        5000,
        now,
        'America/Sao_Paulo',
      ),
    ).toBe('Este cupom vale a partir de 20/12 às 10:30.');
  });

  it('diz quanto falta para o mínimo', () => {
    const message = couponRejectionMessage(
      { ...baseCoupon, minOrderValue: 5000 },
      4300,
      now,
      'America/Sao_Paulo',
    );
    expect(message).toMatch(/^Faltam R\$\s7,00 em itens/);
  });
});

describe('frete grátis fora das bases de desconto', () => {
  it('desconta só as ofertas de itens', () => {
    expect(
      merchandiseAutomaticDiscount({
        automaticDiscount: 1300,
        adjustments: [
          { type: 'PRODUCT_PROMOTION', amount: 500 },
          { type: 'FREE_DELIVERY', amount: 800 },
        ],
      }),
    ).toBe(500);
  });
});

describe('resumo dos ajustes', () => {
  it('soma a mesma oferta repartida entre linhas e separa a entrega grátis', () => {
    const adjustments = [
      { type: 'PRODUCT_PROMOTION', label: 'Leve 2', amount: 150, sourceId: 'o1' },
      { type: 'PRODUCT_PROMOTION', label: 'Leve 2', amount: 151, sourceId: 'o1' },
      { type: 'FREE_DELIVERY', label: 'Frete', amount: 800, sourceId: 'o2' },
      { type: 'COUPON', label: 'Cupom X', amount: 300, sourceId: 'c1' },
    ];
    expect(summarizeAdjustments(adjustments, { exclude: ['COUPON', 'FREE_DELIVERY'] })).toEqual([
      { key: 'PRODUCT_PROMOTION:o1', type: 'PRODUCT_PROMOTION', label: 'Leve 2', amount: 301 },
    ]);
    expect(freeDeliveryAmount(adjustments)).toBe(800);
  });
});
